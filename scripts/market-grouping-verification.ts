import assert from 'node:assert/strict';
import { aggregateCandles } from '../src/data/aggregate';
import type { MoexCandle } from '../src/data/moex';
import type { Timeframe } from '../src/data/instruments';

/** Проверяет опубликованные корзины независимо от пропущенных неподтверждённых H3/H4. */
export function verifyMarketGrouping(
  source: readonly MoexCandle[], output: readonly MoexCandle[],
  frame: Exclude<Timeframe, '1m' | 'D'>, label: string,
  allowOmittedBuckets = false,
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
  if (!allowOmittedBuckets) {
    assert.equal(omitted.length, 0, `${label} · отсутствуют подтверждённые интервалы`);
  }
  return omitted.length;
}
