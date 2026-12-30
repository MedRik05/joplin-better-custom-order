// A minimal local transport for the real Joplin Dropbox driver. No network or OAuth.
const assert=require('node:assert/strict');
module.exports=function(){
  const {FileApiDriverDropbox}=require('@joplin/lib/file-api-driver-dropbox');
  const files=new Map(),log=[],seen=new Set();
  let resetCursor=false,resetCount=0;
  function change(path,type,body){
    const metadata={'.tag':type,name:path.slice(path.lastIndexOf('/')+1),path_lower:path,
      server_modified:new Date(Math.floor(Date.now()/1000)*1000).toISOString()};
    if(type==='deleted')files.delete(path);
    else files.set(path,{metadata,body});
    log.push(metadata);
    return metadata;
  }
  function page(path,offset){
    const entries=[];
    while(offset<log.length && entries.length<3){
      const entry=log[offset++];
      if(entry.path_lower===path+'/'+entry.name)entries.push(entry);
    }
    return {cursor:JSON.stringify([path,offset]),has_more:offset<log.length,entries};
  }
  const api={async exec(method,url,body,headers){
    seen.add(url);
    const path=headers?JSON.parse(headers['Dropbox-API-Arg']).path:body.path;
    switch(url){
      case 'files/create_folder_v2':
        if(files.has(path))throw Object.assign(Error('conflict'),{code:'path/conflict'});
        return {metadata:change(path,'folder')};
      case 'files/upload':return change(path,'file',body);
      case 'files/download':
      case 'files/get_metadata':
        if(!files.has(path))throw Object.assign(Error('missing'),{code:'path/not_found'});
        return url==='files/download'?files.get(path).body:files.get(path).metadata;
      case 'files/delete_v2':return {metadata:change(path,'deleted')};
      case 'files/list_folder':{
        const entries=[...files.values()].map(x=>x.metadata).filter(e=>e.path_lower===path+'/'+e.name);
        return {entries,has_more:false,cursor:JSON.stringify([path,log.length])};
      }
      case 'files/list_folder/continue':
        if(resetCursor){
          resetCursor=false;resetCount++;
          throw Object.assign(Error('reset'),{code:'reset'});
        }
        return page(...JSON.parse(body.cursor));
      default:throw Error('Unhandled Dropbox request '+url);
    }
  }};
  return {
    id:7,base:'',driver:new FileApiDriverDropbox(api),
    reset(){resetCursor=true;},
    check(){
      for(const path of ['upload','download','list_folder','list_folder/continue','get_metadata'])
        assert(seen.has('files/'+path),path);
      assert.equal(resetCount,1);
      console.log('Dropbox API fixture: cursor reset handled, uploads',log.filter(e=>e['.tag']==='file').length);
    }
  };
};
