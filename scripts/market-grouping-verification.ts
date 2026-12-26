import { getMoscowDate } from '../src/data/moscow-time';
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

// Независимая сверка по датам нативных D. Границы периодов считаем без candleStart.
// Дневная свеча уже включает ДСВД своей торговой даты. Пропущенные даты не достраиваем.
export function verifyTradingPeriods(daily: readonly MoexCandle[], weekly: readonly MoexCandle[],
  monthly: readonly MoexCandle[], ticker: string): void {
  const weeks: MoexCandle[] = [], months: MoexCandle[] = [];
  function add(bars: MoexCandle[], time: number, day: MoexCandle) {
    const bar = bars.at(-1);
    if (!bar || bar.time !== time) {
      bars.push({ ...day, time });
      return;
    }
    bar.high = Math.max(day.high, bar.high);
    bar.low = Math.min(day.low, bar.low);
    bar.close = day.close;
    bar.volume += day.volume;
  }
  let previous = '';
  assert.ok(daily.length, ticker + ' · нет D');
  for (const day of daily) {
    const date = getMoscowDate(new Date(day.time * 1000));
    assert.ok(date > previous, ticker + ' · повтор или нарушение порядка торговых дат D ' + date);
    previous = date;
    const midnight = Date.parse(date + 'T00:00:00+03:00') / 1000;
    const weekday = new Date(date + 'T00:00:00Z').getUTCDay() || 7;
    add(weeks, midnight - (weekday - 1) * 86400, day);
    add(months, Date.parse(date.slice(0, 7) + '-01T00:00:00+03:00') / 1000, day);
  }
  for (const [frame, expected, published] of [['W', weeks, weekly], ['M', months, monthly]] as const) {
    assert.equal(published.length, expected.length, ticker + ' · число свечей ' + frame);
    expected.forEach((bar, i) => assert.deepEqual(published[i], bar, ticker + ' · ' + frame + ' из D, начало ' + bar.time));
  }
}
