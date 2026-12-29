'use strict';
const assert = require('node:assert/strict');
const { INSTRUMENTS, normalizeInstrument, buildSnapshot } = require('./moex-positioning-snapshot.cjs');

function payload(asset, date='2026-12-29', time='19:31:00') {
  const values = {
    IMOEX: [876846, 693076, 97947, 281717, 1949586],
    CNY: [5162686, 483135, 14498794, 19178345, 39322960],
    Si: [1587766, 77539, 2453903, 3964130, 8083338]
  }[asset] || [878038, 693501, 97903, 282440, 1951882];
  const [long_fiz, short_fiz, long_jur, short_jur, total] = values;
  const base = { asset, tradedate: date, tradetime: time, type: 'F', title: 'Кол-во контрактов, шт.' };
  return [{ charsetinfo: { name: 'utf-8' } }, { openpositions: [{
    ...base, long_fiz, short_fiz, long_jur, short_jur, total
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
  assert.equal(x.longTotal, x.shortTotal);
  assert.equal(x.total, x.longTotal);
  assert.equal(x.grossSides, x.longTotal + x.shortTotal);
  assert.equal(x.tradedAt, '2026-12-29 19:31:00');
}
assert.throws(() => normalizeInstrument(INSTRUMENTS[0], payload('WRONG')), /нужного актива/);
const mixedTimestamp = payload('IMOEX'); mixedTimestamp[1].openpositions[2].tradedate = '2026-12-28';
assert.throws(() => normalizeInstrument(INSTRUMENTS[0], mixedTimestamp), /временн/i);
const imbalance=payload('IMOEX'); imbalance[1].openpositions[0].long_fiz++;
assert.throws(() => normalizeInstrument(INSTRUMENTS[0], imbalance), /баланс/);
const incomplete=payload('IMOEX'); incomplete[1].openpositions.pop();
assert.throws(() => normalizeInstrument(INSTRUMENTS[0], incomplete), /четыре строки/);
(async()=>{
  const result=await buildSnapshot(async url=>{
    const body=JSON.stringify(payload(new URL(url).pathname.split('/').pop()));
    return { ok:true, status:200, url:String(url),
      body:new ReadableStream({ start(controller) {
        controller.enqueue(new TextEncoder().encode(body)); controller.close();
      } })
    };
  },new Date('2026-12-29T16:31:10.000Z'));
  assert.equal(Object.keys(result.instruments).length,3);
  assert.equal(result.sourceUpdate,'2026-12-29 19:31:00 MSK');
  console.log('MOEX V3.2 snapshot normalization tests passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
