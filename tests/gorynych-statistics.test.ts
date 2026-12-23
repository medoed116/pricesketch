import { describe, expect, test } from 'bun:test';
import { researchMetrics } from '../src/gorynych/statistics';
const counts = { totalPatterns: 10, confirmedSignals: 5, touched: 8, reversals: 4, expired: 2 };
const trade = (id: string, grossPnL: number, commission = 1, slippage = 1, stopReached = false, ambiguous = false) =>
  ({ id, grossPnL, commission, slippage, durationBars: 3, mae: 4, mfe: 7, stopReached, ambiguous });
describe('Змей Горыныч: исследовательская статистика без вымышленных сигналов', () => {
  test('Нет сделок — нет выдуманной доходности', () => {
    const x = researchMetrics(counts, []);
    expect(x.winRate).toBeNull();
    expect(x.profitFactor).toBeNull();
    expect(x.expectancy).toBeNull();
    expect(x.touchRate).toBeCloseTo(0.8);
  });
  test('Издержки учитываются ровно один раз', () => {
    const x = researchMetrics(counts, [trade('a', 12), trade('b', -8, 1, 1, true, true)]);
    expect(x.expectancy).toBe(0);
    expect(x.profitFactor).toBe(1);
    expect(x.winRate).toBe(0.5);
    expect(x.stopRate).toBe(0.5);
    expect(x.ambiguousTrades).toBe(1);
    expect(x.maximumDrawdown).toBe(10);
  });
  test('Последовательность убытков и интервал Wilson', () => {
    const x = researchMetrics(counts, [trade('a', -2), trade('b', -3), trade('c', 10)]);
    expect(x.losingStreak).toBe(2);
    expect(x.winRateInterval95?.[0]).toBeGreaterThanOrEqual(0);
    expect(x.winRateInterval95?.[1]).toBeLessThanOrEqual(1);
  });
  test('Отвергает дубли, отрицательные издержки и невозможные счётчики', () => {
    expect(() => researchMetrics(counts, [trade('a', 1), trade('a', 2)])).toThrow();
    expect(() => researchMetrics(counts, [trade('a', 1, -1)])).toThrow();
    expect(() => researchMetrics({ ...counts, reversals: 9 }, [])).toThrow();
  });
  test('При отсутствии убытков PF бесконечен, но не подменяется 100%', () => {
    const x = researchMetrics(counts, [trade('a', 10)]);
    expect(x.profitFactor).toBe(Infinity);
    expect(x.winRate).toBe(1);
    expect(x.winRateInterval95?.[0]).toBeLessThan(1);
  });
});
