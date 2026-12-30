joplin.plugins.register({onStart:async function(){
  const api=joplin.data, panels=joplin.views.panels;
  const panel=await panels.create('betterCustomOrder');
  const key='rank.v1';
  async function load(folder) {
    if(folder) {
      const notes=await pages(api,['folders',folder,'notes'],['id','title','parent_id','order','user_created_time','user_updated_time','is_conflict','is_todo','encryption_applied','deleted_time']);
      return notes.filter(n=>!n.is_conflict&&!n.deleted_time).map(n=>({...n,rank:Number(n.order)||0,created:n.user_created_time})).sort(compare);
    }
    const fields=['id','parent_id','title','encryption_applied','deleted_time'];
    let folders;
    try{folders=await pages(api,['folders'],[...fields,'user_data']);}
    catch(e){
      if(!/user_data|unknown (field|column)/i.test(String(e)))throw e;
      folders=await pages(api,['folders'],fields);
    }
    const missing=[];
    for(const f of folders) {
      f.parent_id=f.parent_id||'';
      f.created=0;
      // Joplin 3.7 serializes a namespace per plugin. Never forward raw data to the panel.
      try{
        if(f.user_data===undefined)throw Error('Missing field');
        const all=typeof f.user_data==='string'?JSON.parse(f.user_data||'{}'):f.user_data;
        const entry=all?.['io.github.bettercustomorder.joplin']?.[key];
        if(entry!=null && !entry.d && entry.v===undefined)throw Error('Unknown format');
        f.rank=entry?.d?0:Number(entry?.v)||0;
      }catch{missing.push(f);}
      delete f.user_data;
    }
    // Older clients may omit the field. Bound the number of concurrent requests.
    for(let i=0;i<missing.length;i+=6){
      await Promise.all(missing.slice(i,i+6).map(async f=>{
        f.rank=Number(await api.userDataGet(2,f.id,key))||0;
      }));
    }
    return folders.sort((a,b)=>b.rank-a.rank || (a.title<b.title?-1:a.title>b.title?1:compare(a,b)));
  }
  const journal='localHistoryV1';
  const viewKey='treeViewV1';
  const mobile=(await joplin.versionInfo()).platform==='mobile';
  const displaySection='betterCustomOrderDisplay',hideKey='hideScrollbar';
  if(!mobile)await joplin.settings.registerSection(displaySection,{label:'Better Custom Order',iconName:'fas fa-folder'});
  await joplin.settings.registerSettings({
    ...(!mobile?{[hideKey]:{
      type:3,public:true,value:false,section:displaySection,
      label:'Скрыть полосу прокрутки',
      description:'В списках Better Custom Order останется прокрутка колёсиком мыши и на тачпаде.'
    }}:{}),
    [journal]:{type:2,public:false,value:'[]'},
    [viewKey]:{type:2,public:false,value:'{}'}
  });
  const scrollbarHidden=async()=>!mobile && !!(await joplin.settings.value(hideKey));
  if(!mobile)await joplin.settings.onChange(async event=>{
    if(event.keys.includes(hideKey)){
      await panels.postMessage(panel,{hideScrollbar:await scrollbarHidden()});
    }
  });
  let viewQueue=Promise.resolve();
  function viewSettings(m){
    const task=viewQueue.then(async()=>{
      if(m.action==='readView')return JSON.parse(await joplin.settings.value(viewKey));
      const closed=m.closed.filter(id=>typeof id==='string');
      await joplin.settings.setValue(viewKey,JSON.stringify({closed,controls:!!m.controls}));
      return {ok:true};
    });
    viewQueue=task.catch(()=>{});
    return task.catch(e=>({error:e.message||String(e)}));
  }
  let busy=false,syncing=false,requestingSync=false,syncError=false,epoch=0;
  let cache=null,generation=0,pending=null;
  function invalidate(){generation++;cache=null;pending=null;}
  async function treeRead(){
    if(pending)return pending;
    const token=generation;
    pending=load('').then(rows=>{
      if(token!==generation)return {invalid:true};
      if(!syncing)cache=rows;
      return {rows};
    }).catch(e=>({error:e.message||String(e)})).finally(()=>{
      if(token===generation)pending=null;
    });
    return pending;
  }
  // One background pass over note metadata. Never wait for this in load() or treeRead().
  let lastCounts=null,countJob=null;
  function noteCounts(force){
    if(syncing)return {invalid:true};
    if(countJob)return countJob;
    if(!force && lastCounts && Date.now()-lastCounts.at<30000)return lastCounts;
    const token=epoch;
    const job=(async()=>{
      const counts=new Map();
      for(let page=1;;page++){
        const data=await api.get(['notes'],{page,limit:100,order_by:'id',order_dir:'ASC',
          fields:['parent_id','is_conflict','deleted_time']});
        if(epoch!==token)return {invalid:true};
        for(const n of data.items){
          if(!n.parent_id||n.is_conflict||n.deleted_time)continue;
          counts.set(n.parent_id,(counts.get(n.parent_id)||0)+1);
        }
        if(!data.has_more)break;
        if(!data.items.length)return {invalid:true};
      }
      lastCounts={at:Date.now(),counts:Object.fromEntries(counts)};
      return lastCounts;
    })().catch(()=>({invalid:true})).finally(()=>{if(countJob===job)countJob=null;});
    countJob=job;
    return job;
  }
  async function syncChanged(active,withErrors){
    syncing=active;
    if(!active)syncError=!!withErrors;
    epoch++;invalidate();lastCounts=null;countJob=null;
    try{
      await panels.postMessage(panel,{refresh:!active,syncing,syncError});
    }catch{
      // The WebView can close mid-sync. A new one reads the state in bootstrap.
    }
  }
  await joplin.workspace.onSyncStart(()=>syncChanged(true));
  await joplin.workspace.onSyncComplete(event=>syncChanged(false,event?.withErrors));
  // Dialogs are created lazily, so opening the tree does not load tags or note titles.
  const dialogs=joplin.views.dialogs;
  let createDialog;
  async function createNotebook(){
    if(!createDialog)createDialog=await dialogs.create('bcoCreate');
    await dialogs.setHtml(createDialog,'<form name="create"><label>Новый блокнот<br><input style="width:min(320px,74vw);font:inherit;padding:8px;margin-top:8px" name="title" placeholder="Название" autofocus required></label></form>');
    await dialogs.setButtons(createDialog,[{id:'ok',title:'Создать'},{id:'cancel',title:'Отмена'}]);
    const result=await dialogs.open(createDialog);
    if(result.id!=='ok')return {cancelled:true};
    const name=String(result.formData?.create?.title||'').trim();
    if(!name)throw Error('Укажите название блокнота.');
    if(syncing)throw Error('Дождитесь окончания синхронизации.');
    const created=await api.post(['folders'],null,{title:name});
    invalidate();lastCounts=null;
    return {created:created.id};
  }
  async function handle(m){
    if(m.action==='sync'){
      if(syncing)return {syncing:true};
      if(busy||requestingSync)return {error:'Дождитесь завершения операции.'};
      requestingSync=true;
      try{
        // false explicitly requests a start, never a cancellation.
        const status=await joplin.commands.execute('synchronize',false);
        if(['error','init','auth'].includes(status))return {error:'Проверьте настройки синхронизации и авторизацию Joplin.'};
        return {syncing};
      }catch(e){return {error:e.message||String(e)};}
      finally{requestingSync=false;}
    }
    if(m.action==='counts')return noteCounts(m.force);
    if(m.action==='bootstrap'){
      const [hideScrollbar,view,tree]=await Promise.all([scrollbarHidden(),viewSettings({action:'readView'}),cache?{rows:cache,cached:true}:treeRead()]);
      return {view,mobile,syncing,syncError,hideScrollbar,...tree};
    }
    if(m.action==='readView'||m.action==='saveView')return viewSettings(m);
    if(m.action==='refreshTree')return busy?{invalid:true}:treeRead();
    if(busy) return {error:'Дождитесь завершения операции.'};
    busy=true;
    const initialEpoch=epoch;
    function guard(){
      if(requestingSync||syncing||epoch!==initialEpoch)throw Error('Синхронизация Joplin. Дождитесь завершения и нажмите ↻.');
    }
    let stage='Загрузка',saved=0;
    try {
      if(m.action==='destinations'||m.action==='reparent'){
        stage='Проверка расположения';
        guard();
        const folders=await pages(api,['folders'],['id','title','parent_id','share_id','encryption_applied','deleted_time']);
        guard();
        const {origin,target}=relocationTree(folders,m.id,m.parent);
        if(m.action==='destinations'){
          const choices=[];
          for(const id of ['',...folders.map(row=>row.id)]){
            let path;
            try{path=target(id);}catch{continue;}
            choices.push({id,path});
          }
          return {origin,choices};
        }
        const path=target(m.to);
        if(JSON.stringify([origin,path])!==m.paths)
          throw Error('Путь изменился. Выберите расположение заново.');
        stage='Перенос блокнота';
        invalidate();
        await api.put(['folders',m.id],null,{parent_id:m.to});
        saved=1;
        invalidate();
        stage='Проверка переноса. Если список устарел, нажмите ↻';
        const updated=await load('');
        guard();
        const moved=updated.find(f=>f.id===m.id);
        if(!moved || moved.parent_id!==m.to)throw Error('Joplin не подтвердил новое расположение.');
        invalidate();cache=updated;
        return {rows:updated};
      }
      if(m.action==='tags'){
        stage='Теги';
        const tags=await pages(api,['tags'],['id','title']);
        return {tags:tags.sort((a,b)=>a.title.localeCompare(b.title))};
      }
      if(m.action==='openTag'&&!mobile){
        stage='Открытие тега';
        await joplin.commands.execute('openTag',m.id);
        return {nativeTag:true};
      }
      if(m.action==='create'){stage='Новый блокнот';guard();return await createNotebook();}
      if(m.action==='browse'){
        const path=m.tagId?['tags',m.tagId,'notes']:['notes'];
        const result=await api.get(path,{fields:['id','title','parent_id','is_todo','is_conflict','deleted_time','user_updated_time'],page:m.page,limit:100,order_by:'user_updated_time',order_dir:'DESC'});
        return {items:result.items.filter(n=>!n.deleted_time&&!n.is_conflict),more:result.has_more};
      }
      if(m.action==='open'){
        stage='Открытие';
        if(m.folder)await joplin.commands.execute('openNote',m.id);
        else if(mobile){
          // Mobile Joplin routes internal links through openItem, including empty folders.
          try{
            await joplin.commands.execute('openItem',':/'+m.id);
          }catch(e){
            if(!/command not found|not registered/i.test(String(e)))throw e;
            return {fallback:true};
          }
        }else await joplin.commands.execute('openFolder',m.id);
        if(mobile){
          try{await joplin.commands.execute('dismissPluginPanels');}
          catch{return {opened:true,manualClose:true};}
        }
        return {opened:true};
      }
      const editing=m.action==='move'||m.action==='undo';
      if(editing)guard();
      const rows=await load(m.folder);
      if(m.folder&&lastCounts&&initialEpoch===epoch)lastCounts.counts[m.folder]=rows.length;
      if(!editing){if(!m.folder&&!syncing&&epoch===initialEpoch){invalidate();cache=rows;}return {rows};}
      stage='Проверка списка';
      guard();
      const group=rows.filter(x=>x.parent_id===m.parent);
      group.forEach(checkWritable);
      if(JSON.stringify(group.map(x=>[x.id,x.rank]))!==m.snapshot)
        throw Error('Порядок изменился. Нажмите ↻ и повторите.');
      const undo=m.action==='undo';
      const history=JSON.parse(await joplin.settings.value(journal));
      const same=h=>h.folder===m.folder && h.parent===m.parent;
      // A refused write may leave a checkpoint with no changes.
      const previous=history.find(h=>same(h)&&JSON.stringify(h.before)!==m.snapshot);
      const {result,writes}=undo?undoPlan(group,previous):plan(group,m.id,m.position);
      if(!writes.length)return {rows,position:m.position};
      if(undo && m.ticket!==previous.at)return {confirm:writes.length,ticket:previous.at};
      if(!undo && writes.length>1 && !m.confirmed)return {confirm:writes.length};
      const originals=new Map(snapshot(group));
      if(!undo){
        stage='Локальная копия';
        const entry={folder:m.folder,parent:m.parent,at:Date.now(),before:snapshot(group),changed:snapshot(writes)};
        const next=[entry,...history].slice(0,20);
        while(next.length>1 && JSON.stringify(next).length>500000)next.pop();
        if(JSON.stringify(next).length>500000)throw Error('Слишком большой список для безопасного восстановления.');
        guard();
        await joplin.settings.setValue(journal,JSON.stringify(next));
      }
      if(!m.folder)invalidate();
      for(const row of writes){
        stage='Запись '+(saved+1)+' из '+writes.length;
        guard();
        if(m.folder) {
          const fresh=await api.get(['notes',row.id],{fields:['parent_id','order','user_updated_time','deleted_time','encryption_applied','is_conflict']});
          checkWritable(fresh);
          if(fresh.parent_id!==m.folder || Number(fresh.order)!==originals.get(row.id))
            throw Error('Заметка изменилась. Обновите список.');
          guard();
          await api.put(['notes',row.id],null,{order:row.rank,user_updated_time:fresh.user_updated_time});
        } else {
          const fresh=await api.get(['folders',row.id],{fields:['parent_id','deleted_time','encryption_applied']});
          checkWritable(fresh);
          if((fresh.parent_id||'')!==m.parent || (Number(await api.userDataGet(2,row.id,key))||0)!==originals.get(row.id))
            throw Error('Блокнот изменился. Обновите список.');
          guard();
          await api.userDataSet(2,row.id,key,row.rank);
        }
        saved++;
      }
      stage='Проверка сохранённой позиции';
      const after=await load(m.folder);
      guard();
      const actual=new Map(snapshot(after));
      if(writes.some(r=>actual.get(r.id)!==r.rank))throw Error('Позиции не совпадают. Нажмите ↻.');
      if(after.filter(r=>r.parent_id===m.parent).map(r=>r.id).join()!==result.map(r=>r.id).join())
        throw Error('Joplin вернул другой порядок. Нажмите ↻.');
      if(undo)await joplin.settings.setValue(journal,JSON.stringify(history.filter((h,i)=>!same(h)||i>history.indexOf(previous))));
      guard();
      if(!m.folder){invalidate();cache=after;}
      return {rows:after,position:m.position,restored:undo};
    } catch(e) {return {error:stage+' · '+(e.message||String(e))+(saved?' · Записано: '+saved:'')};}
    finally {busy=false;}
  }
  await panels.onMessage(panel,handle);
  await panels.setHtml(panel,'<main id="bco"></main>');
  await panels.addScript(panel,'./panel.css');
  await panels.addScript(panel,'./panel.js');

}});
