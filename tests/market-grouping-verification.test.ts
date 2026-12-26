import { describe, expect, test } from 'bun:test';
import { verifyMarketGrouping, uncertainParentBuckets, verifyTradingPeriods } from '../scripts/market-grouping-verification';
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

describe('D/W/M по торговой дате без собственного календаря', () => {
  const stamp = (day: string) => Date.parse(day + 'T00:00:00+03:00') / 1000;
  const daily = ['2026-12-30', '2027-01-04', '2027-01-08', '2027-01-11']
    .map((day, i) => ({ ...hourly[i], time: stamp(day) }));
  // Условные данные: 7-е включено в 8-е, 9-е и 10-е в 11-е. Объём учитывается один раз.
  const weeks = [
    { ...daily[0], time: stamp('2026-12-28') },
    { ...daily[1], high: 104, close: 103, volume: 5 }, daily[3],
  ];
  const months = [
    { ...daily[0], time: stamp('2026-12-01') },
    { ...daily[1], time: stamp('2027-01-01'), high: 105, close: 104, volume: 9 },
  ];
  test('переход года, праздники и две дополнительные сессии без искусственных D', () => {
    verifyTradingPeriods(daily, weeks, months, 'MMH7');
    expect(aggregateCandles(daily, 'W')).toEqual(weeks);
    expect(aggregateCandles(daily, 'M')).toEqual(months);
  });
  test('повтор даты с другим временем, двойной объём и пропуск недели блокируют проверку', () => {
    expect(() => verifyTradingPeriods([...daily, { ...daily[3], time: daily[3].time + 60 }], weeks, months, 'MMM7')).toThrow(/повтор/);
    expect(() => verifyTradingPeriods(daily, weeks, [months[0], { ...months[1], volume: 13 }], 'MMM7')).toThrow();
    expect(() => verifyTradingPeriods(daily, weeks.slice(1), months, 'MMM7')).toThrow();
  });
});
