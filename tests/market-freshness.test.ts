import { moexClosure } from '../src/data/market-session';
import { expect, test } from 'bun:test';
import { marketFreshness } from '../src/data/market-freshness';

const nowMs = Date.parse('2026-12-24T12:00:00Z');
const base = { closed: false, nowMs, updatedAt: '2026-12-24T11:50:00Z' };

test('quiet market with recent publication is not a collection failure', () => {
  expect(marketFreshness({ ...base, lastMinute: (nowMs - 90 * 60_000) / 1000 })).toBe('quiet-market');
});
test('old publication is stale even when trade timestamp is recent', () => {
  expect(marketFreshness({ ...base, updatedAt: '2026-12-24T11:20:00Z', lastMinute: nowMs / 1000 })).toBe('stale-snapshot');
});
test('closed market suppresses both age warnings', () => {
  expect(marketFreshness({ ...base, closed: true, updatedAt: '2026-12-20T00:00:00Z' })).toBe('closed');
});
test('unknown timestamps do not claim market failure', () => {
  expect(marketFreshness({ ...base, updatedAt: 'invalid', lastMinute: 1 })).toBe('unknown');
});
test('recent trade with recent publication', () => {
  expect(marketFreshness({ ...base, lastMinute: (nowMs - 5 * 60_000) / 1000 })).toBe('recent-trade');
});

test('устаревший статус инструмента не скрывает сбой публикации в обычные часы', () => {
  const stamp = (minutes: number) => new Date(nowMs - minutes * 60000).toISOString();
  expect(moexClosure(stamp(35), true, nowMs)).toBe('snapshot');
  for (const age of [36, 89, -1]) expect(moexClosure(stamp(age), true, nowMs)).toBeUndefined();
  expect(moexClosure(stamp(1), undefined, nowMs)).toBeUndefined();
  expect(moexClosure(stamp(1), false, nowMs)).toBeUndefined();
});
