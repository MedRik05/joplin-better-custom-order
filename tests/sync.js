const assert=require('node:assert/strict');
const mock=require('./check');
(async()=>{
  for(const platform of ['mobile','desktop']){
    const client=await mock(platform);
    const {handler,begin,finish,panels,api,notes,folders,commands}=client;
    const move=async folder=>{
      const {rows}=await handler({action:'load',folder});
      return {action:'move',id:rows.at(-1).id,position:1,parent:folder,folder,confirmed:true,
        snapshot:JSON.stringify(rows.map(r=>[r.id,r.rank]))};
    };
    const f=await move(''),n=await move('f');
    let writes=0;
    for(const method of ['put','userDataSet','post']){
      const original=api[method];
      api[method]=(...args)=>{writes++;return original(...args);};
    }
    const events=[];
    panels.postMessage=(_id,data)=>events.push(data);
    await begin();await finish({withErrors:true});
    assert.equal(events.at(-1).syncError,true);
    assert.equal((await handler({action:'bootstrap'})).syncError,true);
    panels.postMessage=async()=>{throw Error('WebView closed');};
    await begin();await finish({withErrors:false});
    assert.equal((await handler({action:'bootstrap'})).syncError,false);
    let resolve;
    commands.execute=()=>new Promise(r=>resolve=r);
    const start=handler({action:'sync'});
    assert.match((await handler(f)).error,/Синхронизация/);
    assert((await handler({action:'sync'})).error);
    resolve('auth');
    assert.match((await start).error,/авторизацию/);
    const options=await handler({action:'destinations',id:'g',parent:''});
    const reparent={action:'reparent',id:'g',parent:'',to:'f',paths:JSON.stringify([options.origin,options.choices.find(c=>c.id==='f').path])};
    folders[0].encryption_applied=1;
    assert.match((await handler(f)).error,/расшифровки/);
    assert.match((await handler(reparent)).error,/расшифровки/);
    folders[0].encryption_applied=0;
    notes[2].encryption_applied=1;
    assert.match((await handler(n)).error,/расшифровки/);
    notes[2].encryption_applied=0;
    const get=api.get;
    for(const [msg,fields] of [[n,['is_conflict','deleted_time','encryption_applied']],[f,['deleted_time','encryption_applied']]]){
      for(const field of fields){
        api.get=async(path,q)=>{
          const row=await get(path,q);
          if(path.length!==2)return row;
          assert(q.fields.includes(field));
          return {...row,[field]:1};
        };
        assert((await handler(msg)).error,field);
      }
    }
    api.get=get;
    assert.equal(writes,0);
    assert.equal((await handler(n)).position,1);
    assert.equal(writes,1);
    console.log(platform,'sync errors, closed panel, pending command, encrypted/deleted/conflicted data OK');
  }
})();
