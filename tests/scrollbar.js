const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const mock = require('./check');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',ignoreDefaultArgs:['--hide-scrollbars'],args:['--no-sandbox']});
 try{
  const prefs={};
  const {handler,folders,settings,panels}=await mock('desktop',prefs);
  assert.equal(settings.section.label,'Better Custom Order');
  assert.equal(settings.defs.hideScrollbar.type,3);
  assert.equal(settings.defs.hideScrollbar.public,true);
  assert.equal(prefs.hideScrollbar,false);
  const mobile=await mock('mobile',{hideScrollbar:true});
  assert.equal(mobile.settings.defs.hideScrollbar,undefined);
  assert.equal((await mobile.handler({action:'bootstrap'})).hideScrollbar,false);
  const books=['Архив проектов','Дневник','Документы','Заметки встреч','Идеи','Инструменты','Источники','Книги','Курсы','Материалы','Планы','Путешествия','Справочник','Учёба','Финансы','Черновики','Эскизы'];
  books.forEach((title,i)=>folders.push({id:'extra'+i,title}));
  const p=await browser.newPage({viewport:{width:360,height:580}});
  await p.exposeFunction('send',handler);
  await p.setContent('<main id="bco"></main>');
  await p.evaluate(()=>window.webviewApi={postMessage:window.send,onMessage(fn){window.receive=fn;}});
  panels.postMessage=(_,message)=>p.evaluate(m=>window.receive({message:m}),message);
  const change=async value=>{
    await settings.setValue('hideScrollbar',value);
    await settings.changed({keys:['hideScrollbar']});
  };
  await p.addStyleTag({path:'dist/panel.css'});
  await p.addScriptTag({path:'dist/panel.js'});
  const list=p.locator('section:visible').first();
  await p.locator('[data-id=f] .noteCount').filter({hasText:'205'}).waitFor();
  for(const [theme,bg,ink] of [['dark','#1d2023','#e5e7ea'],['light','#fbfcfd','#273544']]){
   await p.addStyleTag({content:'body{--joplin-color:'+ink+';background:'+bg+'}'});
   await list.evaluate(n=>n.scrollTop=0);
   await p.mouse.move(1,1);
   const css=await list.evaluate(n=>[n.offsetWidth-n.clientWidth,getComputedStyle(n,'::-webkit-scrollbar-thumb').backgroundColor,getComputedStyle(n,'::-webkit-scrollbar-track').backgroundColor]);
   console.log(theme,css);
   assert.equal(css[0],10);assert.equal(css[2],'rgba(0, 0, 0, 0)');
   if(process.env.PREVIEW)await p.screenshot({path:'tmp/scroll-'+theme+'.png'});
   const b=await list.boundingBox();
   await p.mouse.move(b.x+b.width-5,b.y+30);
   await p.mouse.down();await p.mouse.move(b.x+b.width-5,b.y+130,{steps:10});await p.mouse.up();
   await p.waitForFunction(()=>document.querySelector('section:not([hidden])').scrollTop>0,null,{timeout:1500});
   await p.mouse.move(110,b.y+30);await p.mouse.wheel(0,-1000);
   await p.waitForFunction(()=>document.querySelector('section:not([hidden])').scrollTop===0,null,{timeout:1500});
   await change(true);
   assert.equal(await list.evaluate(n=>n.offsetWidth-n.clientWidth),0);
   await p.mouse.wheel(0,200);
   await p.waitForFunction(()=>document.querySelector('section:not([hidden])').scrollTop>0,null,{timeout:1500});
   const restored=await mock('desktop',prefs);
   assert.equal((await restored.handler({action:'bootstrap'})).hideScrollbar,true);
   await change(false);
   assert.equal(await list.evaluate(n=>n.offsetWidth-n.clientWidth),10);
   console.log(theme,'hide, wheel, restart, show OK');
  }
 }finally{await browser.close();}
})();
