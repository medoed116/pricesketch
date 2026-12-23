import { describe, expect, test } from 'bun:test';
import { backtestConfirmedEntries } from '../src/gorynych/backtest';
const bar = (index: number, open: number, high: number, low: number, close = open) =>
  ({ index, open, high, low, close, closed: true as const });
const counts = { totalPatterns: 1, confirmedSignals: 1, touched: 1, reversals: 1, expired: 0 };
const entry = { id: 'one', signalAvailableIndex: 0, entryIndex: 1, entryPrice: 100,
  levels: { side: 'long' as const, entry: 100, stop: 95, target: 110, tickSize: 1 },
  quantity: 2, pointValue: 3, commission: 2, slippage: 1 };
describe('Горыныч: исторический учёт подтверждённых входов', () => {
  test('PnL и статистика учитывают издержки, не считают свечу входа', () => {
    const x = backtestConfirmedEntries([entry], [bar(1,100,120,90),bar(2,100,111,99)],counts);
    expect(x.closed[0].grossPnL).toBe(60);
    expect(x.metrics.expectancy).toBe(57);
    expect(x.exits.one.reason).toBe('target');
  });
  test('Неизвестный исход не превращается в прибыль', () => {
    const x = backtestConfirmedEntries([entry], [bar(1,100,102,99),bar(2,100,104,97)],counts);
    expect(x.unresolved).toEqual(['one']);
    expect(x.closed).toHaveLength(0);
    expect(x.metrics.winRate).toBeNull();
  });
  test('Не допускает вход до сигнала и отсутствующие свечи', () => {
    expect(() => backtestConfirmedEntries([{...entry,signalAvailableIndex:1}],[bar(1,100,100,100)],counts)).toThrow();
    expect(() => backtestConfirmedEntries([entry],[],counts)).toThrow();
  });
  test('Отмечает неопределённость, если стоп и цель внутри одной свечи', () => {
    const x = backtestConfirmedEntries([entry],[bar(1,100,101,99),bar(2,100,111,94)],counts);
    expect(x.closed[0].ambiguous).toBe(true);
    expect(x.exits.one.reason).toBe('stop');
  });
});
