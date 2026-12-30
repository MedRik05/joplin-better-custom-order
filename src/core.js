function compare(a,b) {
  return b.rank-a.rank || b.created-a.created || (a.id<b.id ? -1 : a.id>b.id ? 1 : 0);
}
// Place one item at a final, one-based position. Only reindex when no gap is available.
function plan(rows,id,position) {
  const from=rows.findIndex(x=>x.id===id), to=position-1;
  if(from<0 || !Number.isInteger(position) || to<0 || to>=rows.length) throw Error('Проверьте номер позиции.');
  const result=rows.slice();
  if(from===to) return {result,writes:[]};
  const [item]=result.splice(from,1);
  result.splice(to,0,item);
  const a=result[to-1]?.rank, b=result[to+1]?.rank;
  const rank=a===undefined ? b+1024 : b===undefined ? Math.floor(a/2) : Math.floor((a+b)/2);
  if(Number.isSafeInteger(rank) && rank>0 && (a===undefined || rank<a) && (b===undefined || rank>b))
    return {result,writes:[{...item,rank}]};
  const base=Date.now();
  return {result,writes:result.map((r,i)=>({...r,rank:base-i*1024}))};
}
async function pages(api,path,fields) {
  const rows=[];
  for(let page=1;;page++) {
    const data=await api.get(path,{fields,limit:100,page,order_by:'id',order_dir:'ASC'});
    rows.push(...data.items);
    if(!data.has_more) break;
    if(!data.items.length) throw Error('Пустая страница ответа Joplin.');
  }
  if(new Set(rows.map(r=>r.id)).size!==rows.length) throw Error('Список изменился. Обновите его.');
  return rows;
}

// A checkpoint contains no titles or bodies. Check the whole sibling list before undo.
function snapshot(rows) { return rows.map(x=>[x.id,x.rank]); }
function undoPlan(group,entry) {
  if(!entry) throw Error('Для этого списка нет локальной записи.');
  const current=new Map(group.map(x=>[x.id,x]));
  const target=new Map(entry.changed);
  const writes=[],result=[];
  const stale='После операции список изменился. Восстановление остановлено.';
  if(current.size!==entry.before.length) throw Error(stale);
  for(const [id,rank] of entry.before) {
    const row=current.get(id);
    if(!row || !Number.isFinite(rank)) throw Error(stale);
    const original={...row,rank};
    result.push(original);
    if(row.rank===rank)continue;
    if(row.rank!==target.get(id))throw Error(stale);
    writes.push(original);
  }
  if(!writes.length)throw Error('Исходные позиции уже восстановлены.');
  return {writes,result};
}

// The sync can finish before Joplin's decryption worker has processed the items.
function checkWritable(row){
  if(row?.encryption_applied)throw Error('Дождитесь расшифровки в Joplin и нажмите ↻.');
  if(!row||row.deleted_time||row.is_conflict)throw Error('Список изменился. Нажмите ↻.');
}

// Paths are checked by ID and title. A rename or reparent invalidates a stale choice.
function relocationTree(rows,sourceId,expectedParent){
  const map=new Map(rows.map(r=>[r.id,r]));
  const source=map.get(sourceId);
  const stale='Дерево изменилось. Обновите список и выберите расположение заново.';
  if(!source || (source.parent_id||'')!==expectedParent)throw Error(stale);
  function trail(id){
    const chain=[],seen=new Set();
    while(id){
      const f=map.get(id);
      if(!f || seen.has(id))throw Error(stale);
      checkWritable(f);
      seen.add(id);chain.unshift([id,f.title]);id=f.parent_id;
    }
    return chain;
  }
  const origin=trail(sourceId);
  if(source.share_id&&!expectedParent)throw Error('Нельзя перенести корневой блокнот общего доступа.');
  function target(id){
    if(typeof id!=='string')throw Error('Выберите расположение.');
    if(id===expectedParent)throw Error('Блокнот уже находится здесь.');
    const path=trail(id);
    if(path.some(([part])=>part===sourceId))throw Error('Нельзя переместить блокнот внутрь себя или своей ветки.');
    if((source.share_id||'')!==(map.get(id)?.share_id||''))
      throw Error('Для изменения границ общего доступа используйте штатный интерфейс Joplin.');
    return path;
  }
  return {origin,target};
}
