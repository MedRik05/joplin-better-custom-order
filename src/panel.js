(()=>{
const root=document.getElementById('bco');
if(!root||root.childElementCount)return;
function el(tag,parent,text,cls){
  const n=document.createElement(tag);parent.append(n);
  if(text!==undefined)n.textContent=text;
  if(cls)n.className=cls;
  return n;
}
function button(p,text,title,fn){
  const b=el('button',p,text);b.title=title;b.setAttribute('aria-label',title);b.onclick=fn;return b;
}
const head=el('header',root),back=button(head,'‹','Блокноты',()=>returnToTree());
const title=el('strong',head,'Блокноты');
const toggle=button(head,'№','Панель позиции',()=>{
  controlsOn=!controlsOn;
  applyView();saveView();
});
button(head,'↻','Обновить',()=>collection?browse(collection.tag):showingTags?sidebarAction('tags'):load());
const info=el('div',root,'','info'),tree=el('section',root,undefined,'notebookTree'),notes=el('section',root),foot=el('footer',root);
const add=button(head,'+','Новый блокнот',()=>sidebarAction('create'));
add.className='addNotebook';
const nav=el('nav',root);
root.insertBefore(nav,info);
const tabs=el('div',head,undefined,'tabs');
head.insertBefore(tabs,title);
title.hidden=true;
const bookTab=button(tabs,'Блокноты','Блокноты',()=>changeTab(false));
const tagTab=button(tabs,'Теги','Теги',()=>changeTab(true));
bookTab.setAttribute('aria-pressed','true');
tagTab.setAttribute('aria-pressed','false');
const search=el('input',nav);
search.disabled=true;search.type='search';search.placeholder='Поиск по блокнотам';
search.setAttribute('aria-label',search.placeholder);
const allNotes=button(nav,'Все заметки','Все заметки',()=>browse(null));
const results=el('section',root,undefined,'matches');
root.insertBefore(results,foot);
results.hidden=true;
let showingTags=false,tags=[],activeTag='',bookQuery='',tagQuery='',scrollBeforeFilter=0,tagScroll=0;
const normalize=s=>String(s||'').trim().toLocaleLowerCase().replace(/ё/g,'е');
function filtering(){return showingTags||!!normalize(bookQuery);}
function detailView(detail){
  tabs.hidden=detail;title.hidden=!detail;
  nav.hidden=detail;
  toggle.hidden=detail?!!collection:filtering();
  add.hidden=detail||showingTags;
  back.setAttribute('aria-label',collection?.tag?'К тегам':'Блокноты');
  back.title=back.getAttribute('aria-label');
  results.hidden=detail||!filtering();
  if(!detail){
    tree.hidden=filtering();
    foot.hidden=!controlsOn||filtering();
  }
}
function filterView(){
  if(folder||collection)return;
  detailView(false);
  results.replaceChildren();
  if(!filtering()){tree.scrollTop=scrollBeforeFilter;info.textContent=hint;return;}
  const q=normalize(search.value);
  const items=showingTags?tags:(treeRows||[]);
  const parents=showingTags?null:new Map(items.map(x=>[x.id,x]));
  let total=0;
  const fragment=document.createDocumentFragment();
  for(const item of items){
    if(!normalize(item.title).includes(q))continue;
    total++;
    const name=item.title||'Без названия';
    if(showingTags){
      const b=button(fragment,name,name,()=>desktop?sidebarAction('openTag',item):browse(item));
      b.className='tagEntry';b.dataset.id=item.id;
      b.classList.toggle('picked',activeTag===item.id);
      continue;
    }
    const ancestors=[],seen=new Set([item.id]);
    let parent=parents.get(item.parent_id);
    while(parent&&!seen.has(parent.id)){
      ancestors.unshift(parent.title);seen.add(parent.id);parent=parents.get(parent.parent_id);
    }
    const row=el('div',fragment,undefined,'row');row.dataset.id=item.id;folderGestures(row,item);
    const native=()=>request({action:'open',folder:'',id:item.id,name});
    const internal=()=>load(item.id,name);
    const b=button(row,'',name,desktop?native:internal);
    b.className='matchName';
    el('strong',b,name);
    if(ancestors.length)el('small',b,ancestors.join(' › '));
    showCount(el('span',row,'','noteCount'),item.id);
    row.classList.toggle('activeFolder',activeFolder===item.id);
    if(desktop)button(row,'⇅','Сортировать заметки в панели плагина',internal).className='sortNotes';
    else button(row,'','Открыть в Joplin',native).className='openItem';
  }
  results.append(fragment);
  info.textContent=total?(showingTags?'Теги · ':'Найдено · ')+total:showingTags&&!tags.length?'Тегов пока нет':'Нет совпадений';
}
search.oninput=()=>{
  if(showingTags)tagQuery=search.value;
  else{
    if(!filtering())scrollBeforeFilter=tree.scrollTop;
    bookQuery=search.value;
  }
  filterView();results.scrollTop=0;
};
search.onkeydown=e=>{
  if(e.key==='Escape'){e.preventDefault();search.value='';search.oninput();}
};
async function changeTab(toTags){
  if(!ready||busy||drag||folder||collection)return;
  if(!filtering())scrollBeforeFilter=tree.scrollTop;
  if(showingTags)tagScroll=results.scrollTop;
  showingTags=toTags;
  tagTab.setAttribute('aria-pressed',String(toTags));
  bookTab.setAttribute('aria-pressed',String(!toTags));
  allNotes.hidden=toTags;
  search.placeholder=toTags?'Поиск по тегам':'Поиск по блокнотам';
  search.setAttribute('aria-label',search.placeholder);
  search.value=toTags?tagQuery:bookQuery;
  filterView();
  if(toTags)await sidebarAction('tags');
  else{refreshTree();refreshCounts();}
}
const syncBar=el('div',root,undefined,'syncBar');
const syncWarning=el('p',syncBar,'Ошибка синхронизации. Проверьте журнал Joplin.');
syncWarning.setAttribute('role','alert');
syncWarning.hidden=true;
const syncBtn=button(syncBar,'Синхронизировать','Синхронизировать Joplin',syncNow);
const browseList=el('section',root);
root.insertBefore(browseList,foot);
browseList.hidden=true;
let collection=null,syncActive=false,startingSync=false;
function syncState(value){
  syncActive=value;
  syncBtn.disabled=value||startingSync;
  syncBtn.textContent=value?'Синхронизация…':startingSync?'Запуск…':'Синхронизировать';
}
async function syncNow(){
  if(!ready||busy||syncActive||startingSync)return;
  startingSync=true;syncState(false);
  try{
    const reply=await webviewApi.postMessage({action:'sync'});
    if(reply.error)throw Error(reply.error);
    if(reply.syncing)syncState(true);
    info.textContent=syncActive?'Идёт синхронизация Joplin':'Запрос отправлен в Joplin';
  }catch(e){info.textContent=e.message;}
  finally{startingSync=false;syncState(syncActive);}
}
async function sidebarAction(action,item){
  if(!ready||busy||drag)return;
  busy=true;revision++;root.classList.add('busy');
  let reply;
  try{
    reply=await webviewApi.postMessage({action,id:item?.id});
    if(reply.error)throw Error(reply.error);
  }catch(e){info.textContent=e.message;return;}
  finally{busy=false;root.classList.remove('busy');}
  if(reply.tags){
    tags=reply.tags;filterView();results.scrollTop=tagScroll;
  }else if(reply.created){
    bookQuery=search.value='';filterView();
    await load('','Блокноты');
    const row=Array.from(tree.children).find(r=>r.dataset.id===reply.created);
    if(row){row.scrollIntoView({block:'nearest'});info.textContent='Блокнот создан';}
    else info.textContent='Блокнот создан. Обновите список кнопкой ↻.';
  }else if(reply.nativeTag){
    activeFolder='';
    tree.querySelector('.activeFolder')?.classList.remove('activeFolder');
    activeTag=item.id;
    for(const node of results.children)node.classList.toggle('picked',node.dataset.id===activeTag);
    info.textContent='Тег · '+item.title;
  }
}
async function browse(tag,page=1){
  if(!ready||busy||drag)return;
  busy=true;revision++;root.classList.add('busy');
  try{
    const r=await webviewApi.postMessage({action:'browse',tagId:tag?.id,page});
    if(r.error)throw Error(r.error);
    if(page===1){
      if(!collection){
        if(!filtering())treeScroll=tree.scrollTop;
        if(showingTags)tagScroll=results.scrollTop;
      }
      collection={tag,ids:new Set()};
      detailView(true);
      tree.hidden=notes.hidden=toggle.hidden=foot.hidden=nav.hidden=add.hidden=true;
      browseList.hidden=back.hidden=false;
      title.textContent=tag?'# '+tag.title:'Все заметки';
      browseList.replaceChildren();
    }
    browseList.querySelector('.more')?.remove();
    const names=new Map((treeRows||[]).map(r=>[r.id,r.title]));
    for(const n of r.items){
      if(collection.ids.has(n.id))continue;
      collection.ids.add(n.id);
      const b=button(browseList,'',n.title||'Без названия',()=>request({action:'open',folder:n.parent_id||'note',id:n.id}));
      b.className='browseNote';
      el('strong',b,(n.is_todo?'☐ ':'')+(n.title||'Без названия'));
      el('small',b,names.get(n.parent_id)||'');
    }
    if(r.more)button(browseList,'Показать ещё','Показать ещё',()=>browse(tag,page+1)).className='more';
    info.textContent=collection.ids.size?'По дате изменения · '+collection.ids.size+(r.more?'+':''):'Нет заметок';
  }catch(e){info.textContent=e.message;}
  finally{busy=false;root.classList.remove('busy');}
}
info.setAttribute('role','status');
let list=tree,treeRows=null,revision=0,ready=false;
let counts=null,countRequest=0;
function showCount(node,id){
  const n=counts===null?null:(counts[id]??0);
  node.textContent=n===null?'…':String(n);
  node.title=n===null?'Подсчёт заметок':'Заметок и задач в этом блокноте: '+n;
  node.setAttribute('aria-label',node.title);
}
function paintCounts(){
  for(const node of root.querySelectorAll('.noteCount'))showCount(node,node.parentElement.dataset.id);
}
async function refreshCounts(force=false){
  const token=++countRequest;
  try{
    const r=await webviewApi.postMessage({action:'counts',force});
    if(token!==countRequest)return;
    if(!r.counts)throw Error();
    counts=r.counts;
    paintCounts();
  }catch{
    if(token!==countRequest)return;
    for(const node of root.querySelectorAll('.noteCount')){
      node.textContent='–';node.title='Счётчик недоступен. Нажмите ↻.';
      node.setAttribute('aria-label',node.title);
    }
  }
}
let desktop=false,activeFolder='';
let hint='Нажмите на блокнот для списка заметок';
notes.hidden=true;back.hidden=true;
function switchList(id){
  collection=null;browseList.hidden=true;toggle.hidden=false;nav.hidden=add.hidden=!!id;
  foot.hidden=!controlsOn;
  folder=id;tree.hidden=!!id;notes.hidden=!id;
  list=id?notes:tree;
  back.hidden=!id;detailView(!!id);
}
function returnToTree(){
  if(busy||drag)return;
  if(!treeRows)return load('','Блокноты');
  revision++;
  switchList('');
  title.textContent='Блокноты';info.textContent=hint;
  rows=treeRows;chosen='';
  tree.querySelector('.selected')?.classList.remove('selected');
  notes.replaceChildren();resetFooter();
  if(filtering()){filterView();if(showingTags)results.scrollTop=tagScroll;}else tree.scrollTop=treeScroll;
  refreshTree();refreshCounts();
}
function resetFooter(){
  foot.replaceChildren();
  el('p',foot,desktop&&!folder?'Тяните за ☰ для перемещения. Кнопка ⇅ открывает сортировку заметок.':'Нажмите ☰ для выбора позиции или тяните за ☰. Кнопка ↗ открывает в Joplin.');
}
async function refreshTree(){
  const token=++revision;
  try{
    const r=await webviewApi.postMessage({action:'refreshTree'});
    if(token!==revision||folder||busy||collection)return;
    if(r.error)throw Error(r.error);
    if(r.invalid||drag){dirty=true;info.textContent='Обновите список кнопкой ↻';return;}
    const same=treeRows&&treeRows.length===r.rows.length&&r.rows.every((x,i)=>{
      const old=treeRows[i];
      return old.id===x.id&&old.parent_id===x.parent_id&&old.rank===x.rank&&old.title===x.title;
    });
    if(!same){rows=treeRows=r.rows;draw();if(filtering()&&!showingTags)filterView();}
  }catch(e){if(token===revision)info.textContent='Дерево может быть устаревшим · '+e.message;}
}
let folder='',rows=[],chosen='',busy=false,drag=false,dirty=false;
const closed=new Set();
let controlsOn=false,treeScroll=0;
function applyView(){
  toggle.setAttribute('aria-pressed',String(controlsOn));
  toggle.title=controlsOn?'Скрыть панель позиции':'Показать панель позиции';
  foot.hidden=!controlsOn;
}
async function saveView(){
  try{
    const reply=await webviewApi.postMessage({action:'saveView',closed:[...closed],controls:controlsOn});
    if(reply.error)throw Error(reply.error);
  }catch(e){info.textContent='Не удалось сохранить вид · '+e.message;}
}
async function init(){
  applyView();
  toggle.disabled=true;
  try{
    const r=await webviewApi.postMessage({action:'bootstrap'});
    desktop=r.mobile===false;
    root.classList.toggle('desktop',desktop);
    root.classList.toggle('noScrollBar',desktop&&!!r.hideScrollbar);
    syncState(!!r.syncing);
    syncWarning.hidden=!r.syncError;
    if(desktop)hint='Название — список Joplin · ⇅ — сортировка заметок';
    const v=r.view||{};
    for(const id of v.closed||[])closed.add(id);
    controlsOn=!!v.controls;applyView();
    if(r.error)throw Error(r.error);
    if(r.rows){
      rows=treeRows=r.rows;info.textContent=hint;draw();
    }
    if(r.cached||r.invalid||dirty){dirty=false;refreshTree();}
    if(v.error)info.textContent='Ошибка чтения настроек · '+v.error;
  }catch(e){info.textContent='Ошибка загрузки · '+e.message;}
  finally{ready=true;search.disabled=false;toggle.disabled=false;refreshCounts();}
}
// The same picker is used from the tree, notebook search and position controls.
const popup=el('dialog',root,undefined,'relocate');
let writingParent=false,dialogPointer=false;
// The synthetic click after an Android long press can hit the new dialog backdrop.
popup.addEventListener('pointerdown',()=>{dialogPointer=true;},true);
popup.addEventListener('click',e=>{
  if(e.detail&&!dialogPointer){e.preventDefault();e.stopImmediatePropagation();}
},true);
popup.addEventListener('cancel',e=>{if(writingParent)e.preventDefault();});
popup.onclick=e=>{if(e.target===popup&&!writingParent){
  const r=popup.getBoundingClientRect();
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)popup.close();
}};
function moveHeading(text){
  popup.replaceChildren();
  const bar=el('div',popup,undefined,'moveTitle');
  el('b',bar,text);
  button(bar,'×','Закрыть',()=>popup.close());
  popup.setAttribute('aria-label',text);
}
function folderMenu(item,direct=false){
  if(busy||drag||popup.open||collection||folder||showingTags)return;
  revision++;
  popup.classList.remove('picker');
  moveHeading(item.title||'Без названия');
  const start=button(popup,'Переместить в…','Переместить в…',()=>pickParent(item));
  start.className='moveAction';
  dialogPointer=false;popup.showModal();
  if(direct)pickParent(item);
  else start.focus();
}
function folderGestures(row,item){
  let timer=0,skipUntil=0;
  function cancel(){clearTimeout(timer);timer=0;}
  function show(){
    cancel();
    if(popup.open||drag)return;
    skipUntil=Date.now()+850;
    folderMenu(item);
  }
  row.addEventListener('contextmenu',e=>{e.preventDefault();show();});
  row.addEventListener('keydown',e=>{
    if(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10')){e.preventDefault();show();}
  });
  row.addEventListener('pointerdown',e=>{
    cancel();
    if(e.pointerType==='mouse'||!e.isPrimary||e.target.closest('.grip'))return;
    const x=e.clientX,y=e.clientY;
    row.onpointermove=p=>{if(Math.hypot(p.clientX-x,p.clientY-y)>9)cancel();};
    timer=setTimeout(()=>{if(row.isConnected)show();},520);
  });
  for(const name of ['pointerup','pointercancel','pointerleave'])row.addEventListener(name,cancel);
  row.addEventListener('click',e=>{
    if(Date.now()<skipUntil){e.preventDefault();e.stopImmediatePropagation();}
  },true);
}
function pathText(path){return path.length?path.map(pair=>pair[1]||'Без названия').join(' › '):'Верхний уровень';}
let pickerSerial=0;
async function pickParent(item){
  const serial=++pickerSerial;
  const source={id:item.id,parent:item.parent_id||''};
  popup.classList.add('picker');
  moveHeading('Переместить в…');
  const origin=el('div',popup,'Проверка расположения…','moveOrigin');
  try{
    const reply=await webviewApi.postMessage({action:'destinations',...source});
    if(!popup.open||serial!==pickerSerial)return;
    if(reply.error)throw Error(reply.error);
    origin.textContent='Из • '+pathText(reply.origin);
    const input=el('input',popup);
    input.type='search';input.placeholder='Поиск по названию или пути';
    input.setAttribute('aria-label','Поиск расположения');
    const choices=el('div',popup,undefined,'destinations');
    const status=el('div',popup,'Выберите новое расположение','moveStatus');
    status.setAttribute('role','status');
    const buttons=el('div',popup,undefined,'moveButtons');
    const cancel=button(buttons,'Отмена','Отмена',()=>popup.close());
    let selected=null;
    const confirm=button(buttons,'Переместить','Подтвердить перенос',async()=>{
      if(!selected||busy||writingParent)return;
      const to=selected.id,paths=JSON.stringify([reply.origin,selected.path]);
      busy=writingParent=true;revision++;
      popup.querySelectorAll('button,input').forEach(b=>b.disabled=true);
      status.textContent='Перемещение…';
      try{
        const response=await webviewApi.postMessage({action:'reparent',...source,to,paths});
        if(response.error)throw Error(response.error);
        popup.close();
        treeRows=rows=response.rows;
        bookQuery=search.value='';chosen=item.id;
        for(const [id] of selected.path)closed.delete(id);
        saveView();
        switchList('');draw();
        tree.querySelector('.selected')?.scrollIntoView({block:'nearest'});
        info.textContent='Перемещено · '+pathText(selected.path);
      }catch(e){
        status.textContent=e.message;
        popup.querySelector('.moveTitle button').disabled=cancel.disabled=false;
        cancel.textContent='Закрыть';
      }finally{
        busy=writingParent=false;
        if(dirty){dirty=false;refreshTree();refreshCounts();}
      }
    });
    confirm.className='primary';confirm.disabled=true;
    const sorted=reply.choices.map(c=>({...c,label:pathText(c.path)}))
      .sort((a,b)=>a.id&&b.id?a.label.localeCompare(b.label):a.id?1:-1);
    function render(){
      const q=normalize(input.value);
      choices.replaceChildren();selected=null;confirm.disabled=true;
      status.textContent='Выберите новое расположение';
      for(const entry of sorted){
        if(!normalize(entry.label).includes(q))continue;
        const b=button(choices,'',entry.label,()=>{
          choices.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed','false');
          b.setAttribute('aria-pressed','true');selected=entry;confirm.disabled=false;
          status.textContent='Куда • '+entry.label;
        });
        b.dataset.destination=entry.id;b.setAttribute('aria-pressed','false');
        el('span',b,entry.path.length?entry.path.at(-1)[1]||'Без названия':entry.label);
        if(entry.path.length>1)el('small',b,pathText(entry.path.slice(0,-1)));
      }
      if(!choices.childElementCount)el('p',choices,sorted.length?'Нет совпадений':'Нет доступных мест для переноса');
      choices.scrollTop=0;
    }
    input.oninput=render;render();
    if(desktop)input.focus();
  }catch(e){if(serial===pickerSerial)origin.textContent=e.message;}
}
popup.addEventListener('close',()=>{if(!popup.open)pickerSerial++;});
function groupOf(item){return rows.filter(r=>r.parent_id===item.parent_id);}
async function request(m,name){
  if(!ready||busy)return;
  revision++;busy=true;root.classList.add('busy');info.textContent='Подождите…';
  try{
    const r=await webviewApi.postMessage(m);
    if(r.error)throw Error(r.error);
    if(r.confirm){
      info.textContent='Позиции совпадают или нет промежутка. Обновить порядок у '+r.confirm+' элементов?';
      if(r.ticket)info.textContent='Вернуть порядок до '+new Date(r.ticket).toLocaleString()+'? Изменится позиций: '+r.confirm+'. ';
      button(info,'Да','Подтвердить',()=>request({...m,confirmed:true,ticket:r.ticket}));
      button(info,'Отмена','Отменить',()=>info.textContent='Отменено');
      return;
    }
    if(r.fallback){
      busy=false;
      await load(m.id,m.name);
      if(folder===m.id)info.textContent='Переход недоступен. Список открыт в плагине.';
      return;
    }
    if(r.opened&&desktop&&!m.folder){
      activeFolder=m.id;
      for(const row of [...tree.children,...results.children])row.classList.toggle('activeFolder',row.dataset.id===activeFolder);
      info.textContent=hint;
      return;
    }
    if(r.opened){info.textContent=r.manualClose?'Закройте панель крестиком':'Открыто в Joplin';return;}
    const returning=folder&&!m.folder;
    if(!folder&&m.folder&&!filtering())treeScroll=list.scrollTop;
    if(m.folder!==folder){chosen='';list.scrollTop=0;}
    switchList(m.folder);rows=r.rows;
    if(!folder){
      treeRows=rows;
      if(m.action==='load')refreshCounts(true);
    }else if(counts){
      counts[folder]=rows.length;
      paintCounts();
    }
    if(name!==undefined) title.textContent=name;
    back.hidden=!folder;
    info.textContent=r.restored?'Порядок восстановлен':r.position?'Сохранено · № '+r.position:folder?'Заметки · '+rows.length+' · включая задачи':hint;
    draw();
    if(!folder&&filtering())filterView();
    if(returning&&!filtering())list.scrollTop=treeScroll;
    if(r.position) list.querySelector('.selected')?.scrollIntoView({block:'nearest'});
  }catch(e){info.textContent='Ошибка · '+e.message;}
  finally{busy=false;root.classList.remove('busy');if(dirty){dirty=false;info.textContent+=' · После синхронизации нажмите ↻';}}
}
function load(id=folder,name){return request({action:'load',folder:id},name);}
function move(item,position){
  const group=groupOf(item);
  chosen=item.id;
  return request({action:'move',folder,parent:item.parent_id,id:item.id,position,snapshot:JSON.stringify(group.map(x=>[x.id,x.rank]))});
}
function select(item){
  chosen=item.id;
  for(const row of list.children)row.classList.toggle('selected',row.dataset.id===chosen);
  foot.replaceChildren();
  const group=groupOf(item),i=group.indexOf(item)+1,n=group.length;
  el('strong',foot,item.title||'Без названия');
  if(!folder)button(foot,'Переместить в…','Переместить в…',()=>folderMenu(item,true));
  button(foot,'↶ Отменить перестановку','Отменить последнее перемещение в этом списке',()=>request({
    action:'undo',folder,parent:item.parent_id,snapshot:JSON.stringify(groupOf(item).map(x=>[x.id,x.rank]))
  }));
  const controls=el('div',foot);
  for(const [icon,label,pos] of [['⇈','В начало',1],['↑','Выше',i-1],['½','В середину',Math.ceil(n/2)],['↓','Ниже',i+1],['⇊','В конец',n]])
    button(controls,icon,label,()=>move(item,pos)).disabled=pos<1||pos>n||pos===i;
  const line=el('div',foot);
  el('span',line,'№');
  const input=el('input',line);input.type='number';input.min=1;input.max=n;input.step=1;input.value=i;input.inputMode='numeric';
  input.setAttribute('aria-label','Позиция');
  el('span',line,'из '+n);
  const go=()=>{if(input.value&&input.reportValidity())move(item,Number(input.value));};
  button(line,'Переместить','Переместить на позицию',go);
  input.onkeydown=e=>{if(e.key==='Enter')go();};
}
function bind(handle,item){
  handle.onpointerdown=e=>{
    if(e.button!==0||busy||drag)return;
    drag=true;handle.setPointerCapture(e.pointerId);
    select(item);
    const group=groupOf(item),start=e.clientY;
    let y=start,target,frame;
    const update=()=>{
      if(Math.abs(y-start)>5){
        const bounds=list.getBoundingClientRect();
        if(y<bounds.top+24)list.scrollTop-=6;
        else if(y>bounds.bottom-24)list.scrollTop+=6;
        const row=document.elementFromPoint(bounds.left+bounds.width/2,Math.max(bounds.top+2,Math.min(y,bounds.bottom-2)))?.closest('.row');
        target?.classList.remove('drop');
        target=row&&group.some(x=>x.id===row.dataset.id)?row:null;
        target?.classList.add('drop');
      }else{target?.classList.remove('drop');target=null;}
      frame=requestAnimationFrame(update);
    };
    update();
    handle.onpointermove=ev=>{y=ev.clientY;};
    handle.onlostpointercapture=handle.onpointercancel=handle.onpointerup=ev=>{
      if(!drag)return;
      drag=false;cancelAnimationFrame(frame);target?.classList.remove('drop');
      if(ev.type==='pointerup'&&target&&target.dataset.id!==item.id)
        move(item,group.findIndex(x=>x.id===target.dataset.id)+1);
    };
  };
}
function draw(){
  const scroll=list.scrollTop;
  list.replaceChildren();foot.replaceChildren();
  const byParent=new Map();
  for(const r of rows){
    if(!byParent.has(r.parent_id))byParent.set(r.parent_id,[]);
    byParent.get(r.parent_id).push(r);
  }
  if(!folder){
    // Include collapsed branches so toggling a branch doesn't shift its neighbours.
    let depth=0,level=byParent.get('')||[];
    while(level.length){
      level=level.flatMap(node=>byParent.get(node.id)||[]);
      if(level.length)depth++;
    }
    tree.style.setProperty('--tree-depth',String(Math.max(1,depth)));
  }
  function branch(parent,lines){
    const siblings=byParent.get(parent)||[];
    for(const [index,item] of siblings.entries()){
      const more=index<siblings.length-1;
      const row=el('div',list,undefined,'row');row.dataset.id=item.id;
      if(!folder)folderGestures(row,item);

      const h=button(row,'☰','Выбрать или перетащить',()=>select(item));h.className='grip';bind(h,item);
      if(!folder){
        const guides=el('span',row,undefined,'guides');
        guides.setAttribute('aria-hidden','true');
        lines.forEach((_,i)=>{
          const last=i===lines.length-1;
          el('i',guides,undefined,last?(more?'fork':'end'):(lines[i+1]?'line':''));
        });
        if(byParent.has(item.id)){
          const caret=button(row,'','Свернуть или раскрыть',()=>{
            if(!closed.delete(item.id))closed.add(item.id);
            saveView();draw();
          });
          caret.className='caret';caret.setAttribute('aria-expanded',String(!closed.has(item.id)));
        }else el('span',row,'','leaf');
      }
      const name=item.title||'Без названия';
      const native=()=>request({action:'open',folder,id:item.id,name});
      const internal=()=>load(item.id,name);
      const desktopFolder=desktop&&!folder;
      const label=button(row,(item.is_todo?'☐ ':'')+name,name,folder?()=>select(item):desktopFolder?native:internal);
      label.className='name';
      if(!folder)showCount(el('span',row,'','noteCount'),item.id);
      if(desktopFolder){
        row.classList.toggle('activeFolder',activeFolder===item.id);
        button(row,'⇅','Сортировать заметки в панели плагина',internal).className='sortNotes';
      }else button(row,'','Открыть в Joplin',native).className='openItem';
      if(!folder&&!closed.has(item.id))branch(item.id,[...lines,more]);
    }
  }
  branch(folder,[]);
  if(!list.children.length)el('p',list,folder?'В блокноте нет заметок':'Нет блокнотов');
  const selected=rows.find(x=>x.id===chosen);
  if(selected&&[...list.children].some(r=>r.dataset.id===chosen))select(selected);
  else resetFooter();
  list.scrollTop=scroll;
}
webviewApi.onMessage(event=>{
  const data=event?.message||event;
  if(typeof data?.hideScrollbar==='boolean'){
    root.classList.toggle('noScrollBar',desktop&&data.hideScrollbar);
    return;
  }
  if(typeof data?.syncError==='boolean')syncWarning.hidden=!data.syncError;
  if(typeof data?.syncing==='boolean')syncState(data.syncing);
  if(data?.syncing)return;
  if(collection){if(!busy)browse(collection.tag);return;}
  if(ready)refreshCounts(true);
  if(!ready||busy||drag){dirty=true;return;}
  if(showingTags)sidebarAction('tags');
  else if(!folder)refreshTree();
  else if(chosen)info.textContent='Синхронизация завершена · нажмите ↻';
  else load();
});
init();
})();
