'use strict';
const assert = require('node:assert/strict');
const { INSTRUMENTS, normalizeInstrument, buildSnapshot } = require('./moex-positioning-snapshot.cjs');

function payload(asset, date='2026-12-29', time='19:31:00') {
  const base = { asset, tradedate: date, tradetime: time, type: 'F', title: 'Кол-во контрактов, шт.' };
  return [{ charsetinfo: { name: 'utf-8' } }, { openpositions: [{
    ...base, long_fiz: 878038, short_fiz: 693501,
    long_jur: 97903, short_jur: 282440, total: 1951882
  }, {
    asset, tradedate: date, tradetime: time, type: 'F', title: 'Изменение, шт.',
    long_fiz: 0, short_fiz: 0, long_jur: 0, short_jur: 0, total: 0
  }, {
    asset, tradedate: date, tradetime: time, type: 'F', title: 'Изменение, %',
    long_fiz: 0, short_fiz: 0, long_jur: 0, short_jur: 0, total: 0
  }, {
    asset, tradedate: date, tradetime: time, type: 'F', title: 'Количество участников',
    long_fiz: 0, short_fiz: 0, long_jur: 0, short_jur: 0, total: 0
  }] }];
}
for (const meta of INSTRUMENTS) {
  const x = normalizeInstrument(meta, payload(meta.assetCode));
  assert.equal(x.longTotal, 975941);
  assert.equal(x.shortTotal, 975941);
  assert.equal(x.total, 1951882);
  assert.equal(x.tradedAt, '2026-12-29 19:31:00');
}
assert.throws(() => normalizeInstrument(INSTRUMENTS[0], payload('WRONG')), /нужного актива/);
assert.throws(() => normalizeInstrument(INSTRUMENTS[0], payload('IMOEX','2026-12-28')), /timestamp|временн/i);
const imbalance=payload('IMOEX'); imbalance[1].openpositions[0].long_fiz++;
assert.throws(() => normalizeInstrument(INSTRUMENTS[0], imbalance), /баланс/);
const incomplete=payload('IMOEX'); incomplete[1].openpositions.pop();
assert.throws(() => normalizeInstrument(INSTRUMENTS[0], incomplete), /четыре строки/);
(async()=>{
  const result=await buildSnapshot(async url=>({
    ok:true, status:200, text:async()=>JSON.stringify(payload(new URL(url).pathname.split('/').pop()))
  }),new Date('2026-12-29T16:31:10.000Z'));
  assert.equal(Object.keys(result.instruments).length,3);
  assert.equal(result.sourceUpdate,'2026-12-29 19:31:00 MSK');
  await assert.rejects(()=>buildSnapshot(async url=>({
    ok:true,status:200,text:async()=>JSON.stringify(payload(new URL(url).pathname.split('/').pop(),'2026-12-29','19:31:00'))
  }).then?null:null),/./);
  console.log('MOEX V3.2 snapshot normalization tests passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
