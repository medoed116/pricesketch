import { describe, expect, test } from 'bun:test';
import { verifyMarketGrouping, uncertainParentBuckets } from '../scripts/market-grouping-verification';
import { aggregateCandles } from '../src/data/aggregate';
import type { MoexCandle } from '../src/data/moex';

const base = Date.UTC(2026, 11, 8, 0) / 1000;
const hourly: MoexCandle[] = Array.from({ length: 9 }, (_, i) => ({
  time: base + i * 3600, open: 100 + i, high: 102 + i,
  low: 99 + i, close: 101 + i, volume: i + 1,
}));
const three = aggregateCandles(hourly, '3h');
const allowed = new Set([three[1].time, three[2].time]);

describe('проверка опубликованных корзин', () => {
  test('разрешает пропущенную H3 корзину в середине истории', () => {
    expect(verifyMarketGrouping(hourly, [three[0], three[2]], '3h', 'H3', allowed)).toBe(1);
  });
  test('разрешает пропущенную H3 корзину в конце истории', () => {
    expect(verifyMarketGrouping(hourly, three.slice(0, 2), '3h', 'H3', allowed)).toBe(1);
  });
  test('отвергает подменённый OHLCV', () => {
    expect(() => verifyMarketGrouping(hourly, [{ ...three[0], close: 999 }], '3h', 'H3', allowed)).toThrow();
  });
  test('отвергает чужой интервал', () => {
    expect(() => verifyMarketGrouping(hourly, [{ ...three[0], time: base - 10800 }], '3h', 'H3', allowed)).toThrow();
  });
  test('отвергает дубликат', () => {
    expect(() => verifyMarketGrouping(hourly, [three[0], three[0]], '3h', 'H3', allowed)).toThrow();
  });
  test('отвергает пропуск без свидетельства неполного часа', () => {
    expect(() => verifyMarketGrouping(hourly, [three[0]], '3h', 'H3', new Set([three[1].time]))).toThrow();
  });
  test('различает нативный час и час с наблюдениями без нативного OHLCV', () => {
    const incomplete = [{ ...hourly[4], time: hourly[4].time + 60 }];
    const parents = uncertainParentBuckets(hourly.filter((_, i) => i !== 4), incomplete, [], '3h');
    expect(parents.has(three[1].time)).toBe(true);
    expect(uncertainParentBuckets(hourly, incomplete, [], '3h').size).toBe(0);
  });
  test('не разрешает пропуски в обычном режиме', () => {
    expect(() => verifyMarketGrouping(hourly, [three[0]], '3h', 'H3')).toThrow();
  });
});
