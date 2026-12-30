'use strict';
const assert=require('node:assert/strict');
const {extractMargin,parseNumber,collect}=require('./moex-margin-collector.cjs');
const sample=(buy,sell,date='26.12.2026')=>'<div>ГО на покупку, руб./контракт*</div><b>'+buy+'</b><div>ГО на продажу, руб./контракт*</div><b>'+sell+'</b><div>Данные по ГО на</div><b>'+date+'</b>';
assert.equal(parseNumber('12 297,05'),12297.05);
assert.deepEqual(extractMargin(sample('2 210,35','2 211,56'),'IMOEXF'),{buy:2210.35,sell:2211.56,asOf:'2026-12-26',concentrationLevel:1});
assert.equal(extractMargin(sample('982,85','983,39'),'CNYRUBF').sell,983.39);
assert.throws(()=>extractMargin('<html>no margin</html>','USDRUBF'),/not found/);
assert.throws(()=>parseNumber('0,00'),/positive/);
(async()=>{
 const values={IMOEXF:sample('2 210,35','2 211,56'),CNYRUBF:sample('982,85','983,39'),USDRUBF:sample('12 297,05','12 301,09')};
 const calls=[];
 const data=await collect(async url=>{calls.push(url);const code=url.toUpperCase().split('/').at(-1);return {ok:true,text:async()=>values[code]}},new Date('2026-12-30T00:00:00Z'));
 assert.equal(calls.length,3);
 assert.equal(data.instruments.USDRUBF.buy,12297.05);
 assert.equal(data.retrievedAt,'2026-12-30T00:00:00.000Z');
 console.log('MOEX margin collector tests passed');
})().catch(e=>{console.error(e);process.exitCode=1});
