'use strict';
const assert = require('node:assert/strict');
const { RULES, CODES, scenarioOffset, candidates, predict, evaluate, samples, summarize, blockInterval, report } = require('./oi-m5-v3.cjs');
const near = (a, b, tolerance = 1e-10) => assert(Math.abs(a - b) <= tolerance, a + ' != ' + b);
const dayAt = i => new Date(Date.UTC(2026, 11, 29 + i)).toISOString().slice(0, 10);
const makeBar = (session, i, price = [100, 100.05, 99.95, 100], oi = [10000, 10000, 10000, 10000], volume = 10) => ({
  start: new Date(Date.parse(session + 'T10:00:00Z') + i * 300000).toISOString().slice(0, 16).replace('T', ' '),
  price, oi, volume, count: 1
});
function fixture(session = dayAt(0), code = CODES[0], prevDate = dayAt(-1)) {
  const bins = Array.from({ length: 36 }, (_, i) => {
    const j = i % 18;
    return makeBar(session, i,
      j < 12 ? [100, 100.05, 99.95, 100] : [100, 100.5, 99.5, 100],
      j < 12 ? [10000 + j * 10, 10010 + j * 10, 10000 + j * 10, 10010 + j * 10] : [10000, 10000, 9800, 9800]);
  });
  return { code, session, prevDate, status: 'verified', base: 10000, bins, count: 36, volume: 360 };
}
const data = days => ({ version: 1, history: Object.fromEntries(CODES.map(code => [code, days(code)])) });
const s = fixture(), past = s.bins.slice(0, 12);
near(scenarioOffset(past), .002);
near(scenarioOffset(past.map(b => ({ ...b, price: [100, 100.25, 99.75, 100] }))), .01);
near(scenarioOffset(past.map(b => ({ ...b, price: [100, 104, 96, 100] }))), .02);

// Проверка межбарного изменения OI: последняя сделка предыдущего и первая
// текущего различаются, хотя внутри последнего бара OI не меняется.
const boundary = past.map(b => ({ ...b, oi: [10000, 10000, 10000, 10000] }));
boundary[11].oi = [10200, 10200, 10200, 10200];
near(predict(boundary, -1).model.oi, 200 / 10200);
near(predict(boundary, -1).model.level, 99.8);
assert.equal(predict(boundary, -1).availableAt, Date.parse(dayAt(0) + 'T08:00:00Z'));
const shrink = boundary.map(b => ({ ...b, oi: [11000, 11000, 11000, 11000] }));
shrink[0].oi = [10000, 11000, 10000, 11000];
shrink[11].oi = [10000, 10000, 10000, 10000];
near(predict(shrink, 1).model.oi, 1000 / 10000 * 2 ** (-11 / 6) * (10000 / 11000));
const expired = shrink.map(b => ({ ...b }));
expired[10].price = [100, 101, 99, 100];
assert.equal(predict(expired, 1), null);
assert.equal(predict(expired, -1), null);
assert.equal(predict(past.map(b => ({ ...b, oi: [10000, 10000, 10000, 10000] })), -1), null);
assert.throws(() => scenarioOffset(past.slice(1)), /прогрев/);

// Первое пересечение без диапазона на уровне — гэп, а не позднее касание.
const gap = makeBar(dayAt(0), 12, [99, 99.1, 98.9, 99], [10000, 10000, 9800, 9800]);
const retrace = makeBar(dayAt(0), 13, [99.8, 100, 99.7, 99.9], [9800, 9800, 9700, 9700]);
assert.deepEqual(evaluate([gap, retrace], 99.8, 10000, -1),
  { hit: false, gapOnly: true, event: false, lowEvent: false, first: gap.start });
const lowOnly = makeBar(dayAt(0), 12, [100, 100.1, 99.7, 100], [10000, 10000, 9800, 9950]);
const e = evaluate([lowOnly, retrace], 99.8, 10000, -1);
assert(e.hit && e.lowEvent && !e.event && !e.gapOnly);
const atThreshold = makeBar(dayAt(0), 12, [100, 100.1, 99.7, 100], [10000, 10000, 9900, 9900]);
assert.equal(evaluate([atThreshold], 99.8, 10000, -1).event, true);
const noHit = evaluate([makeBar(dayAt(0), 12)], 100.2, 10000, 1);
assert.deepEqual(noHit, { hit: false, gapOnly: false, event: false, lowEvent: false, first: null });

// Последующие бары не изменяют прогноз, обе стороны учитываются, gaps не заполняются.
const altered = structuredClone(s);
for (const b of altered.bins.slice(12, 18)) b.price = [100, 100.05, 99.95, 100];
assert.deepEqual(predict(altered.bins.slice(0, 12), -1), predict(past, -1));
assert.equal(samples(s).opportunities, 4);
assert.equal(samples(altered).rows[0].model.hit, false);
const cut = structuredClone(s); cut.bins.splice(5, 1);
assert.equal(samples(cut).opportunities, 2);
for (const row of samples(s).rows) {
  assert(row.volumeDistance <= row.modelDistance + 1e-12);
  assert(row.volumeDistance >= row.modelDistance * RULES.distanceMatch - 1e-12);
}
const noPair = summarize([], 4);
assert.equal(noPair.effect, 0); assert.equal(noPair.pairedModelRate, null);
assert.equal(summarize([], 0).effect, null);

