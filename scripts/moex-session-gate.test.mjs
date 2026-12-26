import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shouldCollectAt } from './moex-session-gate.mjs';
const msk = (day, time) => new Date(Date.parse(day + 'T' + time + ':00Z') - 3 * 3600000);
test('daily window boundaries in Moscow time', () => {
  for (const day of ['2026-12-24', '2027-01-01', '2027-01-02', '2027-07-18', '2028-01-01']) {
    assert.equal(shouldCollectAt(msk(day, '00:00')), false);
    for (const time of ['00:01', '00:04', '00:15']) assert.equal(shouldCollectAt(msk(day, time)), true);
    assert.equal(shouldCollectAt(msk(day, '07:00')), false);
    assert.equal(shouldCollectAt(msk(day, '00:16')), false);
    assert.equal(shouldCollectAt(msk(day, '06:46')), false);
    assert.equal(shouldCollectAt(msk(day, '07:01')), true);
    assert.equal(shouldCollectAt(msk(day, '23:46')), true);
  }
});
test('no weekday, weekend, holiday or year dependence', () => {
  for (const day of ['2026-12-25', '2026-12-26', '2027-01-01', '2027-01-02', '2028-01-01']) {
    assert.equal(shouldCollectAt(msk(day, '11:01')), true);
  }
});
test('invalid timestamp is rejected', () => {
  assert.throws(() => shouldCollectAt(new Date(NaN)), /Invalid instant/);
});
