'use strict';
const assert = require('node:assert/strict');
const { inspect, select, outcome, samples, report } = require('./oi-m5-study.cjs');
const code = 'IMOEXF';
function fixture() {
  const bins = Array.from({ length: 36 }, (_, i) => {
    const t = new Date(Date.UTC(2026, 11, 28, 10, 5 * i)).toISOString().slice(0, 16).replace('T', ' ');
    return { start: t, price: i % 18 < 12 ? [100, 100.1, 99.9, 100] : [100, 101, 99, 100], oi: [1000, 1020, 980, 1010], count: 10, volume: 10 };
  });
  return { code, session: '2026-12-28', prevDate: '2026-12-25', status: 'verified', base: 1000,
    bins, count: 360, volume: 360 };
}
const db = (...days) => ({ version: 1, history: { [code]: days } });
const s = fixture();
assert.equal(inspect(s, code), null);
const r = report(db(s));
assert.equal(r.perContract[code].verified, 1);
assert.equal(r.perContract[code].windows, 2);
assert.equal(r.totals.n, 4);
assert.equal(r.totals.modelHit, 1);
assert.equal(r.totals.modelContraction, 1);
assert.equal(r.totals.controlContraction, 1);
assert.deepEqual(r.dates, ['2026-12-28']);
assert.equal(report(db({ ...s, status: 'open' })).totals.modelHit, null);
assert.equal(report(db({ ...s, status: 'mismatch' }), db(s)).totals.n, 0);
assert.equal(report(db(s), db(s)).totals.n, 4);
assert.throws(() => report(db(s, s)), /identity/);
const historical = Array.from({ length: 60 }, (_, i) => {
  const session = new Date(Date.UTC(2026, 9, i + 1)).toISOString().slice(0, 10);
  const prevDate = new Date(Date.UTC(2026, 9, i)).toISOString().slice(0, 10);
  return { ...s, session, prevDate, bins: s.bins.map(b => ({ ...b, start: session + b.start.slice(10) })) };
});
const cap = report(db({ ...s, status: 'open' }), db(...historical));
assert.equal(cap.perContract[code].observed, 61);
assert.equal(cap.perContract[code].verified, 60);
const invalid = structuredClone(s);
invalid.bins[2].oi[2] = 1050;
assert.equal(inspect(invalid, code), 'bar');
assert.equal(report(db(invalid)).totals.n, 0);
assert.equal(inspect({ ...s, count: 361 }, code), 'totals');
const gapped = structuredClone(s);
gapped.bins.splice(5, 1);
gapped.count -= 10; gapped.volume -= 10;
assert.equal(samples(gapped).gaps, 1);
assert.equal(samples(gapped).windows, 1);
const expired = structuredClone(s);
expired.bins[11].price = [100, 101, 99, 100];
expired.bins[11].oi = [1000, 1000, 1000, 1000];
assert.equal(select(expired.bins.slice(0, 12), -1, 'oi'), null);
const decreasing = structuredClone(s);
decreasing.bins[10].oi = [1010, 1010, 900, 900];
decreasing.bins[11].oi = [900, 900, 900, 900];
assert(select(decreasing.bins.slice(0, 12), -1, 'oi').weight < select(s.bins.slice(0, 12), -1, 'oi').weight);
const flat = structuredClone(s);
for (const b of flat.bins) b.oi = [1000, 1000, 1000, 1000];
assert.equal(report(db(flat)).totals.n, 0);
const past = s.bins.slice(0, 12), chosen = select(past, -1, 'oi');
const altered = structuredClone(s);
for (const b of altered.bins.slice(12, 18)) b.price = [110, 111, 109, 110];
assert.deepEqual(select(altered.bins.slice(0, 12), -1, 'oi'), chosen);
assert.equal(samples(altered).rows[0].model.hit, false);
assert.equal(outcome([{ price: [100, 101, 99, 100], oi: [1000, 1010, 1000, 1010] }], 100, 1000).contraction, false);
assert.equal(outcome([{ price: [100, 101, 99, 100], oi: [1000, 1010, 1000, 1010] },
  { price: [100, 101, 99, 100], oi: [1000, 1010, 900, 1010] }], 100, 1000).contraction, false);
console.log('M5 study: validation, empty samples, dedup, gaps, causal selection, first touch and matched controls OK');
