'use strict';
const assert = require('node:assert/strict');
const { CODES, buildLiveMap, MAX_SNAPSHOT_AGE_MS } = require('./oi-m5-v3-live.cjs');
const now = Date.parse('2026-12-29T08:02:00Z');
function bar(i, session = '2026-12-29') {
  const t = Date.parse(session + 'T10:00:00Z') + i * 300000;
  return { start: new Date(t).toISOString().slice(0, 16).replace('T', ' '),
    price: [100, 100.05, 99.95, 100], oi: [10000+i*10,10010+i*10,10000+i*10,10010+i*10],
    volume: 10, count: 1 };
}
function archive() {
  return { version: 1, checkedAt: new Date(now).toISOString(), errors: [],
    history: Object.fromEntries(CODES.map(code => [code, [{
      code, session: '2026-12-29', prevDate: '2026-12-28', status: 'open', base: 10000,
      bins: Array.from({length:13},(_,i)=>bar(i)), count:13, volume:130,
      last:'2026-12-29 11:01:00'
    }]])) };
}
const good = archive(), result = buildLiveMap(good, now);
assert.equal(result.status, 'provisional');
for (const code of CODES) {
  const x = result.instruments[code];
  assert.equal(x.bars, 12);
  assert.equal(x.lastClosedBar, '2026-12-29 10:55');
  assert.equal(x.quality, 'provisional-unreconciled');
  assert(Array.isArray(x.zones.below) && Array.isArray(x.zones.above));
}
// A newer incomplete bar cannot change the snapshot's reference or zones.
const changed = structuredClone(good);
for (const s of Object.values(changed.history).flat()) {
  s.bins[12].price = [100, 200, 50, 150];
  s.bins[12].oi = [10000, 20000, 5000, 15000];
}
assert.deepEqual(buildLiveMap(changed, now).instruments, result.instruments);
// Stale snapshot, stale trades, future timestamps and source errors fail closed.
assert.equal(buildLiveMap(good, now + MAX_SNAPSHOT_AGE_MS + 1).reason, 'stale-snapshot');
const staleTrade = structuredClone(good);
for (const s of Object.values(staleTrade.history).flat()) s.last = '2026-12-29 10:00:00';
assert.equal(buildLiveMap(staleTrade, now).reason, 'stale-trades-IMOEXF');
const future = structuredClone(good); future.checkedAt = new Date(now + 120000).toISOString();
assert.equal(buildLiveMap(future, now).reason, 'future-snapshot');
const errors = structuredClone(good); errors.errors = ['ISS failed'];
assert.equal(buildLiveMap(errors, now).reason, 'source-errors');
// A missing instrument, invalid OHLC, bad totals or gap cannot be silently filled.
const missing = structuredClone(good); delete missing.history.CNYRUBF;
assert.equal(buildLiveMap(missing, now).reason, 'missing-or-unverified-CNYRUBF');
const malformed = structuredClone(good); malformed.history.IMOEXF[0].bins[0].oi[2] = -1;
assert.equal(buildLiveMap(malformed, now).reason, 'invalid-archive-IMOEXF-bar');
const totals = structuredClone(good); totals.history.USDRUBF[0].volume++;
assert.equal(buildLiveMap(totals, now).reason, 'invalid-archive-USDRUBF-totals');
const gap = structuredClone(good); gap.history.IMOEXF[0].bins.splice(5,1);
gap.history.IMOEXF[0].count--; gap.history.IMOEXF[0].volume-=10;
assert.equal(buildLiveMap(gap, now).reason, 'insufficient-contiguous-closed-bars-IMOEXF');
const unverified = structuredClone(good); unverified.history.IMOEXF[0].status='verified';
assert.equal(buildLiveMap(unverified, now).reason, 'missing-or-unverified-IMOEXF');
console.log('V3.1 live: closed bars, lookahead, stale data, errors, gaps and validation passed');