// Детерминированная блочная выборка: известные константы и независимый ручной
// расчёт для одного повторения (LCG seed=0, длина=2).
assert.deepEqual(blockInterval(Array(30).fill(.25), 5, 100), {
  length: 5, repeats: 100, seed: RULES.seed, lower: .25, upper: .25
});
const vals = [-1, 0, 1, 0];
// state_1/2^32=.236..., индекс0; state_2/2^32=.278..., индекс1 => (-1+0+0+1)/4=0.
near(blockInterval(vals, 2, 1, 0).lower, 0);
assert.deepEqual(blockInterval(vals, 2, 100), blockInterval(vals, 2, 100));
assert.throws(() => blockInterval(vals, 3));

// Контрольный период: первые 30 дат, нельзя подбирать удобный участок,
// подменять OPEN более ранним снимком или видеть эффект при неполной выборке.
const complete = (code, n = 30) => Array.from({ length: n }, (_, i) => fixture(dayAt(i), code, dayAt(i - 1)));
const partial = report(data(code => complete(code, 29)));
assert.equal(partial.status, 'waiting'); assert.equal(partial.decision, null);
const outside = report(data(code => [fixture(dayAt(-1), code, dayAt(-2))]));
assert.equal(outside.coverage[CODES[0]].verified, 0);
assert.equal(report(data(code => complete(code).filter((_, i) => i !== 3))).status, 'blocked-chain');
assert.equal(report(data(code => complete(code).slice(1))).status, 'blocked-chain');
const mismatched = data(code => complete(code));
mismatched.history[CODES[1]][0] = fixture(dayAt(1), CODES[1], dayAt(-1));
mismatched.history[CODES[1]].splice(1, 1);
mismatched.history[CODES[1]][1].prevDate = dayAt(1);
assert.equal(report(mismatched).status, 'blocked-calendar');
const full = report(data(code => complete(code)));
assert.equal(full.status, 'insufficient-pairs'); // все зоны совпадают: выигрыша нет
assert.equal(full.decision.effect, 0);
assert.equal(full.decision.distinct, 0);
assert.deepEqual(report(data(code => complete(code, 31))).decision, full.decision);
const invalid = data(code => complete(code));
invalid.history[CODES[0]][3].bins[0].oi[2] = -1;
assert.equal(report(invalid).status, 'blocked-chain');
const noWindows = data(code => complete(code));
const tiny = noWindows.history[CODES[0]][3]; tiny.bins = tiny.bins.slice(0, 17); tiny.count = 17; tiny.volume = 170;
assert.equal(report(noWindows).status, 'insufficient-windows');
const revoked = data(code => code === CODES[0] ? [{ ...complete(code)[4], status: 'mismatch' }] : []);
assert.equal(report(revoked, data(code => complete(code))).status, 'blocked-chain');
assert.throws(() => report(data(code => [fixture(dayAt(0), code), fixture(dayAt(0), code)])), /идентичность/);

// Искусственный контрпример: ближняя объёмная опора достигается раньше,
// падение ОИ только на первом достижении более далёкой OI-опоры. Проверяем
// саму ветку критерия, а не рыночную эффективность.
function artificial(session, code, prevDate, reverse = false) {
  const f = fixture(session, code, prevDate);
  f.bins = Array.from({ length: 36 }, (_, i) => {
    const j = i % 18;
    if (j < 12) return makeBar(session, i,
      [100, 100.1, 99.9, j === 9 ? 100.05 : 100],
      j < 10 ? [10000, 10000, 10000, 10000] :
        j === 10 ? [10000, 10200, 10000, 10200] : [10200, 10200, 10200, 10200],
      j === 9 ? 1000 : 1);
    return makeBar(session, i,
      j === 12 ? [99.8, 100, 99.64, 99.7] : [99.7, 100, 99.5, 99.7],
      j === 12 ? [10200, 10200, reverse ? 9900 : 10200, reverse ? 9900 : 10200] :
        [10200, 10200, reverse ? 10200 : 9900, reverse ? 10200 : 9900]);
  });
  f.volume = f.bins.reduce((n, b) => n + b.volume, 0);
  return f;
}
const makeArtificial = reverse => data(code => Array.from({ length: 30 }, (_, i) => artificial(dayAt(i), code, dayAt(i - 1), reverse)));
const positive = report(makeArtificial(false));
assert.equal(positive.status, 'independent-validation-required');
assert(positive.decision.effect > 0 && positive.decision.distinctShare >= .2);
const negative = report(makeArtificial(true));
assert.equal(negative.status, 'not-supported');
assert(negative.decision.effect < 0);
console.log('V3.1: формулы, границы, гэпы, префикс, совпавшие уровни, даты, контроль и критерии проверены');
