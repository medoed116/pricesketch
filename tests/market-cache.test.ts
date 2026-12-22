import { expect, test } from 'bun:test';
import { reconcileCachedHistory } from '../src/data/market-storage';
import type { CachedHistory } from '../src/data/market-storage';

const old = '2026-01-01T00:00:00Z', fresh = '2026-01-01T00:01:00Z';
const history = (times: number[], updatedAt = old, nextPage = 1, version = 7): CachedHistory => ({
  dataVersion: version, updatedAt, pages: 4, nextPage,
  candles: times.map(time => ({time,open:time,high:time+1,low:time-1,close:time,volume:1})),
});
const times = (value: CachedHistory) => value.candles.map(candle => candle.time);

test('shallow and deep panes share contiguous same-publication history in either write order', () => {
  const deep = history([1,2,3,4,5],old,3), shallow = history([4,5]);
  for(const merged of [reconcileCachedHistory(deep,shallow),reconcileCachedHistory(shallow,deep)]) {
    expect(times(merged)).toEqual([1,2,3,4,5]);
    expect(merged.nextPage).toBe(3);
  }
});
test('late older publication cannot overwrite newer cache', () => {
  const newer = history([3,4,5],fresh);
  expect(reconcileCachedHistory(newer,history([1,2,3,4],old,3))).toBe(newer);
});
test('new publication replaces overlapping suffix and preserves old prefix without skipping shifted pages', () => {
  const merged = reconcileCachedHistory(history([1,2,3,4,5],old,3),history([3,5,6],fresh));
  expect(times(merged)).toEqual([1,2,3,5,6]);
  expect(merged.updatedAt).toBe(fresh);
  expect(merged.nextPage).toBe(1);
});
test('disjoint publications and new versions never mix', () => {
  const previous=history([1,2,3],old,3);
  expect(times(reconcileCachedHistory(previous,history([8,9],fresh)))).toEqual([8,9]);
  expect(times(reconcileCachedHistory(previous,history([2,3,4],fresh,1,8)))).toEqual([2,3,4]);
});
