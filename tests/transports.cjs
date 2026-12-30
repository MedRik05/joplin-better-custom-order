// Stand-ins below FileApiDriver. Only the calls used by this test are supported.
// Each run has its own in-memory store, no account, credentials or network.
const assert=require('node:assert/strict');
const ids={onedrive:3,nextcloud:5,webdav:6,dropbox:7,s3:8,server:9,cloud:10,saml:11};
function dav(store){
  const {FileApiDriverWebDav}=require('@joplin/lib/file-api-driver-webdav');
  const WebDavApi=require('@joplin/lib/WebDavApi').default;
  const api=new WebDavApi({baseUrl:()=>'https://example.invalid/sync',username:()=>'',password:()=>''});
  api.execPropFind=async(path,depth)=>{
    path=path.replace(/\/$/,'');
    const entries=[store.get(path),...(depth?store.list(path):[])];
    return {'d:multistatus':{'d:response':entries.map(r=>({
      'd:href':['/sync/'+r.path],
      'd:propstat':[{'d:prop':[{'d:getlastmodified':[r.date.toUTCString()],'d:resourcetype':r.dir?[{'d:collection':''}]:[]}]}]
    }))}};
  };
  api.exec=async(method,path,body)=>{
    path=path.replace(/\/$/,'');
    if(method==='MKCOL')return store.set(path,null,true);
    if(method==='GET')return store.get(path).body;
    if(method==='PUT')return store.set(path,body);
    if(method==='DELETE')return store.remove(path);
    throw Error(method);
  };
  return new FileApiDriverWebDav(api);
}
function oneDrive(store){
  const Driver=require('@joplin/lib/file-api-driver-onedrive').default;
  const meta=r=>({name:r.path.split('/').pop(),fileSystemInfo:{lastModifiedDateTime:r.date.toISOString()},...(r.dir?{folder:{}}:{file:{}})});
  const exec=async(method,url,q,body)=>{
    const path=url.replace(/:\/(children|content)$/,'').replace(/\/$/,'');
    if(method==='GET'){
      if(url.endsWith(':/children'))return {value:store.list(path).map(meta)};
      const item=store.get(path,'itemNotFound');
      return url.endsWith(':/content')?item.body:meta(item);
    }
    if(method==='POST')return meta(store.set(path+'/'+body.name,null,true));
    if(method==='PUT')return meta(store.set(path,body));
    if(method==='DELETE')return store.remove(path);
    throw Error(method);
  };
  return new Driver({exec,execText:exec,execJson:exec});
}
function s3(store){
  const {FileApiDriverAmazonS3}=require('@joplin/lib/file-api-driver-amazon-s3');
  const shim=require('@joplin/lib/shim').default;
  const meta=r=>({Key:r.path,LastModified:r.date});
  function request(command){
    const {Key,Body,Prefix}=command.input;
    switch(command.constructor.name){
      case 'HeadObjectCommand':return meta(store.get(Key,'NotFound'));
      case 'PutObjectCommand':return meta(store.set(Key,Body));
      case 'ListObjectsV2Command':return {Contents:store.list((Prefix||'').replace(/\/$/,'')).map(meta)};
      case 'DeleteObjectCommand':return store.remove(Key);
      default:throw Error(command.constructor.name);
    }
  }
  const driver=new FileApiDriverAmazonS3({config:{},send(command,callback){
    Promise.resolve().then(()=>request(command)).then(r=>callback(null,r),callback);
  }},'test');
  driver.s3GenerateGetURL=async path=>'fixture:'+path;
  shim.fetch=async url=>{
    assert(url.startsWith('fixture:'));
    const r=store.files.get(url.slice(8));
    return {ok:!!r,text:async()=>r?r.body:'<Error><Code>NoSuchKey</Code></Error>'};
  };
  return driver;
}
function server(store){
  const Driver=require('@joplin/lib/file-api-driver-joplinServer').default;
  const log=[];
  const upload=(path,body)=>{
    const r=store.set(path,body);
    const change={name:path,item_name:path,updated_time:r.date.getTime(),type:1,
      jop_updated_time:Date.parse(String(body).match(/^updated_time: (.+)$/m)?.[1])||0};
    log.push(change);
    return change;
  };
  return new Driver({async exec(method,url,q,body){
    if(method==='PUT'&&url==='api/batch_items'){
      return {items:Object.fromEntries(body.items.map(i=>[i.name,upload(i.name,i.body)]))};
    }
    const match=url.match(/^api\/items\/root:\/(.*):(?:\/(.*))?$/);
    if(!match)throw Error(method+' '+url);
    const [,path,op]=match;
    if(method==='GET'){
      if(op==='delta')return {cursor:String(log.length),items:log.slice(Number(q.cursor||0)),has_more:false};
      if(op==='children')return {items:store.list(path.replace(/\/\*$/,'')).map(r=>({name:r.path,updated_time:r.date.getTime()})),has_more:false};
      const r=store.get(path);
      if(op==='content')return r.body;
      return log.findLast(i=>i.name===path);
    }
    if(method==='PUT')return upload(path,body);
    if(method==='DELETE')return store.remove(path);
    throw Error(method+' '+url);
  }});
}
module.exports=function(target){
  if(target==='filesystem')return null;
  const id=ids[target];
  assert(Number.isInteger(id));
  if(target==='dropbox')return require('./dropbox-fixture.cjs')();
  const files=new Map();
  const store={files,
    get(path,code=404){
      if(!files.has(path))throw Object.assign(Error('Missing '+path),{code,name:String(code)});
      return files.get(path);
    },
    set(path,body,dir=false){
      const record={path,body,dir,date:new Date()};
      files.set(path,record);
      return record;
    },
    list(path){
      const prefix=path?path+'/':'';
      return [...files.values()].filter(r=>r.path!==path&&r.path.startsWith(prefix)&&!r.path.slice(prefix.length).includes('/'));
    },
    remove(path){files.delete(path);}
  };
  const base=id===3?'drive/root:/Apps/Joplin':'';
  store.set(base,null,true);
  const driver=(id===3?oneDrive:id===8?s3:id>=9?server:dav)(store);
  return {id,driver,base,check(){
    assert([...files.keys()].filter(k=>k.endsWith('.md')).length>=7);
    console.log(target,driver.constructor.name,'OK');
  }};
};
