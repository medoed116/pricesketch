'use strict';
const assert=require('node:assert/strict');
const {INSTRUMENTS,normalizeDaily,mergeHistory,collectHistory}=require('./moex-positioning-history.cjs');
function payload(asset,date='2026-12-28'){
 const values={IMOEX:[905727,684451,78964,300240,1969382],CNY:[4613859,809765,15316785,19120879,39861288],Si:[1352005,104604,2685901,3933302,8075812]}[asset];
 const [long_fiz,short_fiz,long_jur,short_jur,total]=values;
 return [{charsetinfo:{name:'utf-8'}},{openpositions:[
  {asset,type:'F',title:'Кол-во контрактов, шт.',tradedate:date,long_fiz,short_fiz,long_jur,short_jur,total},
  ...['Изменение, шт.','Изменение, %','Количество участников'].map(title=>({asset,type:'F',title,tradedate:date,long_fiz:0,short_fiz:0,long_jur:0,short_jur:0,total:0}))
 ]}];
}
for(const m of INSTRUMENTS){const r=normalizeDaily(m,'2026-12-28',payload(m.assetCode));assert.equal(r.longTotal,r.shortTotal);assert.equal(r.openInterest,r.longTotal);assert.equal(r.grossSides,r.longTotal+r.shortTotal);}
assert.equal(normalizeDaily(INSTRUMENTS[0],'2026-12-29',[{openpositions:[]}]),null);
assert.throws(()=>normalizeDaily(INSTRUMENTS[0],'2026-12-28',payload('CNY')),/актив/);
const bad=payload('IMOEX');bad[1].openpositions[0].long_fiz++;
assert.throws(()=>normalizeDaily(INSTRUMENTS[0],'2026-12-28',bad),/баланс/);
const wrongDate=payload('IMOEX','2026-12-27');
assert.throws(()=>normalizeDaily(INSTRUMENTS[0],'2026-12-28',wrongDate),/дата ответа/);
const one=normalizeDaily(INSTRUMENTS[0],'2026-12-28',payload('IMOEX'));
const merged=mergeHistory({version:1,method:'moex-open-position-daily-history-v1',records:[one]},[one]);
assert.equal(merged.records.length,1,'duplicate date/instrument must be replaced, not duplicated');
(async()=>{
 const result=await collectHistory({dates:['2026-12-28'],fetchImpl:async url=>{
  const asset=new URL(url).pathname.split('/').pop();
  const body=JSON.stringify(payload(asset));
  return {ok:true,status:200,url:String(url),body:new ReadableStream({start(c){c.enqueue(new TextEncoder().encode(body));c.close();}})};
 },now:new Date('2026-12-29T00:00:00Z')});
 assert.equal(result.records.length,3);assert.equal(result.granularity,'daily');
 console.log('MOEX daily history tests passed (range-probe workflow validation)');
})().catch(e=>{console.error(e);process.exitCode=1;});
