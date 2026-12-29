'use strict';
const assert=require('node:assert/strict');
const {ASSETS,parseAsset}=require('./moex-positioning-range-import.cjs');
function fixture(asset){
 return {open_positions:{columns:['tradedate','asset','is_fiz','persons_long','persons_short','open_position_long','open_position_short','oichange_long','oichange_short'],data:[
 ['2026-12-28',asset,0,10,8,70,30,-1,2],
 ['2026-12-28',asset,1,100,90,30,70,3,-4]
 ]}};
}
for(const meta of ASSETS){
 const records=parseAsset(meta,fixture(meta.assetCode));
 assert.equal(records.length,1);
 assert.equal(records[0].longTotal,100);
 assert.equal(records[0].shortTotal,100);
 assert.equal(records[0].grossSides,200);
 assert.equal(records[0].openInterest,100);
 assert.equal(records[0].cohortsComplete,true);
}
const missing=fixture('CNY');missing.open_positions.data.pop();
const partial=parseAsset(ASSETS.find(x=>x.assetCode==='CNY'),missing)[0];
assert.equal(partial.cohortsComplete,false);
assert.equal(partial.openInterest,null);
assert.deepEqual(partial.missingCohorts,['fiz']);
const unbalanced=fixture('Si');unbalanced.open_positions.data[1][6]=69;
assert.throws(()=>parseAsset(ASSETS.find(x=>x.assetCode==='Si'),unbalanced),/mismatch/);
const duplicate=fixture('IMOEX');duplicate.open_positions.data.push(duplicate.open_positions.data[0]);
assert.throws(()=>parseAsset(ASSETS[0],duplicate),/duplicate/);
console.log('MOEX range importer tests passed');
