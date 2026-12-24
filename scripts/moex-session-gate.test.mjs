import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sessionType,shouldCollectAt} from './moex-session-gate.mjs';
const msk=(day,time)=>new Date(Date.parse(day+'T'+time+':00Z')-3*3600000);
test('2027 full day and overnight cutoff',()=>{
  assert.equal(shouldCollectAt(msk('2027-01-11','07:01')),true);
  assert.equal(shouldCollectAt(msk('2027-01-11','06:46')),false);
  assert.equal(shouldCollectAt(msk('2027-01-11','23:46')),true);
  assert.equal(shouldCollectAt(msk('2027-01-12','00:01')),true);
  assert.equal(shouldCollectAt(msk('2027-01-12','00:16')),false);
});
test('closed weekends and weekend trading',()=>{
  assert.equal(sessionType('2027-01-02'),'closed');
  assert.equal(shouldCollectAt(msk('2027-01-02','11:01')),false);
  assert.equal(sessionType('2027-01-16'),'weekend');
  assert.equal(shouldCollectAt(msk('2027-01-16','09:46')),false);
  assert.equal(shouldCollectAt(msk('2027-01-16','10:01')),true);
  assert.equal(shouldCollectAt(msk('2027-01-16','19:01')),true);
  assert.equal(shouldCollectAt(msk('2027-01-16','19:16')),false);
});
test('holiday exceptions and working Saturday',()=>{
  assert.equal(sessionType('2027-01-07'),'long');
  assert.equal(shouldCollectAt(msk('2027-01-07','22:46')),true);
  assert.equal(sessionType('2027-02-20'),'full');
  assert.equal(shouldCollectAt(msk('2027-02-20','07:01')),true);
  assert.equal(sessionType('2027-12-31'),'closed');
});
test('unknown calendar fails open, not silently missing candles',()=>{
  assert.equal(sessionType('2028-01-01'),'unknown');
  assert.equal(shouldCollectAt(msk('2028-01-01','11:01')),true);
  assert.equal(shouldCollectAt(msk('2028-01-01','03:01')),false);
  assert.equal(sessionType('2026-12-26'),'unknown');
  assert.equal(shouldCollectAt(msk('2026-12-26','11:01')),true);
});
