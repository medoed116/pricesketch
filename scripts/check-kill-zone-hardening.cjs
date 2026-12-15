const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright-core'),assert=require('node:assert/strict'),fs=require('node:fs');
(async()=>{const browser=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,args:['--no-sandbox']});try{
 const p=await browser.newPage({viewport:{width:390,height:844}}),errors=[];p.on('pageerror',e=>errors.push(String(e)));
 await p.goto('http://127.0.0.1:4264/pricesketch/tests/worker-smoke/index.html?kill-zones=1');await p.waitForFunction(()=>!!window.killZoneTest);
 await p.locator('#open-indicators').click();await p.locator('[data-smc="kill-zones"] >label input').check();
 const ready=()=>p.waitForFunction(()=>window.killZoneTest.workers.active===0&&document.querySelector('[data-smc="kill-zones"] >output').textContent.includes('диапазонов'));
 await ready();const before=await p.evaluate(()=>({created:window.killZoneTest.workers.created,result:window.killZoneTest.responses.killZones}));
 await p.evaluate(()=>window.killZoneTest.updateOpen());await p.waitForTimeout(50);assert.equal(await p.evaluate(()=>window.killZoneTest.workers.created),before.created);assert.deepEqual(await p.evaluate(()=>window.killZoneTest.responses.killZones),before.result);
 await p.evaluate(()=>window.killZoneTest.set('JOINT','3h'));await p.waitForTimeout(50);assert.equal(await p.evaluate(()=>window.killZoneTest.workers.created),before.created);
 await p.locator('[data-smc="kill-zones"] >button').click();await p.locator('#kill-zone-options input[type=color]').first().fill('#aa99bb');await p.locator('#kill-zone-options button.method-open').last().click();assert.equal(await p.evaluate(()=>window.killZoneTest.workers.created),before.created);
 await p.evaluate(()=>window.killZoneTest.append());await ready();assert.equal(await p.evaluate(()=>window.killZoneTest.workers.created),before.created+1);
 await p.evaluate(()=>{window.killZoneTest.set('OLD','1m');window.killZoneTest.set('LATEST','1h');});await ready();assert.equal(await p.evaluate(()=>JSON.parse(window.killZoneTest.responses.killZones.contextId).symbol),'LATEST');
 await p.locator('[data-smc="kill-zones"] >label input').uncheck();await p.waitForTimeout(30);assert.equal(await p.evaluate(()=>window.killZoneTest.workers.active),0);await p.locator('[data-smc="kill-zones"] >label input').check();await ready();
 await p.locator('#indicators >header .debug-close').click();assert.deepEqual(errors,[]);
 const report=await p.evaluate(()=>({outcome:'success',environment:'Chromium module Worker /pricesketch/',openTailNoRestart:true,identicalInputNoRestart:true,styleNoRestart:true,closedAppend:true,contextRecovery:true,...window.killZoneTest.counts()}));fs.writeFileSync('work/kill-zone-hardening-browser.jsonl',JSON.stringify(report)+'\n');console.log(JSON.stringify(report));
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
