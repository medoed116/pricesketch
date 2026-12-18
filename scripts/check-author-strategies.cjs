const {chromium}=require(process.env.PLAYWRIGHT_CORE_PATH||'playwright-core');
const assert=require('node:assert/strict');
const base=process.env.AUTHOR_BASE_URL||'http://127.0.0.1:4252';
(async()=>{const browser=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
try{
 const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[],requests=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{localStorage.setItem('replicatw.market.preferences',JSON.stringify({ticker:'SBER',timeframe:'1h'}));localStorage.setItem('author-drawing-sentinel','preserved');});
 await page.route('**/*',async r=>{const url=new URL(r.request().url());if(url.origin!==base)return r.abort();
  if(url.pathname.endsWith('/manifest.json'))return r.fulfill({json:{dataVersion:4}});
  if(/\/data\/market\/.*\.json$/.test(url.pathname)){
   requests.push(url.pathname);const f=url.pathname.split('/').at(-2),seconds={'1m':60,'5m':300,'15m':900,'30m':1800,'1h':3600,'3h':10800,'4h':14400,D:86400,W:604800,M:2592000}[f]||3600;
   const end=1760000000,start=end-260*seconds,candles=Array.from({length:261},(_,i)=>{const close=100+i*.03+Math.sin(i*.4)*2;return {time:start+i*seconds,open:close-.02,high:close+.1,low:close-.1,close,volume:1000};});
   return r.fulfill({json:{dataVersion:4,updatedAt:new Date().toISOString(),pages:1,closed:true,minuteGridVersion:2,candles}});
  }return r.continue();
 });
 await page.goto(base+'/pricesketch/');await page.waitForSelector('#gerchik-author-options input',{state:'attached'});
 const openStrategies=async()=>{await page.locator('#indicators-toggle').click();await page.locator('#strategies-open').click();};
 let mobileChecks=0;
 for(const w of [320,360,390,430])for(const landscape of [false,true]){
  await page.setViewportSize(landscape?{width:Math.round(w*1.9),height:w}:{width:w,height:Math.round(w*1.9)});
  await openStrategies();
  for(const id of ['settings-hunter','settings-gerchik']){
   await page.locator(`[data-settings-open=${id}]`).first().click();const dialog=page.locator('#'+id);
   const bounds=await dialog.evaluate(e=>{const h=e.querySelector('.debug-heading').getBoundingClientRect(),f=e.querySelector('.settings-fields').getBoundingClientRect(),c=e.querySelector('.debug-close').getBoundingClientRect();return {overflow:e.scrollWidth>e.clientWidth+1,footer:h.top>=f.bottom-1,touch:c.width>=44&&c.height>=44};});
   assert.deepEqual(bounds,{overflow:false,footer:true,touch:true});await dialog.locator('.debug-close').click();mobileChecks++;
  }
  await page.locator('#elder-open').click();await page.waitForFunction(()=>document.querySelector('.elder-summary').textContent.includes('→'));
  const elder=page.locator('.elder-sheet');const bounds=await elder.evaluate(e=>{const h=e.querySelector('.debug-heading').getBoundingClientRect(),s=e.querySelector('.elder-scanner').getBoundingClientRect();return{overflow:e.scrollWidth>e.clientWidth+1,footer:h.top>=s.bottom-1,closeHeight:e.querySelector('[data-action=close]').getBoundingClientRect().height};});
  assert(!bounds.overflow);assert(bounds.footer);assert(bounds.closeHeight>=44);await elder.locator('[data-action=close]').click();mobileChecks++;
 }
 assert(requests.some(p=>p.includes('/D/')),'Independent HTF was not requested');
 await openStrategies();await page.locator('#gerchik-levels').check();await page.locator('#bounce-toggle').check();await page.locator('#breakout-toggle').check();await page.locator('#false-breakout-toggle').check();
 await page.locator('[data-settings-open=settings-gerchik]').first().click();await page.locator('#gerchik-author-options [name=minRR]').fill('2.5');await page.locator('#gerchik-author-options [name=minRR]').dispatchEvent('change');await page.locator('#settings-gerchik .debug-close').click();
 await page.locator('#hunter-enabled').check();await page.locator('[data-settings-open=settings-hunter]').click();assert.equal(await page.locator('#hunter-card input[type=checkbox][name=Shark]').isChecked(),false);await page.locator('#hunter-card input[name=Shark]').check();await page.locator('#settings-hunter .debug-close').click();
 await page.locator('#elder-open').click();const elder=page.locator('.elder-sheet');await elder.locator('[data-option=showForce]').check();await elder.locator('[data-option=showImpulse]').check();await elder.locator('[data-option=forcePeriod]').selectOption('13');await elder.locator('[data-option=buyColor]').fill('#123456');await elder.locator('[data-option=buyColor]').dispatchEvent('change');await elder.locator('[data-action=close]').click();
 await page.locator('#indicators-toggle').click();await page.locator('[data-settings-open=settings-wolfe]').click();await page.locator('#settings-wolfe [name=waveColor]').fill('#456789');await page.locator('#settings-wolfe [name=waveColor]').dispatchEvent('change');await page.locator('#settings-wolfe .debug-close').click();await page.locator('#wolfe-settings [name=enabled]').check();
 await page.locator('#indicators > .debug-heading .debug-close').click();
 const saved=await page.evaluate(()=>({elder:JSON.parse(localStorage.getItem('pricesketch.elder.author-options')),gerchik:JSON.parse(localStorage.getItem('pricesketch.gerchik.author-options')),harmonic:JSON.parse(localStorage.getItem('replicatw.harmonic.preferences')),wolfe:JSON.parse(localStorage.getItem('pricesketch.wolfe.settings')),drawing:localStorage.getItem('author-drawing-sentinel')}));
 assert.equal(saved.elder.forcePeriod,'13');assert.equal(saved.elder.buyColor,'#123456');assert.equal(saved.gerchik.minRR,2.5);assert.equal(saved.harmonic.Shark,true);assert.equal(saved.wolfe.waveColor,'#456789');assert.equal(saved.drawing,'preserved');
 await page.reload();await page.waitForSelector('#gerchik-author-options input',{state:'attached'});
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('pricesketch.elder.author-options')).forcePeriod),'13');assert.equal(await page.locator('#false-breakout-toggle').isChecked(),true);assert.equal(await page.evaluate(()=>localStorage.getItem('author-drawing-sentinel')),'preserved');
 const isolated=await browser.newPage({viewport:{width:390,height:844}});isolated.on('pageerror',e=>errors.push(e.message));await isolated.goto((process.env.AUTHOR_SMOKE_URL||'http://127.0.0.1:4253')+'/pricesketch/tests/worker-smoke/index.html?authors=1');await isolated.waitForFunction(()=>document.querySelector('#result').textContent!=='running');const rendering=JSON.parse(await isolated.locator('#result').textContent());assert.equal(rendering.ok,true);assert(rendering.canvasCount>0);
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({engine:'Chromium',rendering,mobileChecks,widths:[320,360,390,430],portraitAndLandscape:true,realIndependentHtfRequest:true,coexistence:true,settingsPersistence:true,storageSentinelPreserved:true,actualPhone:false,errors}));
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
