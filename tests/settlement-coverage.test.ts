import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyDailyCoverage as check } from '../src/data/settlement-coverage';

const days = ['2026-12-19','2026-12-21','2026-12-22'];
const checkDays = (actual: string[], expected = days) => check(actual, expected, '2026-12-19', '2026-12-22');

test('explicit trading calendar accepts complete sessions including Saturday', () => {
  assert.deepEqual(checkDays(days), {complete:true});
});
test('missing first, middle and last trading day are rejected', () => {
  for (const i of [0,1,2]) {
    const actual = days.filter((_,index)=>index!==i);
    assert.deepEqual(checkDays(actual), {complete:false,reason:'missing-trading-days',dates:[days[i]]});
  }
});
test('unknown calendar, unexpected days and duplicate days fail closed', () => {
  assert.equal(checkDays(days,[]).complete,false);
  assert.deepEqual(checkDays([...days,'2026-12-20']),{complete:false,reason:'unexpected-trading-days',dates:['2026-12-20']});
  assert.equal(checkDays([...days,days[0]]).complete,false);
  assert.equal(checkDays(days,['2026-12-19','2026-12-19']).complete,false);
});
test('reject invalid dates and out-of-period evidence', () => {
  assert.equal(check(['2026-02-30'],['2026-02-30'],'2026-02-01','2026-02-28').complete,false);
  assert.equal(checkDays([...days,'2026-12-23']).complete,false);
  assert.equal(check(days,days,'2026-12-22','2026-12-19').complete,false);
});
