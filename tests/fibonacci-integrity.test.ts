import { expect, test } from 'bun:test';
import { candleStart } from '../src/data/aggregate';
import { disputedTenMinuteWindows, verifiedFibonacciCandles } from '../scripts/fibonacci-integrity';
import type { MoexCandle } from '../src/data/moex';

const bar = (time: number, price = 10, volume = 1): MoexCandle =>
  ({ time, open: price, high: price, low: price, close: price, volume });

test('native 10m checks detect missing trades but allow no-trade minutes', () => {
  const t = candleStart(1797000000, '10m');
  const minutes = [bar(t, 10, 2), bar(t + 9 * 60, 12, 3)];
  const correct = [{ time: t, open: 10, high: 12, low: 10, close: 12, volume: 5 }];
  expect(disputedTenMinuteWindows(minutes, correct).size).toBe(0);
  expect(disputedTenMinuteWindows(minutes, [{ ...correct[0], high: 13 }])).toEqual(new Set([t]));
});

test('truncated edges and native 10m disagreements are withheld on Fibonacci frames', () => {
  const t = candleStart(1797000000, '10m');
  const minutes = Array.from({ length: 60 }, (_, i) => bar(t + i * 60, 10, 1));
  const native = Array.from({ length: 6 }, (_, i) => bar(t + i * 600, 10, 10));
  expect(verifiedFibonacciCandles(minutes, native, '2m')).toHaveLength(30);
  expect(verifiedFibonacciCandles(minutes.slice(1), native, '2m').length).toBeLessThan(30);
  expect(verifiedFibonacciCandles(minutes, [{ ...native[2], volume: 11 }, ...native.filter((_, i) => i !== 2)], '2m')).toHaveLength(25);
});

test('987m never publishes an incomplete first or last historical candle', () => {
  const t = candleStart(1797000000, '987m');
  const minutes = [bar(t + 60), bar(t + 987 * 60 + 60), bar(t + 2 * 987 * 60 - 60)];
  expect(verifiedFibonacciCandles(minutes, [], '987m')).toEqual([{
    time: t + 987 * 60, open: 10, high: 10, low: 10, close: 10, volume: 1,
  }]);
});
