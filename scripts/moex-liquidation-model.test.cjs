'use strict';
const assert=require('node:assert/strict');
const {buildMap,reconstruct}=require('./moex-liquidation-model.cjs');
const records=[
 {date:'2026-01-05',secId:'IMOEXF',longFiz:100,shortFiz:80,longJur:50,shortJur:70,longTotal:150,shortTotal:150,openInterest:150,oiChangeLongFiz:0,oiChangeShortFiz:0,oiChangeLongJur:0,oiChangeShortJur:0},
 {date:'2026-01-06',secId:'IMOEXF',longFiz:120,shortFiz:80,longJur:50,shortJur:90,longTotal:170,shortTotal:170,openInterest:170,oiChangeLongFiz:20,oiChangeShortFiz:0,oiChangeLongJur:0,oiChangeShortJur:20},
 {date:'2026-01-07',secId:'IMOEXF',longFiz:110,shortFiz:80,longJur:50,shortJur:80,longTotal:160,shortTotal:160,openInterest:160,oiChangeLongFiz:-10,oiChangeShortFiz:0,oiChangeLongJur:0,oiChangeShortJur:-10}
];
const candles=['2026-01-05','2026-01-06','2026-01-07'].map((d,i)=>({time:Date.parse(d+'T00:00:00Z')/1000,open:100+i,high:102+i,low:99+i,close:100+i,volume:1}));
const model=buildMap({records,candles,code:'IMOEXF',referencePrice:102,initialMargin:1000,stepPrice:10,minStep:.5});
assert.equal(model.pointValue,20);
assert.equal(model.marginMove.long,50);
assert.equal(model.marginMove.short,50);
assert.equal(model.diagnostics.baselineExcluded,'2026-01-05');
assert.equal(model.zones.below.reduce((n,z)=>n+z.quantity,0),160);
assert.equal(model.zones.above.reduce((n,z)=>n+z.quantity,0),160);
assert(model.zones.below.every(z=>z.side==='long'));
assert.deepEqual([...new Set(model.zones.below.map(z=>z.cohort))].sort(),['fiz','jur']);
assert(model.zones.below.some(z=>z.baseline));
assert(model.zones.above.every(z=>z.side==='short'));
assert.deepEqual([...new Set(model.zones.above.map(z=>z.cohort))].sort(),['fiz','jur']);
assert(model.zones.above.some(z=>z.baseline));
assert.throws(()=>buildMap({records,candles,code:'IMOEXF',referencePrice:102,initialMargin:{long:0,short:1000},stepPrice:10,minStep:.5}),/parameters/);
assert.throws(()=>buildMap({records,candles:[],code:'IMOEXF',referencePrice:102,initialMargin:1000,stepPrice:10,minStep:.5}),/Daily price candles/);
console.log('MOEX liquidation model tests passed');
