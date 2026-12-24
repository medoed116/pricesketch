import { describe, expect, test } from 'bun:test';
import { candleStart, aggregateCandles } from '../src/data/aggregate';
import { candleCloseTime } from '../src/data/candle-close';
import { minuteFrames, timeframes, intradaySeconds } from '../src/data/instruments';
import type { MoexCandle } from '../src/data/moex';

describe('continuous Fibonacci minute timeframes', () => {
  const requested = [2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233, 377, 610, 987];
  test('all requested frames are selectable and generated', () => {
    for (const n of requested) {
      const frame = `${n}m` as typeof minuteFrames[number];
      expect(timeframes.includes(frame)).toBe(true);
      expect(minuteFrames.includes(frame)).toBe(true);
      expect(intradaySeconds[frame]).toBe(n * 60);
    }
  });
  test('987-minute buckets do not reset at midnight or market close', () => {
    const start = candleStart(Date.parse('2026-12-23T20:59:00Z') / 1000, '987m');
    const end = start + 987 * 60;
    expect(candleCloseTime(start, '987m')).toBe(end);
    expect(candleStart(end - 60, '987m')).toBe(start);
    expect(candleStart(end, '987m')).toBe(end);
  });
  test('cross-day OHLCV combines trades and omits empty buckets', () => {
    const t = candleStart(Date.parse('2026-12-23T21:00:00Z') / 1000, '987m');
    const candles: MoexCandle[] = [
      { time: t + 60, open: 10, high: 12, low: 9, close: 11, volume: 2 },
      { time: t + 987 * 60 - 60, open: 11, high: 15, low: 10, close: 14, volume: 3 },
      { time: t + 987 * 60 + 60, open: 20, high: 21, low: 19, close: 20, volume: 4 },
    ];
    const result = aggregateCandles(candles, '987m');
    expect(result).toHaveLength(2);
    expect(result[0]).toEqual({ time: t, open: 10, high: 15, low: 9, close: 14, volume: 5 });
    expect(result[1].time).toBe(t + 987 * 60);
  });
});
