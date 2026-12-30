const mock=require('./check'),{chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--no-sandbox']});
 try{
 for(const dir of process.argv.slice(2).concat('dist')){
 const {handler,folders,api}=await mock('mobile',{},dir+'/index.js');
 for(let i=3;i<300;i++) folders.push({id:'f'+i,parent_id:i%10?'f':'',title:'Проект '+i});
 for(const method of ['get','userDataGet']){
   const fn=api[method];
   api[method]=async(...args)=>{await new Promise(r=>setTimeout(r,2));return fn(...args);};
 }
 const p=await browser.newPage({viewport:{width:360,height:680},hasTouch:true});
 await p.exposeFunction('send',handler);
 const js=require('fs').readFileSync(dir+'/panel.js','utf8');
 const css=require('fs').readFileSync(dir+'/panel.css','utf8');
 await p.evaluate(()=>{window.webviewApi={postMessage:window.send,onMessage(){}};
 window.measure=async(fn,selector,n)=>{
 const start=performance.now();
 fn();
 for(let i=0;i<200;i++){
  await new Promise(requestAnimationFrame);
  if(document.querySelectorAll('section:not([hidden]) '+selector).length===n){
    await new Promise(requestAnimationFrame);
    return Math.round(performance.now()-start);
  }
 }
 throw Error('timeout '+selector);
 };});
 for(let i=0;i<3;i++){
 await p.setContent('<main id="bco"></main>');
 await p.addStyleTag({content:css});
 const shown=await p.evaluate(js=>measure(()=>{const s=document.createElement('script');s.text=js;document.body.append(s)},'.row',300),js);
 await p.evaluate(()=>measure(()=>document.querySelector('[data-id=f] .name').click(),'.row',205));
 const back=await p.evaluate(()=>measure(()=>document.querySelector('header button').click(),'.row',300));
 console.log(dir,shown,back);
 await p.waitForTimeout(100);
 }
 await p.close();
 }
 }finally{await browser.close();}
})();
