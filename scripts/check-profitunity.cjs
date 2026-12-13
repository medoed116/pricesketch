const {chromium}=require(process.env.PLAYWRIGHT_CORE_PATH||'playwright-core'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[];let workers=0;page.on('worker',()=>workers++);page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:4243/pricesketch/tests/worker-smoke/index.html?profitunity=1');await page.waitForFunction(()=>!!window.profitunityTest);assert.equal(workers,0);
  const verification=await page.evaluate(()=>window.profitunityTest.verify()),results=[];
  for(const [family,count] of [['divergent',1],['wise',4],['fractals',1],['ao',6],['ac',2],['zones',5],['dimensions',null],['balance',1]]){
   await page.evaluate(f=>window.profitunityTest.use(f),family);
   if(family==='zones'||family==='balance'){await page.locator(`[data-profitunity=${family}] >button`).click();const settings=page.locator('#profitunity-settings-'+family);await settings.locator('[name=requireFractalContext]').uncheck();if(family==='balance'){await settings.locator('[name=balanceLookback]').fill('2');await settings.locator('[name=teethPeriod]').fill('1');await settings.locator('[name=teethShift]').fill('0');}await settings.locator('.method-open').click();}
   await page.locator(`[data-profitunity=${family}] >label input`).check();
   await page.waitForFunction(f=>{const text=document.querySelector(`[data-profitunity=${f}] >output`).textContent;return text.includes('событий')||text.includes('Balance Line');},family);
   const status=await page.locator(`[data-profitunity=${family}] >output`).textContent();if(count!==null)assert(status.startsWith(count+' событий'),family+' '+status);else assert(status.includes('Balance Line requires-lookback'));results.push({family,status});await page.locator(`[data-profitunity=${family}] >label input`).uncheck();
  }
  await page.evaluate(()=>window.profitunityTest.use('divergent'));await page.locator('[data-profitunity=divergent] >button').click();const profileDialog=page.locator('#profitunity-settings-divergent');assert.deepEqual(await profileDialog.locator('[name=profile] option').evaluateAll(es=>es.map(e=>e.value)),['tc2004','profitunity2021']);await profileDialog.locator('[name=profile]').selectOption('tc2004');assert.equal(await profileDialog.locator('[name=minLipsDistanceTicks]').count(),0);await profileDialog.locator('.method-open').click();await page.locator('[data-profitunity=divergent] >label input').check();await page.waitForFunction(()=>document.querySelector('[data-profitunity=divergent] >output').textContent.includes('tc2004'));await page.locator('[data-profitunity=divergent] >label input').uncheck();
  await page.locator('[data-profitunity=wise] >label input').check();await page.evaluate(()=>window.profitunityTest.rapid());await page.waitForFunction(()=>document.querySelector('[data-profitunity=wise] >output').textContent.startsWith('0 событий'));await page.locator('[data-profitunity=wise] >label input').uncheck();
  await page.evaluate(()=>window.profitunityTest.large());const before=workers;await page.locator('[data-profitunity=wise] >label input').check();await page.waitForFunction(()=>{const t=document.querySelector('[data-profitunity=wise] >output').textContent;return t.includes('событий')&&t.includes('Анализ 500 из');});assert.equal(workers,before+1);await page.locator('[data-profitunity=wise] >label input').uncheck();
  const ui=await browser.newPage();await ui.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4242'?r.continue():r.abort());await ui.goto('http://127.0.0.1:4242/pricesketch/');await ui.waitForSelector('[data-profitunity=wise]',{state:'attached'});
  let mobileChecks=0;
  for(const width of [320,360,375,390,414,430])for(const landscape of [false,true]){
   const viewport=landscape?{width:Math.round(width*1.9),height:width}:{width,height:Math.round(width*1.9)};await ui.setViewportSize(viewport);await ui.locator('#indicators-toggle').click();await ui.locator('#strategies-open').click();
   for(const family of ['divergent','wise','fractals','ao','ac','zones','dimensions','balance']){
    await ui.locator(`[data-profitunity=${family}] >button`).click();const dialog=ui.locator('#profitunity-settings-'+family);
    if(width===320&&!landscape&&family==='wise')await ui.screenshot({path:'/tmp/profitunity-mobile.png'});
    const bounds=await dialog.evaluate(e=>{const b=e.getBoundingClientRect(),h=e.querySelector('.debug-heading').getBoundingClientRect(),f=e.querySelector('.settings-fields').getBoundingClientRect(),c=e.querySelector('.debug-close').getBoundingClientRect();return{overflow:e.scrollWidth>e.clientWidth+1,height:b.height,footer:h.top>=f.bottom-1,touch:c.width>=44&&c.height>=44&&[...e.querySelectorAll('.profitunity-fields >label')].every(l=>l.getBoundingClientRect().height>=44)};});assert(!bounds.overflow);assert(bounds.height<viewport.height);assert(bounds.footer);assert(bounds.touch);await dialog.locator('.debug-close').click();mobileChecks++;
   }
   await ui.locator('#strategies >.debug-heading .debug-close').click();if(await ui.locator('#indicators').isVisible())await ui.locator('#indicators >.debug-heading .debug-close').click();
  }
  await ui.locator('#indicators-toggle').click();await ui.locator('#strategies-open').click();await ui.locator('[data-profitunity=wise] >button').click();
  const dialog=ui.locator('#profitunity-settings-wise'),key='pricesketch.profitunity.v1.wise';
  const beforeInvalid=await ui.evaluate(k=>localStorage.getItem(k),key);await dialog.locator('[name=jawPeriod]').fill('0');await dialog.locator('.method-open').click();assert(await dialog.isVisible());assert((await dialog.locator('output').textContent()).length>0);assert.equal(await ui.evaluate(k=>localStorage.getItem(k),key),beforeInvalid);
  await dialog.locator('[name=jawPeriod]').fill('13');await dialog.locator('[name=markerSize]').fill('6');await dialog.locator('[name=bullish]').fill('#123456');await dialog.locator('[name=firstBreakTicks]').fill('1');await dialog.locator('.method-open').click();assert(!(await dialog.isVisible()));
  const saved=await ui.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);assert.equal(saved.markerSize,6);assert.equal(saved.bullish,'#123456');assert.equal(saved.options.firstBreakTicks,1);
  await ui.reload();await ui.waitForSelector('[data-profitunity=wise]',{state:'attached'});assert.deepEqual(await ui.evaluate(k=>JSON.parse(localStorage.getItem(k)),key),saved);
  assert.deepEqual(errors,[]);console.log(JSON.stringify({verification,results,mobileChecks,lazyWorkers:true,staleSwitch:true,boundedCalculationWindow:true,atomicSettingsRefusal:true,profileIsolation:true,persistence:true,errors}));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
