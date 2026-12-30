const assert=require('node:assert/strict'),fs=require('fs'),vm=require('vm');
const core=fs.readFileSync('src/core.js','utf8');
const {compare,plan}=new Function(core+';return {compare,plan}')();
let count=0;
for(const step of [0,1,1000])for(const size of [2,3,7,30]){
 const rows=Array.from({length:size},(_,id)=>({id,rank:(size-id)*step,created:-id}));
 for(const row of rows)for(let i=1;i<=size;i++){
   const {writes,result}=plan(rows,row.id,i);
   const after=rows.map(r=>writes.find(w=>w.id===r.id)||r).sort(compare);
   assert.equal(after[i-1].id,row.id);
   assert.deepEqual(after.map(x=>x.id),result.map(x=>x.id));count++;
 }
}
console.log(count,'moves OK');
async function mock(platform='desktop',store={},file='dist/index.js'){
 let start,handler,fail=false;
 const notes=Array.from({length:205},(_,i)=>({id:'n'+i,parent_id:'f',title:'Заметка '+i,order:500000-i*1000,user_updated_time:12}));
 const folders=[{id:'f',title:'Работа'},{id:'g',title:'Архив'},{id:'h',title:'Дом'}];
 const tags=[{id:'one',title:'Проект <A>'},{id:'two',title:'Книга'}];
 const ranks={};
 const api={
  get:async(path,q)=>{
    if(path[0]==='folders'&&path.length===2)return folders.find(x=>x.id===path[1]);
    if(path[0]==='notes'&&path.length===2)return notes.find(x=>x.id===path[1]);
    const src=path[0]==='tags'?(path.length===1?tags:notes.slice(0,2)):path.length===1&&path[0]==='folders'?folders:notes;
    const items=structuredClone(src.slice((q.page-1)*100,q.page*100));
    if(q.fields.includes('user_data'))for(const row of items){
      row.user_data=ranks[row.id]===undefined?'':JSON.stringify({'io.github.bettercustomorder.joplin':{'rank.v1':{v:ranks[row.id],t:1}}});
    }
    return {items,has_more:q.page*100<src.length};
  },
  post:async(path,q,props)=>{
    assert.equal(path[0],'folders');
    const f={id:'created',title:props.title};folders.push(f);return f;
  },
  put:async(path,q,props)=>{
    if(fail)throw Error('READ_ONLY');
    if(path[0]==='folders'){
      assert.deepEqual(Object.keys(props),['parent_id']);
      const row=folders.find(f=>f.id===path[1]);
      if(!row)throw Error('not found');
      row.parent_id=props.parent_id;
      return row;
    }
    assert.deepEqual(Object.keys(props).sort(),['order','user_updated_time']);
    assert.equal(props.user_updated_time,12);
    Object.assign(notes.find(x=>x.id===path[1]),props);
  },
  userDataGet:async(t,id)=>ranks[id],
  userDataSet:async(t,id,k,v)=>{ranks[id]=v;}
 };
 let begin,finish;const calls=[];
 const commands={execute:async(...args)=>{calls.push(args);}};
 const settings={registerSection(id,section){this.section=section;},onChange(fn){this.changed=fn;},registerSettings(defs){this.defs=defs;for(const k in defs)store[k]??=defs[k].value;},value:k=>store[k],setValue:(k,v)=>store[k]=v};
 const workspace={onSyncStart:f=>begin=f,onSyncComplete:f=>finish=f};
 const dialogs={create:id=>id,setHtml:(id,html)=>dialogs.html=html,setButtons(){},addScript(){},open:()=>({id:'cancel'})};
 const panels={postMessage(){},create:()=>1,onMessage:(p,h)=>handler=h,setHtml(){},addScript(){}};
 vm.runInNewContext(fs.readFileSync(file,'utf8'),{joplin:{commands,versionInfo:()=>({platform}),data:api,plugins:{register:o=>start=o.onStart},views:{panels,dialogs},workspace,settings}});
 await start();
 return {handler,settings,panels,dialogs,folders,calls,commands,begin,finish,api,notes,fail:()=>fail=true};
}
module.exports=mock;
if(require.main===module)(async()=>{
 const features=await mock();
 assert((await features.handler({action:'create'})).cancelled);
 assert.equal(features.folders.length,3);
 await features.begin();assert((await features.handler({action:'sync'})).syncing);
 assert.equal(features.calls.length,0);await features.finish();
 await features.handler({action:'sync'});assert.deepEqual(features.calls,[['synchronize',false]]);
 const counter=await mock();
 counter.notes.push({parent_id:'g',deleted_time:1},{parent_id:'g',is_conflict:1},{parent_id:'g',is_todo:1});
 let pagesRead=0;
 const get=counter.api.get;
 counter.api.get=(path,q)=>{if(path[0]==='notes'){pagesRead++;assert(!q.fields.includes('body'));}return get(path,q);};
 const query={action:'counts'};
 const result=await counter.handler(query);
 assert.equal(result.counts.f,205);assert.equal(result.counts.g,1);
 await counter.handler(query);assert.equal(pagesRead,3);
 counter.notes.push({parent_id:'g'});
 assert.equal((await counter.handler({...query,force:true})).counts.g,2);
 await counter.begin();assert((await counter.handler(query)).invalid);
 await counter.finish();counter.notes.pop();
 assert.equal((await counter.handler(query)).counts.g,1);
 console.log('counts, cache, tasks, exclusions and sync OK');
 const prefs={};
 const mobile=await mock('mobile',prefs);
 await mobile.handler({action:'saveView',closed:['g','h'],controls:true});
 const restart=await mock('mobile',prefs);
 const view=await restart.handler({action:'readView'});
 assert.equal(JSON.stringify(view),JSON.stringify({closed:['g','h'],controls:true}));
 await restart.handler({action:'open',folder:'',id:'f'});
 await restart.handler({action:'open',folder:'f',id:'n0'});
 assert.deepEqual(restart.calls,[['openItem',':/f'],['dismissPluginPanels'],['openNote','n0'],['dismissPluginPanels']]);
 const errors=[];
 restart.commands.execute=async cmd=>{errors.push(cmd);throw Error('Open failed')};
 assert.match((await restart.handler({action:'open',folder:'f',id:'n0'})).error,/Open failed/);
 assert.deepEqual(errors,['openNote']);
 restart.commands.execute=async cmd=>{if(cmd==='dismissPluginPanels')throw Error('missing')};
 assert.equal((await restart.handler({action:'open',folder:'f',id:'n0'})).manualClose,true);
 restart.commands.execute=async()=>{throw Error('Command not found: openItem')};
 assert.equal((await restart.handler({action:'open',folder:'',id:'f'})).fallback,true);
 const desk=await mock();
 await desk.handler({action:'open',folder:'',id:'f'});
 await desk.handler({action:'open',folder:'f',id:'n0'});
 assert.deepEqual(desk.calls,[['openFolder','f'],['openNote','n0']]);
 console.log('settings restart and command routing OK');
 const {handler,fail}=await mock();
 const {rows}=await handler({folder:'f'});
 assert.equal(rows.length,205);
 const m={action:'move',folder:'f',parent:'f',id:'n204',position:1,snapshot:JSON.stringify(rows.map(r=>[r.id,r.rank]))};
 fail();assert.match((await handler(m)).error,/Запись.*READ_ONLY/);
 m.snapshot='stale';assert.match((await handler(m)).error,/изменился/);
 const client=await mock();
 const snap=async folder=>JSON.stringify((await client.handler({folder})).rows.map(x=>[x.id,x.rank]));
 m.snapshot=await snap('f');
 await client.begin();
 assert.match((await client.handler(m)).error,/Синхронизация/);
 await client.finish();
 assert.equal((await client.handler(m)).position,1);
 const undo={action:'undo',folder:'f',parent:'f',snapshot:await snap('f')};
 const preview=await client.handler(undo);
 assert.equal(preview.confirm,1);
 client.notes[2].order+=10;
 assert.match((await client.handler({...undo,snapshot:await snap('f'),ticket:preview.ticket})).error,/изменился/);
 const initial=await snap('');
 const set=client.api.userDataSet;
 client.api.userDataSet=async(...args)=>{await set(...args);await client.begin();};
 const partial=await client.handler({folder:'',parent:'',id:'g',position:3,action:'move',confirmed:true,snapshot:initial});
 assert.match(partial.error,/Записано: 1/);
 await client.finish();client.api.userDataSet=set;
 const recover={action:'undo',folder:'',parent:'',snapshot:await snap('')};
 const {ticket}=await client.handler(recover);
 assert.equal((await client.handler({...recover,ticket})).restored,true);
 assert.equal(await snap(''),initial);
 console.log('sync, conflict, partial write recovery OK');
 console.log('pagination, failure and stale edits OK');
})();
