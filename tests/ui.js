const mock=require('./check'),{chromium}=require('playwright'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',args:['--no-sandbox']});
 try{
 for(const touch of [true,false]){
 const {handler,folders,calls,dialogs}=await mock(touch?'mobile':'desktop');
 folders.push({id:'c',parent_id:'g',title:'Материалы'},{id:'a',parent_id:'c',title:'Древесина'},{id:'b',parent_id:'c',title:'Металлы'},{id:'d',parent_id:'g',title:'Ремесло и Крафт'});
 const p=await browser.newPage({viewport:{width:touch?360:320,height:680},hasTouch:touch});
 p.setDefaultTimeout(3000);
 let unblock;
 await p.exposeFunction('send',async m=>{
    if(m.action==='refreshTree'&&unblock===null)await new Promise(r=>unblock=r);
    return handler(m);
 });
 await p.setContent('<main id="bco"></main>');
 await p.evaluate(()=>window.webviewApi={postMessage:window.send,onMessage(f){window.receive=f;}});
 await p.addStyleTag({path:'dist/panel.css'});
 await p.addScriptTag({path:'dist/panel.js'});
 await p.getByText('Металлы').waitFor();
 await p.locator('[data-id=f] .noteCount').filter({hasText:'205'}).waitFor();
 assert.equal(await p.locator('[data-id=g] .noteCount').textContent(),'0');
 assert.equal(await p.locator('footer').isVisible(),false);
 await p.locator('section:visible .grip').first().click();
 assert.equal(await p.locator('footer').isVisible(),false);
 if(process.env.PREVIEW&&touch){await p.addStyleTag({content:'body{--joplin-background-color:#202124;background:#202124;--joplin-color:#ededed;--joplin-font-size:16px}'});await p.screenshot({path:'tmp/tree.png'});}
 assert.ok((await p.locator('[data-id=a] .guides').boundingBox()).width>20);
 await p.locator('[data-id=c] .caret').click();
 await p.getByRole('button',{name:'Панель позиции'}).click();
 await p.setContent('<main id="bco"></main>');
 await p.addStyleTag({path:'dist/panel.css'});
 await p.addScriptTag({path:'dist/panel.js'});
 await p.getByText('Материалы').waitFor();
 assert.equal(await p.getByText('Металлы').count(),0);
 assert.equal(await p.locator('footer').isVisible(),true);
 await p.locator('section:visible .grip').first().click();
 await p.getByText('⇊').click();
 await p.getByText('Да',{exact:true}).click();
 await p.getByText('Сохранено').waitFor();
 await p.getByText('Работа',{exact:true}).first().click();
 if(!touch){
   await p.locator('[data-id=f].activeFolder').waitFor();
   assert.deepEqual(calls,[['openFolder','f']]);
   assert.equal(await p.locator('[data-id=c] .caret').getAttribute('aria-expanded'),'false');
   await p.locator('[data-id=c] .name').click();
   await p.locator('[data-id=c].activeFolder').waitFor();
   assert.deepEqual(calls[1],['openFolder','c']);
   await p.locator('[data-id=f] .sortNotes').click();
 }else assert.equal(await p.locator('.sortNotes').count(),0);
 await p.locator('section:visible .name').first().click();
 await p.locator('footer input').fill('205');
 await p.getByText('Переместить',{exact:true}).click();
 await p.getByText('Сохранено · № 205').waitFor();
 assert.equal(await p.locator('section:visible .name').last().textContent(),'Заметка 0');
 const a=await p.locator('section:visible .grip').last().boundingBox();
 const b=await p.locator('section:visible .grip').nth(202).boundingBox();
 if(touch){
  const c=await p.context().newCDPSession(p);
  for(const [type,point] of [['touchStart',a],['touchMove',b],['touchEnd',null]]){
    await c.send('Input.dispatchTouchEvent',{type,touchPoints:point?[{x:point.x+10,y:point.y+15}]:[]});await p.waitForTimeout(80);
  }
 }else{
 await p.mouse.move(a.x+10,a.y+15);await p.mouse.down();await p.mouse.move(b.x+10,b.y+15,{steps:5});await p.waitForTimeout(80);await p.mouse.up();
 }
 await p.getByText('Сохранено · № 203').waitFor();
 await p.getByText('↶ Отменить перестановку').click();
 await p.getByText('Да',{exact:true}).click();
 await p.getByText('Порядок восстановлен').waitFor();
 assert.equal(await p.locator('section:visible .name').last().textContent(),'Заметка 0');
 // Returning must show the exact same DOM while the data request is stalled.
 await p.evaluate(()=>window.oldRow=document.querySelector('[data-id=f]'));
 folders[0].title='Работа после синхронизации';
 unblock=null;
 await p.getByRole('button',{name:'Блокноты',exact:true}).click();
 await p.getByText('Работа',{exact:true}).waitFor();
 assert.equal(await p.evaluate(()=>window.oldRow===document.querySelector('[data-id=f]')),true);
 assert.equal(typeof unblock,'function');
 unblock();
 await p.getByText('Работа после синхронизации').waitFor();
 const dialog=await browser.newPage({viewport:{width:360,height:600}});
 dialogs.open=async id=>{
   await dialog.setContent(dialogs.html);
   assert.equal(id,'bcoCreate');
   await dialog.fill('[name=title]','Новая папка');
   const formData=await dialog.evaluate(()=>Object.fromEntries(Array.from(document.forms,f=>[f.name,Object.fromEntries(new FormData(f))])));
   return {id:'ok',formData};
 };
 const click=label=>p.getByRole('button',{name:label,exact:true}).click();
 await click('Новый блокнот');
 await p.getByText('Новая папка').waitFor();
 const search=p.getByPlaceholder('Поиск по блокнотам');
 await search.fill('МЕТАл');
 await p.locator('.matchName').getByText('Металлы').waitFor();
 assert.equal(await p.locator('.matchName small').textContent(),'Архив › Материалы');
 if(process.env.PREVIEW&&touch){
   await p.addStyleTag({content:'body{--joplin-background-color:#202124;background:#202124;--joplin-color:#ededed;--joplin-font-size:16px}'});
   await p.screenshot({path:'tmp/find.png'});
 }
 await p.locator('.matchName').click();
 if(touch){await p.getByText('В блокноте нет заметок').waitFor();await click('Блокноты');}
 else {await p.locator('.matches .activeFolder').waitFor();assert.deepEqual(calls.at(-1),['openFolder','b']);}
 await click('Теги');
 await p.locator('.tagEntry').first().waitFor();
 if(process.env.PREVIEW&&touch)await p.screenshot({path:'tmp/tags.png'});
 await p.getByPlaceholder('Поиск по тегам').fill('про');
 assert.equal(await p.locator('.tagEntry').count(),1);
 await p.getByText('Проект <A>').click();
 if(touch){
   await p.getByText('# Проект <A>').waitFor();
   assert.equal(await p.locator('.browseNote').count(),2);
   await click('К тегам');
 }else{
   await p.getByText('Тег · Проект <A>').waitFor();
   assert.deepEqual(calls.at(-1),['openTag','one']);
 }
 await click('Блокноты');
 assert.equal(await search.inputValue(),'МЕТАл');
 await search.fill('несуществующее');
 await p.getByText('Нет совпадений').waitFor();
 await search.press('Escape');
 assert.equal(await p.locator('[data-id=c] .caret').getAttribute('aria-expanded'),'false');
 if(!touch){
   await p.setViewportSize({width:220,height:600});
   assert(await p.evaluate(()=>document.querySelector('header').scrollWidth<=220&&Array.from(document.querySelectorAll('.tabs button')).every(b=>b.scrollWidth<=b.clientWidth)));
   await p.setViewportSize({width:320,height:680});
 }
 await click('Все заметки');
 await click('Показать ещё');await click('Показать ещё');
 await p.getByText('Заметка 204',{exact:true}).waitFor();
 assert.equal(await p.locator('.browseNote').count(),205);
 await click('Блокноты');
 await click('Синхронизировать Joplin');
 await p.getByText('Запрос отправлен в Joplin').waitFor();
 assert.deepEqual(calls.at(-1),['synchronize',false]);
 await p.evaluate(()=>window.receive({message:{syncing:true,syncError:false}}));
 assert(await p.locator('.syncBar button').isDisabled());
 await p.evaluate(()=>window.receive({message:{syncing:false,syncError:true}}));
 await p.getByRole('alert').filter({hasText:'Ошибка синхронизации'}).waitFor();
 assert(await p.locator('.syncBar button').isEnabled());
 await p.evaluate(()=>window.receive({message:{syncing:false,syncError:false}}));
 await p.locator('.syncBar [role="alert"]').waitFor({state:'hidden'});
 // Context menu and touch long press operate on a real WebView-like browser page.
 const sourceRow=p.locator('section:visible [data-id=c] .name');
 await sourceRow.scrollIntoViewIfNeeded();
 if(touch){
   const box=await sourceRow.boundingBox(),cdp=await p.context().newCDPSession(p);
   await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:box.x+10,y:box.y+12}]});
   await p.waitForTimeout(620);
   await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 }else await sourceRow.click({button:'right'});
 const dialogBox=p.locator('dialog[open]');
 await dialogBox.locator('.moveAction').click();
 await dialogBox.locator('[data-destination=f]').waitFor();
 assert.equal(await dialogBox.locator('[data-destination=c],[data-destination=b],[data-destination=a],[data-destination=g]').count(),0);
 await dialogBox.getByPlaceholder('Поиск по названию или пути').fill('раб');
 await dialogBox.locator('[data-destination=f]').click();
 await dialogBox.getByText('Отмена').click();
 assert.equal(folders.find(f=>f.id==='c').parent_id,'g');
 await search.fill('материалы');
 await p.locator('.matches .matchName').click({button:'right'});
 await dialogBox.locator('.moveAction').click();
 await dialogBox.locator('[data-destination=f]').click();
 if(process.env.PREVIEW)await p.screenshot({path:touch?'tmp/move-phone.png':'tmp/move-desktop.png'});
 await dialogBox.getByText('Переместить',{exact:true}).click();
 await p.getByText('Перемещено · Работа после синхронизации').waitFor();
 assert.equal(folders.find(f=>f.id==='c').parent_id,'f');
 assert.equal(await search.inputValue(),'');
 assert.equal(await p.locator('[data-id=c] .caret').getAttribute('aria-expanded'),'false');
 await p.locator('footer').getByText('Переместить в…').click();
 await dialogBox.locator('[data-destination=""]').click();
 await dialogBox.getByText('Переместить',{exact:true}).click();
 await p.getByText('Перемещено · Верхний уровень').waitFor();
 assert.equal(folders.find(f=>f.id==='c').parent_id,'');
 await dialog.close();
 console.log(touch?'Touch OK':'Mouse OK');await p.close();
 }
 }finally{await browser.close();}
})();
