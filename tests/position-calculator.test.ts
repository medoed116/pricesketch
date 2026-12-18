import { describe, expect, test } from 'bun:test';
import {
  applyPartialClose, calculateAccountSummary, calculateEntryPlan, calculateWeightedAveragePosition,
  evaluateOpenPosition, recalculateClosedSlice, revertClosedSlicesFromBalance,
  type InstrumentSpec, type PositionRecord,
} from '../src/trading-intelligence/position-calculator';

const future: InstrumentSpec = {
  ticker: 'GLDRUBF', kind: 'futures', lotSize: 10, tickSize: 1, tickValue: 1,
  fee: { brokerPct: 0.0988372093, exchangeRubPerUnit: 1.4474418607 },
};
const position = (id: string, openLots: number, avgEntryPrice: number, remainingEntryFee: number, direction: 'long' | 'short' = 'long'): PositionRecord => ({
  id, ticker: 'GLDRUBF', direction, openLots, initialLots: openLots, avgEntryPrice, remainingEntryFee,
  realizedPnL: 0, realizedFees: 0, openedAtTime: 1,
});

describe('position calculator', () => {
  test('GLDRUBF частично закрывает 4 из 10 контрактов с точными контрольными комиссиями', () => {
    const opened = position('gld-1', 10, 10057, 113.87);
    const result = applyPartialClose(opened, 4, 10100, future, 2, 'slice-1');
    expect(result.closedSlice.entryFeeSlice).toBeCloseTo(45.55, 2);
    expect(result.closedSlice.exitFee).toBeCloseTo(45.72, 2);
    expect(result.closedSlice.netPnL).toBeCloseTo(80.73, 2);
    expect(result.position.openLots).toBe(6);
    expect(result.position.remainingEntryFee).toBeCloseTo(68.32, 2);
    expect(result.position.status).toBe('open');
  });

  test('закрытие 4 + 6 одной ценой совпадает с единым закрытием десяти', () => {
    const opened = position('same', 10, 10057, 113.87);
    const first = applyPartialClose(opened, 4, 10100, future, 2, 'first');
    const second = applyPartialClose(first.position, 6, 10100, future, 3, 'second');
    const whole = applyPartialClose(opened, 10, 10100, future, 3, 'whole');
    expect(first.closedSlice.netPnL + second.closedSlice.netPnL).toBeCloseTo(whole.closedSlice.netPnL, 8);
    expect(second.position.status).toBe('closed');
    expect(second.position.remainingEntryFee).toBe(0);
    expect(calculateAccountSummary(100000, [first.closedSlice, second.closedSlice]).cashBalance)
      .toBeCloseTo(calculateAccountSummary(100000, [whole.closedSlice]).cashBalance, 8);
  });

  test('считает независимые позиции и средневзвешенную цену', () => {
    const p1 = position('one', 2, 10000, 20);
    const p2 = position('two', 3, 11000, 30);
    const result = calculateWeightedAveragePosition([p1, p2], future, 10800);
    expect(result?.totalLots).toBe(5);
    expect(result?.weightedEntryPrice).toBe(10600);
    expect(result?.totalNotional).toBe(5 * 10800 * future.tickValue / future.tickSize);
    expect(result?.totalRemainingEntryFee).toBe(50);
    expect(calculateWeightedAveragePosition([], future, 10800)).toBeNull();
    expect(evaluateOpenPosition(p1, 10800, future).netUnrealizedPnL).toBeDefined();
    const grouped = calculateWeightedAveragePosition([p1, { ...p2, direction: 'short' }], future, 10800, true);
    expect(grouped).toHaveLength(2);
    expect(grouped.map(group => group.direction)).toEqual(['long', 'short']);
  });

  test('цена безубыточности покрывает комиссии для long и short', () => {
    for (const direction of ['long', 'short'] as const) {
      const open = position(direction, 3, 10000, 12, direction);
      const evaluated = evaluateOpenPosition(open, 10000, future);
      const atBreakEven = evaluateOpenPosition(open, evaluated.positionBreakEvenPrice!, future);
      expect(atBreakEven.netUnrealizedPnL).toBeCloseTo(0, 8);
    }
  });

  test('переоценивает изменённую запись закрытия и отменяет удалённую из баланса', () => {
    const opened = position('edit', 10, 10057, 113.87);
    const closed = applyPartialClose(opened, 4, 10100, future, 2, 'slice');
    const revised = recalculateClosedSlice(closed.closedSlice, {
      closeLots: 4, exitPrice: 10050, position: opened, entryFeeSlice: closed.closedSlice.entryFeeSlice, spec: future,
    });
    const oldCash = 100000 + closed.closedSlice.netPnL;
    expect(oldCash + revised.deltaNetPnL).toBeCloseTo(100000 + revised.netPnL, 8);
    expect(revised.deltaNetPnL).toBeCloseTo(revised.netPnL - closed.closedSlice.netPnL, 8);
    expect(revertClosedSlicesFromBalance(oldCash, [closed.closedSlice])).toBeCloseTo(100000, 8);
    expect(calculateAccountSummary(100000, []).cashBalance).toBe(100000);
  });

  test('рассчитывает размер входа и учитывает комиссии в бюджете риска по запросу', () => {
    const plan = calculateEntryPlan({
      deposit: 1_000_000, riskMode: 'percent', riskValue: 1, direction: 'long', entryPrice: 10000,
      stopLoss: 9900, takeProfit: 10300, spec: future, includeCommissionInRisk: true,
    });
    expect(plan.recommendedLots).toBeGreaterThan(0);
    expect(plan.riskRub).toBeLessThanOrEqual(10_000);
    expect(plan.estimatedRoundFee).toBeGreaterThan(plan.entryFee);
    expect(plan.rewardRub).toBeDefined();
    expect(plan.rrNet).toBeGreaterThan(0);
  });
});
