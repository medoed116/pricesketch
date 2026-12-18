const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
(async () => {
 const browser = await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
 try {
  const page = await browser.newPage({viewport:{width:390,height:844}});
  const errors=[]; page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/data/market/*/1h/*.json', async route => {
   const url=new URL(route.request().url()); const ticker=url.pathname.split('/').at(-3);
   const base=ticker==='IRUS.P'?2450:ticker==='MMH7'?2300:2400;
   const start=Date.parse('2026-12-17T07:00:00Z')/1000;
   const candles=Array.from({length:60},(_,i)=>({time:start+i*3600,open:base,high:base+1,low:base-1,close:base,volume:100}));
   await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({dataVersion:3,updatedAt:new Date().toISOString(),pages:1,candles})});
  });
  await page.goto('http://127.0.0.1:4173/pricesketch/');
  await page.locator('#positions-open').click();
  await page.locator('[data-position-tab="entry"]').click();
  assert.equal(await page.locator('#position-broker-pct').inputValue(),'0.1');
  assert.equal(await page.locator('#position-exchange-fee').inputValue(),'2');
  assert.equal(await page.locator('#position-lot-size').inputValue(),'1');
  await page.locator('[data-position-tab="open"]').click();
  await page.locator('#position-import-moex').click();
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('pricesketch.open-positions.v1')||'{}').data?.length===12,null,{timeout:20000});
  await page.waitForTimeout(1000);
  const result=await page.evaluate(async()=>{
   const positions=JSON.parse(localStorage.getItem('pricesketch.open-positions.v1')).data;
   const settings=JSON.parse(localStorage.getItem('pricesketch.position-calc.v1')).data;
   const journal=JSON.parse(localStorage.getItem('pricesketch.trade-journal.v1')).data;
   const {exportDrawings}=await import('/pricesketch/src/storage/drawings.ts');
   const {calculateWeightedAveragePosition}=await import('/pricesketch/src/position-engine/index.ts');
   const drawings=await exportDrawings();
   const averages=Object.fromEntries(['IRUS.P','MMM7'].map(t=>[t,calculateWeightedAveragePosition(positions.filter(p=>p.ticker===t),settings.instrumentSpecs[t],2400)?.weightedEntryPrice]));
   return {positions,settings,journal,averages,drawings:Object.fromEntries(['IRUS.P','MMH7','MMM7'].map(t=>[t,drawings[t]?.lines.filter(l=>l.positionLink?.role==='active')??[]]))};
  });
  assert.equal(result.positions.length,12); assert.equal(result.journal.length,0); assert.equal(result.settings.initialDeposit,682510.59);
  for(const spec of Object.values(result.settings.instrumentSpecs)) {
   assert.equal(spec.kind,'futures'); assert.equal(spec.lotSize,1);
   assert.equal(spec.tickSize,0.05); assert.equal(spec.tickValue,0.5);
   assert.deepEqual(spec.fee,{brokerPct:0.1,exchangeRubPerUnit:2});
  }
  assert(Math.abs(result.positions.reduce((sum,position)=>sum+position.remainingEntryFee,0)-2354.172)<1e-9);
  assert.deepEqual(result.positions.map(p=>p.openLots),[3,4,4,2,10,4,15,23,4,4,5,10]);
  assert.deepEqual(Object.values(result.drawings).map(x=>x.length),[7,1,4]);
  assert(Math.abs(result.averages['IRUS.P']-2644.095238095238)<1e-9);
  assert(Math.abs(result.averages.MMM7-2423.215217391304)<1e-9);
  const byId=new Map(result.positions.map(p=>[p.id,p]));
  const targetTime=Date.parse('2026-12-17T07:00:00Z')/1000+39*3600;
  for(const line of Object.values(result.drawings).flat()) {
   const position=byId.get(line.positionLink.positionId);
   assert.equal(line.points[0].time,position.openedAtTime);
   assert.equal(line.points[0].price,position.avgEntryPrice);
   assert.equal(line.points[1].time,targetTime);
   assert.equal(line.points[1].price,position.ticker==='IRUS.P'?2450:position.ticker==='MMH7'?2300:2400);
  }
  assert(result.positions.every(p=>p.autoFollow && p.followOffsetBars===20 && p.remainingEntryFee>0));
  assert(Object.values(result.drawings).flat().every(l=>l.positionLink.projectionOwner==='portfolio' && l.positionLink.followOffsetBars===20));
  await page.locator('#positions-open').click();
  assert.equal(await page.locator('#open-position-list .position-card').count(),12);
  const totals=await page.evaluate(async()=>{
   const {calculatePositionPortfolio}=await import('/pricesketch/src/position-engine/index.ts');
   const positions=JSON.parse(localStorage.getItem('pricesketch.open-positions.v1')).data;
   const settings=JSON.parse(localStorage.getItem('pricesketch.position-calc.v1')).data;
   const journal=JSON.parse(localStorage.getItem('pricesketch.trade-journal.v1')).data;
   const summary=calculatePositionPortfolio({initialDeposit:settings.initialDeposit,closedSlices:journal,
    positions,quotes:settings.latestPrices,specs:settings.instrumentSpecs,includeCommissionInRisk:settings.includeCommissionInRisk});
   return {pnl:summary.openNetPnL,ui:document.querySelector('#position-account [data-metric="Плавающий чистый PnL"] strong')?.textContent,
    quoteCount:Object.keys(settings.latestPrices).length};
  });
  assert.equal(totals.quoteCount,3);
  assert.equal(totals.ui,`${totals.pnl.toLocaleString('ru-RU',{maximumFractionDigits:2})} ₽`);
  await page.locator('#position-import-moex').click();
  await page.waitForTimeout(1000);
  const repeated=await page.evaluate(()=>JSON.parse(localStorage.getItem('pricesketch.open-positions.v1')).data.length);
  assert.equal(repeated,12); assert.deepEqual(errors,[]);
  await page.locator('#positions-open').click();
  const close=page.locator('[data-position-id="moex-portfolio-2026:1"] .position-close-form');
  await close.locator('input').first().fill('1');
  await close.locator('input').nth(1).fill('2450');
  await close.locator('button').click();
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('pricesketch.trade-journal.v1')).data.length===1);
  const closed=await page.evaluate(async()=>{
   const {applyPartialClose,calculatePositionPortfolio}=await import('/pricesketch/src/position-engine/index.ts');
   const positions=JSON.parse(localStorage.getItem('pricesketch.open-positions.v1')).data;
   const journal=JSON.parse(localStorage.getItem('pricesketch.trade-journal.v1')).data;
   const settings=JSON.parse(localStorage.getItem('pricesketch.position-calc.v1')).data;
   const original={...positions[0],openLots:3,realizedPnL:0,realizedFees:0,
    remainingEntryFee:positions[0].initialEntryFee,
    remainingBrokerEntryFee:positions[0].initialBrokerEntryFee,
    remainingExchangeEntryFee:positions[0].initialExchangeEntryFee};
   const expected=applyPartialClose(original,1,2450,settings.instrumentSpecs['IRUS.P'],journal[0].closedAtTime,journal[0].id);
   const account=calculatePositionPortfolio({initialDeposit:settings.initialDeposit,closedSlices:journal,positions,
    quotes:{},specs:settings.instrumentSpecs,includeCommissionInRisk:settings.includeCommissionInRisk}).account;
   return {position:positions[0],slice:journal[0],expected,account};
  });
  assert.equal(closed.position.openLots,2);
  assert.equal(closed.slice.netPnL,closed.expected.closedSlice.netPnL);
  assert.equal(closed.slice.grossPnL,closed.expected.closedSlice.grossPnL);
  assert.equal(closed.slice.exitFee,closed.expected.closedSlice.exitFee);
  assert(Math.abs(closed.account.cashBalance-(682510.59+closed.slice.netPnL))<1e-6);
  await page.reload();
  const persisted=await page.evaluate(async()=>{
   const {exportDrawings}=await import('/pricesketch/src/storage/drawings.ts');
   const drawings=await exportDrawings();
   return {positions:JSON.parse(localStorage.getItem('pricesketch.open-positions.v1')).data,
    journal:JSON.parse(localStorage.getItem('pricesketch.trade-journal.v1')).data,
    active:drawings['IRUS.P'].lines.find(l=>l.id==='financial-position:moex-portfolio-2026:1'),
    slices:drawings['IRUS.P'].lines.filter(l=>l.positionLink?.positionId==='moex-portfolio-2026:1'&&l.positionLink.role==='closed_slice')};
  });
  assert.equal(persisted.positions.length,12); assert.equal(persisted.journal.length,1);
  assert.equal(persisted.positions[0].openLots,2);
  assert.equal(persisted.active.positionLink.lots,2);
  assert.equal(persisted.slices.length,1);
  await page.locator('#positions-open').click();
  await page.locator('#position-import-moex').click();
  await page.waitForTimeout(1000);
  const afterCloseImport=await page.evaluate(()=>({positions:JSON.parse(localStorage.getItem('pricesketch.open-positions.v1')).data,
   journal:JSON.parse(localStorage.getItem('pricesketch.trade-journal.v1')).data}));
  assert.equal(afterCloseImport.positions.length,12);
  assert.equal(afterCloseImport.positions[0].openLots,2);
  assert.equal(afterCloseImport.journal.length,1);
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({positions:result.positions.length,journal:result.journal.length,lines:Object.values(result.drawings).map(x=>x.length),fees:result.positions.reduce((s,p)=>s+p.remainingEntryFee,0),repeat:repeated,partialClose:closed.slice.netPnL,persisted:true,errors}));
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
