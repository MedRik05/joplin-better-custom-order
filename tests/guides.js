const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const mock=require('./check');
const oldDir=process.argv[2];
const build=oldDir||'dist';

(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',ignoreDefaultArgs:['--hide-scrollbars'],args:['--no-sandbox']});
 try{
 for(const touch of [false,true]){
  const {handler,folders}=await mock(touch?'mobile':'desktop',{},build+'/index.js');
  const p=await browser.newPage({viewport:{width:400,height:680},hasTouch:touch,deviceScaleFactor:touch?1.25:1});
  folders.length=0;
  const names=['Мир','Континенты','Север','Страны','Королевство','Области','Долина','Город','Квартал','Персонажи','Мастера','Персонаж с длинным именем'];
  const populate=depth=>{
    folders.length=0;
    for(let i=0;i<=depth;i++){
      const parent_id=i?'d'+(i-1):'';
      folders.push({id:'d'+i,parent_id,title:names[i]||'Уровень '+i});
      folders.push({id:'s'+i,parent_id,title:'Ярмарка '+i});
    }
  };
  populate(11);
  await p.exposeFunction('send',handler);
  await p.setContent('<main id="bco"></main>');
  await p.evaluate(()=>window.webviewApi={postMessage:window.send,onMessage(fn){window.receive=fn;}});
  await p.addStyleTag({path:build+'/panel.css'});
  await p.addStyleTag({content:'body{--joplin-color:#e5e7ea;--joplin-font-size:13px;background:#1d2023;}'});
  await p.addScriptTag({path:build+'/panel.js'});
  await p.locator('[data-id=d11] .noteCount').filter({hasText:'0'}).waitFor();
  const measure=()=>p.evaluate(()=>{
    let maxError=0,minName=Infinity;
    const cols=[];
    for(const row of document.querySelectorAll('.row')){
      const cells=row.querySelectorAll('.guides i');
      const marker=row.querySelector('.caret,.leaf').getBoundingClientRect();
      const depth=cells.length;
      const center=marker.x+marker.width/2;
      if(cols[depth]===undefined)cols[depth]=center;
      maxError=Math.max(maxError,Math.abs(center-cols[depth]));
      cells.forEach((c,i)=>{
        if(c.className)maxError=Math.max(maxError,Math.abs(c.getBoundingClientRect().x-cols[i]));
      });
      minName=Math.min(minName,row.querySelector('.name').getBoundingClientRect().width);
    }
    return {maxError,minName,depth:cols.length-1};
  });
  const check=async()=>{
    const r=await measure();
    assert(r.maxError<0.1,JSON.stringify(r));
    assert(r.minName>24,JSON.stringify(r));
    return r;
  };
  const initial=await measure();
  console.log(build,touch?'touch':'mouse','initial',initial);
  if(process.env.PREVIEW&&!touch){
    await p.locator('[data-id=d11]').evaluate(n=>n.scrollIntoView({block:'center'}));
    await p.screenshot({path:process.env.PREVIEW+'.png'});
  }
  if(!oldDir)await check();
  if(!touch)await p.locator('[data-id=d10] .name').click();
  for(const width of [551,411,356,285,220,319,400]){
    await p.setViewportSize({width,height:640});
    if(!oldDir)await check();
  }
  if(oldDir){console.log('after resize',await measure());await p.close();continue;}
  if(!touch)for(const hidden of [true,false]){
    await p.evaluate(value=>window.receive({message:{hideScrollbar:value}}),hidden);
    await check();
  }
  const caret=p.locator('[data-id=d6] .caret');
  await caret.click();
  assert.equal((await check()).depth,6);
  await caret.click();
  assert.equal((await check()).depth,11);
  populate(24);
  await p.getByRole('button',{name:'Обновить',exact:true}).click();
  await p.locator('[data-id=d24]').waitFor();
  for(const width of [240,400,630]){
    await p.setViewportSize({width,height:640});
    assert.equal((await check()).depth,24);
  }
  console.log('resize, collapse and deep tree OK');
  await p.close();
 }
 }finally{await browser.close();}
})();
