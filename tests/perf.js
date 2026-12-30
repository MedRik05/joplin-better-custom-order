const assert=require('node:assert/strict');
const mock=require('./check');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function run(file,old){
 const {handler,folders,api,begin,finish}=await mock('mobile',{},file);
 for(let i=3;i<300;i++)folders.push({id:'f'+i,parent_id:i%10?'f':'',title:'Проект '+i});
 await api.userDataSet(2,'h','rank.v1',4321);
 let calls=0;
 for(const method of ['get','userDataGet']){
   const fn=api[method];
   api[method]=async(...args)=>{calls++;await wait(2);return fn(...args);};
 }
 const start=performance.now();
 const cold=await handler(old?{action:'load',folder:''}:{action:'bootstrap'});
 console.log(file||'current',calls,'requests',Math.round(performance.now()-start),'ms (artificial delay, 2 ms/call)');
 assert.equal(cold.rows.length,300);
 assert.equal(cold.rows[0].id,'h');
 assert.equal(cold.rows[0].rank,4321);
 assert.equal(calls,old?303:3);
 if(old)return;
 assert(!cold.rows.some(x=>'user_data' in x));
 const warm=await handler({action:'bootstrap'});
 assert(warm.cached);assert.equal(calls,3);
 const oldSnapshot=JSON.stringify(cold.rows.filter(r=>!r.parent_id).map(r=>[r.id,r.rank]));
 await api.userDataSet(2,'f','rank.v1',5000);
 const refused=await handler({action:'move',folder:'',parent:'',id:'h',position:2,snapshot:oldSnapshot});
 assert.match(refused.error,/изменился/);
 const background=handler({action:'refreshTree'});
 await begin();await finish();
 assert((await background).invalid);
 const synced=await handler({action:'bootstrap'});
 assert(!synced.cached);assert.equal(synced.rows[0].id,'f');
 const get=api.get;
 api.get=async(...args)=>{
   const data=await get(...args);
   for(const row of data.items)delete row.user_data;
   return data;
 };
 const fallback=await handler({action:'refreshTree'});
 assert.deepEqual(fallback.rows.map(r=>r.rank),synced.rows.map(r=>r.rank));
 console.log('cache, sync invalidation, stale move, legacy fallback OK');
}
(async()=>{
 if(process.argv[2])await run(process.argv[2],true);
 await run(undefined,false);
})();
