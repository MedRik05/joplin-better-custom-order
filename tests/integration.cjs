// Run in a disposable installation of @joplin/lib@3.7.4 with sqlite3.
// Never use the library's live cloud test targets or authentication files.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const t=require('@joplin/lib/testing/test-utils');
require('@joplin/lib/shim-init-node').shimInit({nodeSqlite:require('sqlite3')});
const JoplinData=require('@joplin/lib/services/plugins/api/JoplinData').default;
const {default:events,EventName}=require('@joplin/lib/eventManager');
const Setting=require('@joplin/lib/models/Setting').default;
const target=process.argv[2]||'filesystem', dir=process.argv[3]||'dist';
const api=new JoplinData(JSON.parse(fs.readFileSync(dir+'/manifest.json','utf8')));
function synchronizer(t,id,transport){
  if(!transport)return t.synchronizer(id);
  const {FileApi}=require('@joplin/lib/file-api');
  const Synchronizer=require('@joplin/lib/Synchronizer').default;
  const remote=new FileApi(transport.base,transport.driver);
  remote.setSyncTargetId(transport.id);
  remote.setLogger(t.logger);
  const sync=new Synchronizer(t.db(id),remote,Setting.value('appType'));
  sync.setLogger(t.logger);
  sync.setShareService(null);
  sync.setEncryptionService(t.encryptionService(id));
  sync.setResourceService(t.resourceService(id));
  return sync;
}
async function plugin(platform){
  let start,handler,begin,finish;
  const store={};
  const panels={postMessage(){},create:()=>1,onMessage:(p,h)=>handler=h,setHtml(){},addScript(){}};
  const settings={registerSettings(defs){for(const k in defs)store[k]=defs[k].value;},registerSection(){},onChange(){},value:k=>store[k],setValue:(k,v)=>store[k]=v};
  const workspace={onSyncStart:f=>begin=f,onSyncComplete:f=>finish=f};
  const joplin={plugins:{register:o=>start=o.onStart},versionInfo:()=>({platform}),data:api,views:{panels},settings,workspace};
  vm.runInNewContext(fs.readFileSync(dir+'/index.js','utf8'),{joplin});
  await start();
  return {begin,finish,handler};
}
async function run(){
  t.setSyncTargetName('filesystem');
  const e2ee=process.argv.includes('--e2ee');
  const clients={};
  const transport=require('./transports.cjs')(target);
  // Model an external copier transferring all files only after Joplin has finished.
  const mirror=process.argv.includes('--mirror');
  if(mirror)assert.equal(target,'filesystem');
  const copyDir=id=>t.syncDir+'/copy-'+id;
  let active;
  for(const id of [1,2])await t.setupDatabaseAndSynchronizer(id);
  async function use(id){
    await t.switchClient(id);
    if(transport)Setting.setValue('sync.target',transport.id);
    Setting.setValue('sync.wipeOutFailSafe',true);
    if(!clients[id]){
      let store=transport;
      if(mirror){
        const Local=require('@joplin/lib/file-api-driver-local').default;
        fs.mkdirSync(copyDir(id),{recursive:true});
        store={driver:new Local(),id:t.syncTargetId(),base:copyDir(id)};
      }
      clients[id]={id,sync:synchronizer(t,id,store),ui:await plugin(id===1?'desktop':'mobile')};
    }
    active=clients[id];
  }
  let lockedTest=false;
  async function decrypt(){
    const Folder=require('@joplin/lib/models/Folder').default;
    const Note=require('@joplin/lib/models/Note').default;
    const encrypted=(await Folder.all()).filter(f=>f.encryption_applied);
    if(!lockedTest && encrypted.length){
      assert.equal(encrypted.length,4);
      const rows=await load();
      const test=await active.ui.handler({action:'move',parent:'',folder:'',id:rows.at(-1).id,position:1,confirmed:true,snapshot:snap(rows)});
      console.log('Move before decryption:',test.error||'accepted');
      assert.match(test.error||'',/расшифров/i);
      lockedTest=true;
      await t.loadEncryptionMasterKey(null,true);
    }
    for(const f of encrypted)await Folder.decrypt(f);
    for(const n of await Note.all())if(n.encryption_applied)await Note.decrypt(n);
  }
  async function sync(){
    const {ui,sync}=active;
    let started=false,finished=false;
    const begin=()=>{started=true;return ui.begin();};
    const end=event=>{finished=!event.withErrors;return ui.finish(event);};
    events.on(EventName.SyncStart,begin);
    events.on(EventName.SyncComplete,end);
    try{
      let report;
      active.context=await sync.start({context:active.context||{},onProgress:r=>report=r});
      for(const error of report.errors)throw error;
      assert(started&&finished,'Expected sync events without errors');
    }finally{
      events.off(EventName.SyncStart,begin);
      events.off(EventName.SyncComplete,end);
    }
    if(mirror)fs.cpSync(copyDir(active.id),copyDir(3-active.id),{recursive:true,preserveTimestamps:true});
    if(e2ee)await decrypt();
  }
  async function call(message){
    const res=await active.ui.handler(message);
    assert(!res.error,res.error);
    return res;
  }
  const load=async(folder='')=>(await call({action:'load',folder})).rows;
  const snap=rows=>JSON.stringify(rows.map(r=>[r.id,r.rank]));
  async function move(folder,id,position){
    const rows=(await load(folder)).filter(r=>r.parent_id===folder);
    const result=await call({action:'move',parent:folder,folder,id,position,confirmed:true,snapshot:snap(rows)});
    assert.equal(result.rows.filter(r=>r.parent_id===folder)[position-1].id,id);
  }
  await use(1);
  if(e2ee){
    require('@joplin/lib/services/synchronizer/syncInfoUtils').setEncryptionEnabled(true);
    await t.loadEncryptionMasterKey();
  }
  const folders=[];
  for(const title of ['A','B','C','D'])folders.push((await api.post(['folders'],null,{title})).id);
  const [a,b,c,d]=folders;
  const notes=[];
  for(const title of ['Один','Два','Три']){
    const n=await api.post(['notes'],null,{title,body:'Текст '+title,parent_id:a});
    notes.push(await api.get(['notes',n.id],{fields:['id','body','title','parent_id','user_updated_time']}));
  }
  const other=new JoplinData({id:'example.other'});
  await other.userDataSet(2,c,'sample','untouched');
  const verify=async()=>{
    assert.equal(await other.userDataGet(2,c,'sample'),'untouched');
    assert.equal((await load(a)).length,3);
    for(const n of notes)assert.deepEqual(await api.get(['notes',n.id],{fields:Object.keys(n).filter(k=>k!=='type_')}),n);
  };
  const state=async()=>JSON.stringify([(await load()).map(r=>[r.id,r.parent_id,r.rank]),snap(await load(a))]);
  const original=await state();
  await sync();await use(2);await sync();
  assert.equal(await state(),original);
  console.log(target,'initial sync OK');
  await use(1);
  await move('',c,2);
  await move(a,(await load(a))[0].id,3);
  const {origin,choices}=await call({action:'destinations',id:d,parent:''});
  await call({action:'reparent',id:d,parent:'',to:c,paths:JSON.stringify([origin,choices.find(x=>x.id===c).path])});
  await verify();
  const first=await state();
  await sync();await use(2);await sync();
  assert.equal(await state(),first);await verify();
  console.log(target,'A -> B: multi-write reorder, relocation, content, timestamps OK');
  const stale=(await load()).filter(r=>!r.parent_id);
  await move('',b,1);
  await move(a,(await load(a))[2].id,1);
  const second=await state();
  await sync();await use(1);await sync();
  transport?.reset?.();
  assert.equal(await state(),second);await verify();
  const rejected=await active.ui.handler({action:'move',parent:'',folder:'',id:a,position:1,confirmed:true,snapshot:snap(stale)});
  assert.match(rejected.error,/изменился/);
  assert.equal(await state(),second);
  await sync();await use(2);await sync();
  assert.equal(await state(),second);await verify();
  if(e2ee)assert(lockedTest);
  if(mirror)console.log('Two local sync directories, copy with preserved timestamps OK');
  transport?.check();
  console.log(target,'B -> A: single writes, stale move blocked, repeated sync OK');
  if(process.argv.includes('--conflict')){
    // The ordering device syncs before a second device uploads an edit to the same note.
    const Note=require('@joplin/lib/models/Note').default;
    const id=(await load(a)).at(-1).id;
    const change='Изменено на другом устройстве';
    await api.put(['notes',id],null,{body:change});
    await use(1);await move(a,id,1);await sync();await use(2);await sync();
    const conflicts=await Note.conflictedNotes();
    const body=(await Note.load(id)).body;
    assert(body===change||conflicts.some(n=>n.body===change),'Offline text missing');
    console.log(target,'offline body in main note:',body===change,'conflict copies:',conflicts.length);
  }
  if(process.argv.includes('--offline')){
    // Two profiles simultaneously promote different notes into the same first position.
    const rows=await load(a);
    await move(a,rows[2].id,1);
    await use(1);
    await move(a,rows[1].id,1);
    await sync();await use(2);await sync();await use(1);await sync();
    const converged=await state();
    await verify();
    await use(2);await sync();await verify();
    assert.equal(await state(),converged);
    const ranks=(await load(a)).map(n=>n.rank);
    console.log(target,'offline edits: both profiles agree, ranks',ranks);
  }
}
process.exitCode=1; // also fail if the event loop exits with a pending promise
run().then(()=>process.exit(0),e=>{console.error(e);process.exit(1);});
