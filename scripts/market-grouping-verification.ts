import assert from 'node:assert/strict';
import { aggregateCandles, candleStart } from '../src/data/aggregate';
import type { MoexCandle } from '../src/data/moex';
import type { Timeframe } from '../src/data/instruments';

/** Проверяет опубликованные корзины независимо от пропущенных неподтверждённых H3/H4. */
export function verifyMarketGrouping(
  source: readonly MoexCandle[], output: readonly MoexCandle[],
  frame: Exclude<Timeframe, '1m' | 'D'>, label: string,
  allowedOmittedBuckets: ReadonlySet<number> = new Set(),
): number {
  const expected = aggregateCandles(source, frame);
  const expectedByTime = new Map(expected.map(candle => [candle.time, candle]));
  const publishedTimes = new Set<number>();
  for (const candle of output) {
    const bar = `${label} · ${new Date(candle.time * 1000).toISOString()}`;
    assert.ok(!publishedTimes.has(candle.time), `${bar} · повтор интервала`);
    publishedTimes.add(candle.time);
    const original = expectedByTime.get(candle.time);
    assert.ok(original, `${bar} · нет исходных свечей в интервале`);
    assert.deepEqual(candle, original, `${bar} · OHLCV не совпадает с исходными свечами`);
  }
  const omitted = expected.filter(candle => !publishedTimes.has(candle.time));
  for (const candle of omitted) {
    assert.ok(allowedOmittedBuckets.has(candle.time), `${label} · пропущена корзина без подтверждения неполноты: ${candle.time}`);
  }
  return omitted.length;
}

/** Отсутствующий нативный H1 с наблюдениями 1m/10m — свидетельство неподтверждённой корзины. */
export function uncertainParentBuckets(
  hourly: readonly MoexCandle[], minute: readonly MoexCandle[], tenMinute: readonly MoexCandle[],
  frame: '3h' | '4h',
): Set<number> {
  const nativeHours = new Set(hourly.map(candle => candle.time));
  const parents = new Set<number>();
  for (const candle of [...minute, ...tenMinute]) {
    const hour = candleStart(candle.time, '1h');
    if (!nativeHours.has(hour)) parents.add(candleStart(hour, frame));
  }
  return parents;
}
