const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright-core'),assert=require('node:assert/strict'),fs=require('fs');
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});try{
 const p=await browser.newPage({viewport:{width:390,height:844}}),errors=[];p.on('pageerror',e=>errors.push(String(e)));let workers=0;p.on('worker',()=>workers++);
 const url='http://127.0.0.1:4261/pricesketch/tests/worker-smoke/index.html?chart-capacity=1';await p.goto(url);await p.waitForFunction(()=>!!window.capacityTest);assert.equal(workers,0);assert.equal(await p.locator('input[aria-label="Глубина расчёта"]').inputValue(),'500');
 await p.locator('.calculation-depth summary').click();await p.locator('input[aria-label="Глубина расчёта"]').fill('3264');await p.locator('.calculation-depth button').click();

 const ready=async(symbol='CAPACITY',frame='1m',n=3264)=>{await p.waitForFunction(({symbol,frame,n})=>{const s=window.capacityTest;return s.names.every(a=>s.responses[a]?.context.symbol===symbol&&s.responses[a]?.context.timeframe===frame&&s.responses[a]?.processedBars===n&&document.querySelector(`[data-smc="${a}"] .smc-status`).textContent.includes('объектов'));},{symbol,frame,n},{timeout:60000});};
 const record=async(phase)=>{const row=await p.evaluate(()=>({...window.capacityTest.counts(),drawCounts:window.capacityTest.drawCounts,depth:window.capacityTest.depth()}));fs.appendFileSync(process.env.CAPACITY_JSONL||'work/chart-capacity-browser.jsonl',JSON.stringify({environment:'cloud Chromium real canvas; not iPhone',phase,...row})+'\n');return row;};
 for(const [a,n] of [['bpr',891],['liquidity',3262],['dealing-range',13044],['order-block',466]]){
  await p.evaluate(a=>{window.capacityTest.use(a);window.capacityTest.clearDraw();},a);await p.locator(`[data-smc="${a}"] >label input`).check();
  await p.waitForFunction(({a,n})=>window.capacityTest.responses[a]?.context.symbol==='SOLO-'+a&&window.capacityTest.responses[a]?.shapes.length===n&&document.querySelector(`[data-smc="${a}"] .smc-status`).textContent.includes('объектов'),{a,n},{timeout:60000});
  await p.locator('#chart').scrollIntoViewIfNeeded();await p.waitForFunction(a=>{const s=window.capacityTest;return s.drawCounts[s.colors[s.names.indexOf(a)]]>0;},a);await record('individual-'+a);await p.locator(`[data-smc="${a}"] >label input`).uncheck();
 }
 await p.evaluate(()=>{window.capacityTest.joint();window.capacityTest.clearDraw();});
 for(const a of ['bpr','liquidity','dealing-range','order-block'])await p.locator(`[data-smc="${a}"] >label input`).check();
 await ready();await p.locator('#chart').scrollIntoViewIfNeeded();await p.waitForFunction(()=>window.capacityTest.colors.every(c=>window.capacityTest.drawCounts[c]>0));
 const before=await record('four-simultaneous-3264');assert.equal(before.chartBars,3265);assert(Object.values(before.contexts).every(c=>c.shapes>0));
 // Открытый хвост не включается в расчёт; обновление пересоздаёт актуальный Worker.
 const shapesBefore=await p.evaluate(()=>Object.fromEntries(window.capacityTest.names.map(a=>[a,window.capacityTest.responses[a].shapes])));
 await p.evaluate(()=>window.capacityTest.updateOpen());await p.waitForFunction(v=>window.capacityTest.names.every(a=>window.capacityTest.responses[a].context.version!==v[a].version),before.contexts);await ready();assert.deepEqual(await p.evaluate(()=>Object.fromEntries(window.capacityTest.names.map(a=>[a,window.capacityTest.responses[a].shapes]))),shapesBefore);await record('open-update');
 const versions=await p.evaluate(()=>window.capacityTest.counts().contexts);await p.evaluate(()=>window.capacityTest.append());await p.waitForFunction(v=>window.capacityTest.names.every(a=>window.capacityTest.responses[a].context.version!==v[a].version),versions);await ready();const appended=await record('closed-append');assert.equal(appended.chartBars,3266);
 await p.evaluate(()=>{window.capacityTest.set('OLD','5m');window.capacityTest.set('LATEST','15m');});await ready('LATEST','15m');await record('rapid-symbol-timeframe-switch');
 await p.reload();await p.waitForFunction(()=>!!window.capacityTest);assert.equal(await p.locator('input[aria-label="Глубина расчёта"]').inputValue(),'3264');await ready();await record('reload-persisted-depth');
 await p.locator('.calculation-depth summary').click();await p.locator('input[aria-label="Глубина расчёта"]').fill('6000');await p.locator('.calculation-depth button').click();await p.waitForFunction(()=>window.capacityTest.names.every(a=>document.querySelector(`[data-smc="${a}"] .smc-status`).textContent.includes('лимит 3264')));await ready();await record('requested6000-capped3264');
 const beforeDisable=workers;for(const a of ['bpr','liquidity','dealing-range','order-block'])await p.locator(`[data-smc="${a}"] >label input`).uncheck();
 await p.waitForTimeout(100);assert.equal(workers,beforeDisable);
 assert.deepEqual(errors,[]);console.log(JSON.stringify({status:'ok',realCanvas:true,simultaneous:true,default500:true,persisted3264:true,openUpdate:true,closedAppend:true,rapidContextSwitch:true,capped3264:true,workers,errors}));
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
