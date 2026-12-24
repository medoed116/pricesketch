import { expect, test } from 'bun:test';
import { aggregateCandles, candleStart } from '../src/data/aggregate';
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
    time: t + 987 * 60, open: 10, high: 10, low: 10, close: 10, volume: 2,
  }]);
});


test('all new Fibonacci frames retain OHLCV totals and continuous grid across midnight', () => {
  const frames = ['2m','3m','8m','13m','21m','34m','55m','89m','144m','233m','377m','610m','987m'] as const;
  const first = candleStart(Date.parse('2026-12-04T22:00:00+03:00') / 1000, '987m');
  const minutes = Array.from({length: 987 * 3}, (_, i) => ({
    time: first + i * 60, open: 100 + i / 10000, high: 101 + i / 10000,
    low: 99 + i / 10000, close: 100 + (i + 1) / 10000, volume: 2,
  }));
  const native = aggregateCandles(minutes, '10m');
  const disputed = disputedTenMinuteWindows(minutes, native);
  expect(disputed.size).toBe(0);
  for (const frame of frames) {
    const candles = verifiedFibonacciCandles(minutes, native, frame, disputed);
    expect(candles.length).toBeGreaterThan(0);
    for (const candle of candles) {
      expect(candle.time).toBe(candleStart(candle.time, frame));
      expect(candle.high).toBeGreaterThanOrEqual(Math.max(candle.open, candle.close));
      expect(candle.low).toBeLessThanOrEqual(Math.min(candle.open, candle.close));
      expect(candle.volume).toBeGreaterThan(0);
      expect(candle.time % 60).toBe(0);
    }
    const expected = aggregateCandles(minutes, frame);
    for (const candle of candles) {
      const reference = expected.find(item => item.time === candle.time);
      expect(reference).toEqual(candle);
    }
  }
});


test('active Fibonacci bar is provisional and updated from latest minute without leaking truncated first bar', () => {
  const frames = ['2m','3m','8m','13m','21m','34m','55m','89m','144m','233m','377m','610m','987m'] as const;
  for (const frame of frames) {
    const t = candleStart(Date.parse('2026-12-04T14:03:00+03:00') / 1000, frame);
    const minutes = Array.from({length: 3}, (_, i) => bar(t + i * 60, 100 + i, 1));
    const confirmed = verifiedFibonacciCandles(minutes, [], frame);
    const live = verifiedFibonacciCandles(minutes, [], frame, new Set(), true);
    const duration = ({'2m':2,'3m':3,'8m':8,'13m':13,'21m':21,'34m':34,'55m':55,'89m':89,'144m':144,'233m':233,'377m':377,'610m':610,'987m':987} as const)[frame];
    if (duration > 3) {
      expect(confirmed).toHaveLength(0);
      expect(live).toHaveLength(1);
      expect(live[0].close).toBe(102);
      expect(live[0].volume).toBe(3);
    }
    const truncated = verifiedFibonacciCandles(minutes.slice(1), [], frame, new Set(), true);
    expect(truncated.every(candle => candle.time >= minutes[1].time)).toBe(true);
  }
});
