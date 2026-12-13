const {chromium}=require(process.env.PLAYWRIGHT_CORE_PATH||'playwright-core'),assert=require('node:assert/strict');
const base=process.env.AUTHOR_SMOKE_URL||'http://127.0.0.1:4253';
(async()=>{const browser=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});try{
 const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[],held=[];let version=3,mode='ok';page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async r=>{
  const url=new URL(r.request().url());
  if(url.pathname.endsWith('/manifest.json'))return mode==='manifest-error'?r.fulfill({status:503}):r.fulfill({json:{dataVersion:version}});
  if(/\/data\/market\/.*\.json$/.test(url.pathname)){
   const pendingMode=mode,pendingVersion=version;
   if(pendingMode==='hold')await new Promise(resolve=>held.push(resolve));
   if(pendingMode==='network-error')return r.abort('failed');
   if(pendingMode==='error')return r.fulfill({status:503});
   const f=url.pathname.split('/').at(-2),step=f==='W'?604800:86400,start=1700000000-40*step;
   const candles=Array.from({length:50},(_,i)=>{const close=300+i*i*.1;return {time:start+i*step,open:close,high:close+.1,low:close-.1,close,volume:1000};});
   try{return await r.fulfill({json:{dataVersion:pendingMode==='wrong-page'?pendingVersion+1:pendingVersion,updatedAt:new Date().toISOString(),pages:1,candles}});}catch{return;}
  }
  return r.continue();
 });
 const waitHeld=async()=>{const end=Date.now()+5000;while(!held.length){if(Date.now()>end)throw new Error('HTF hold was not exercised');await new Promise(r=>setTimeout(r,10));}};
 const view=()=>page.evaluate(()=>window.elderHtfTest.view());
 const update=(ticker='SBER',v=3)=>page.evaluate(([s,v])=>window.elderHtfTest.update(s,v),[ticker,v]);
 const ready=async()=>{await page.waitForFunction(()=>{const v=window.elderHtfTest?.view();return v&&v.markers>0&&v.impulse>0&&v.force>0&&v.history>0;});};
 const empty=async()=>{const v=await view();assert.equal(v.markers,0);assert.equal(v.impulse,0);assert.equal(v.force,0);assert.equal(v.history,0);assert(v.summary.includes('WAIT'),JSON.stringify(v));const ticker=v.diagnostics.split(' · ')[0];assert(v.rows.find(r=>r.startsWith(ticker+' '))?.includes('WAIT'),JSON.stringify(v));};
 await page.goto(base+'/pricesketch/tests/worker-smoke/index.html?elder-htf=1');await ready();const initial=await view();assert(initial.rows.some(r=>r.includes('STRONG BUY')));
 // Проверяем, что исчезает реальный прежний сигнал, а не пустая фикстура.
 mode='hold';await update();await waitHeld();await empty();mode='ok';held.splice(0).forEach(r=>r());await ready();
 for(const failure of ['error','network-error','manifest-error','wrong-page']){mode=failure;await update();await page.waitForFunction(()=>window.elderHtfTest.view().summary==='HTF недоступен — WAIT');await empty();mode='ok';await update();await ready();}
 // Предыдущий ответ A после переключения B не меняет контекст B.
 mode='hold';await update('SBER');await waitHeld();await page.waitForFunction(()=>window.elderHtfTest.view().markers===0);mode='error';await update('IRUS');await page.waitForFunction(()=>window.elderHtfTest.view().summary==='HTF недоступен — WAIT');held.splice(0).forEach(r=>r());await empty();assert((await view()).diagnostics.includes('IRUS'));mode='ok';await update('IRUS');await ready();
 mode='error';await page.evaluate(()=>window.elderHtfTest.frame('W'));await page.waitForFunction(()=>window.elderHtfTest.view().summary==='HTF недоступен — WAIT');await empty();mode='ok';await update('IRUS');await ready();
 // Версия manifest опережает LTF: старые OHLC больше не дают сигналов.
 version=4;await update('IRUS',3);await page.waitForFunction(()=>window.elderHtfTest.view().summary==='HTF недоступен — WAIT');await empty();await update('IRUS',4);await ready();
 // Старый snapshot не понижает уже известную версию4.
 await update('IRUS',3);await page.waitForFunction(()=>window.elderHtfTest.view().summary==='HTF недоступен — WAIT');await empty();await update('IRUS',4);await ready();
 // Недопустимый HTF и возврат к рабочему значению не используют скрытый кеш.
 await page.evaluate(()=>window.elderHtfTest.frame('1h'));await empty();mode='hold';await page.evaluate(()=>window.elderHtfTest.frame('D'));await waitHeld();await empty();mode='ok';held.splice(0).forEach(r=>r());await ready();
 assert.deepEqual(errors,[]);console.log(JSON.stringify({browser:'Chromium',initialNonempty:initial,refreshWithdraws:true,httpFailure:true,networkFailure:true,manifestFailure:true,pageVersionMismatch:true,instrumentSwitch:true,htfSwitch:true,versionSwitch:true,lateResponseIsolation:true,recovery:true,cleared:['signals','history','Impulse','ForceIndex'],errors}));
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
