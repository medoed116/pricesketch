import { describe, expect, test } from 'bun:test';
import { verifyMarketGrouping } from '../scripts/market-grouping-verification';
import { aggregateCandles } from '../src/data/aggregate';
import type { MoexCandle } from '../src/data/moex';

const base = Date.UTC(2026, 11, 8, 0) / 1000;
const hourly: MoexCandle[] = Array.from({ length: 9 }, (_, i) => ({
  time: base + i * 3600, open: 100 + i, high: 102 + i,
  low: 99 + i, close: 101 + i, volume: i + 1,
}));
const three = aggregateCandles(hourly, '3h');

describe('проверка опубликованных корзин', () => {
  test('разрешает пропущенную H3 корзину в середине истории', () => {
    expect(verifyMarketGrouping(hourly, [three[0], three[2]], '3h', 'H3', true)).toBe(1);
  });
  test('разрешает пропущенную H3 корзину в конце истории', () => {
    expect(verifyMarketGrouping(hourly, three.slice(0, 2), '3h', 'H3', true)).toBe(1);
  });
  test('отвергает подменённый OHLCV', () => {
    expect(() => verifyMarketGrouping(hourly, [{ ...three[0], close: 999 }], '3h', 'H3', true)).toThrow();
  });
  test('отвергает чужой интервал', () => {
    expect(() => verifyMarketGrouping(hourly, [{ ...three[0], time: base - 10800 }], '3h', 'H3', true)).toThrow();
  });
  test('отвергает дубликат', () => {
    expect(() => verifyMarketGrouping(hourly, [three[0], three[0]], '3h', 'H3', true)).toThrow();
  });
  test('не разрешает пропуски в обычном режиме', () => {
    expect(() => verifyMarketGrouping(hourly, [three[0]], '3h', 'H3')).toThrow();
  });
});
