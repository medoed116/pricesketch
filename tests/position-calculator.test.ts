import { findInstrument } from '../src/data/instruments';
import { describe, expect, test } from 'bun:test';
import {
  applyPartialClose, calculateAccountSummary, calculateEntryPlan, calculateManualEntry, calculateWeightedAveragePosition,
  evaluateOpenPosition, recalculateClosedSlice, revertClosedSlicesFromBalance, evaluatePositionValuation, pointValue, openPositionRecord,
  roundExecutableBreakEvenPrice,
  groupNetPnL,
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
  test('manual entry calculates quantity and fees without deposit, SL, TP or risk inputs', () => {
    const manual = calculateManualEntry({ lots: 3, entryPrice: 1000, spec: future });
    expect(manual.recommendedLots).toBe(3);
    expect(manual.notional).toBe(3000);
    expect(manual.entryFee).toBeCloseTo(3 * 1000 * future.fee.brokerPct / 100 + 3 * future.fee.exchangeRubPerUnit);
    expect(manual.marginUnknown).toBe(true);
  });
  test('текущий тариф меняет оценку закрытия, но сохраняет фактическую комиссию входа', () => {
    const actual = openPositionRecord({ id: 'fee-source-demo', ticker: 'GLDRUBF', direction: 'long', lots: 2,
      entryPrice: 1000, entryFee: 15, brokerEntryFee: 10, exchangeEntryFee: 5,
      entryFeeSources: { broker: 'actual', exchange: 'actual' }, openedAtTime: 1, spec: future });
    const higherRate = { ...future, fee: { brokerPct: 0.2, exchangeRubPerUnit: 4 } };
    const before = evaluateOpenPosition(actual, 1100, future);
    const after = evaluateOpenPosition(actual, 1100, higherRate);
    expect(after.estExitFee).toBeGreaterThan(before.estExitFee);
    expect(actual.initialEntryFee).toBe(15);
    const closed = applyPartialClose(actual, 1, 1100, higherRate, 2, 'fee-source-close').closedSlice;
    expect(closed.entryFeeSources).toEqual({ broker: 'actual', exchange: 'actual' });
    expect(closed.exitFeeSources).toEqual({ broker: 'estimated', exchange: 'estimated' });
    expect(closed.closingInstrumentSnapshot?.fee).toEqual(higherRate.fee);
  });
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

  test('групповая безубыточность использует текущую стоимость пункта, а не entryPv', () => {
    for (const direction of ['long', 'short'] as const) {
      const entrySpec: InstrumentSpec = { ...future, tickSize: 1, tickValue: 2, fee: { brokerPct: 0, exchangeRubPerUnit: 0 } };
      const currentSpec: InstrumentSpec = { ...entrySpec, tickValue: 3 };
      const opened = openPositionRecord({ id: `pv-${direction}`, ticker: 'GLDRUBF', direction, lots: 1,
        entryPrice: 100, entryFee: 0, spec: entrySpec, openedAtTime: 1 });
      const single = evaluateOpenPosition(opened, 105, currentSpec);
      const singleAtBreakEven = evaluateOpenPosition(opened, 100, currentSpec);
      const group = calculateWeightedAveragePosition([opened], currentSpec, 105)!;
      expect(group.averageBreakEvenPrice).toBeCloseTo(100, 10);
      expect(single.positionBreakEvenPrice).toBeCloseTo(100, 10);
      expect(singleAtBreakEven.netUnrealizedPnL).toBeCloseTo(0, 10);
      expect(group.totalNetUnrealizedPnL).toBeCloseTo(single.netUnrealizedPnL, 10);
    }
  });

  test('групповая BE учитывает неодинаковые стоимости пункта, комиссии, частичные закрытия и realized PnL', () => {
    const feeFree: InstrumentSpec = { ...future, tickValue: 2, fee: { brokerPct: 0, exchangeRubPerUnit: 0 } };
    const feeCharged: InstrumentSpec = { ...future, tickValue: 4, fee: { brokerPct: 0.1, exchangeRubPerUnit: 2 } };
    const first = openPositionRecord({ id: 'be-partial', ticker: 'GLDRUBF', direction: 'long', lots: 4,
      entryPrice: 100, entryFee: 0, spec: feeFree, openedAtTime: 1 });
    const partlyClosed = applyPartialClose(first, 2, 110, feeFree, 2, 'be-close').position;
    const second = openPositionRecord({ id: 'be-second', ticker: 'GLDRUBF', direction: 'long', lots: 1,
      entryPrice: 120, entryFee: 0, spec: feeCharged, openedAtTime: 3 });
    const combined: PositionRecord[] = [partlyClosed, second];
    const summary = calculateWeightedAveragePosition(combined, feeCharged, 115)!;
    expect(summary.averageBreakEvenPrice).not.toBeNull();
    const pnlPositions = combined.map(p => ({ lots: p.openLots, entryPrice: p.avgEntryPrice, direction: p.direction,
      pointValue: pointValue(feeCharged), entryFee: p.remainingEntryFee, exitFeeConfig: feeCharged.fee,
      realizedPnL: p.realizedPnL }));
    expect(groupNetPnL(pnlPositions, summary.averageBreakEvenPrice!).netPnL).toBeCloseTo(0, 8);
    expect(groupNetPnL(pnlPositions, summary.executableAverageBreakEvenPrice!).netPnL).toBeGreaterThanOrEqual(-1e-8);
    const single = evaluateOpenPosition(partlyClosed, summary.averageBreakEvenPrice!, feeCharged);
    expect(single.positionBreakEvenPrice).toBeGreaterThan(100);
    expect(single.portfolioBreakEvenPrice).not.toBeCloseTo(single.positionBreakEvenPrice!, 4);
  });

  test('цена безубыточности покрывает комиссии для long и short', () => {
    for (const direction of ['long', 'short'] as const) {
      const open = position(direction, 3, 10000, 12, direction);
      const evaluated = evaluateOpenPosition(open, 10000, future);
      const atBreakEven = evaluateOpenPosition(open, evaluated.positionBreakEvenPrice!, future);
      expect(atBreakEven.netUnrealizedPnL).toBeCloseTo(0, 8);
    }
    expect(roundExecutableBreakEvenPrice(101.1, 0.5, 'long')).toBe(101.5);
    expect(roundExecutableBreakEvenPrice(101.1, 0.5, 'short')).toBe(101);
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

  test('PnL percentage always uses entry notional; margin unknown stays explicit and known GO caps separately', () => {
    const evaluated = evaluateOpenPosition(position('pct', 2, 10000, 0), 11000, future);
    const direct = evaluatePositionValuation({ lots: 2, entryPrice: 10000, currentPrice: 11000, direction: 'long',
      pointValue: 1, entryFee: 0, fee: future.fee, tickSize: future.tickSize });
    expect(evaluated.netUnrealizedPct).toBe(direct.netPct);
    const input = { deposit: 1000, riskMode: 'amount' as const, riskValue: 100, direction: 'long' as const,
      entryPrice: 10000, stopLoss: 9900, spec: future, includeCommissionInRisk: false };
    const unknown = calculateEntryPlan(input);
    expect(unknown.marginUnknown).toBe(true);
    expect(unknown.requiredMargin).toBeNull();
    expect(unknown.maxLotsByMargin).toBeNull();
    const known = calculateEntryPlan({ ...input, spec: { ...future, goPerUnit: 350 } });
    expect(known.marginUnknown).toBe(false);
    expect(known.requiredMargin).toBe(known.recommendedLots * 350);
    expect(known.maxLotsByMargin).toBe(2);
  });

  test('explicit close timestamp and ID make results deterministic; snapshot protects historical tick and fees', () => {
    const openSpec = { ...future, fee: { brokerPct: 0.1, exchangeRubPerUnit: 1 } };
    const opened = openPositionRecord({ id: 'snapshot', ticker: 'GLDRUBF', direction: 'long', lots: 2,
      entryPrice: 10000, entryFee: 0, openedAtTime: 1, spec: openSpec });
    const changedReference = { ...future, tickSize: 0.5, tickValue: 3, fee: { brokerPct: 1, exchangeRubPerUnit: 9 } };
    const first = applyPartialClose(opened, 1, 10100, changedReference, 42, 'deterministic-slice');
    const second = applyPartialClose(opened, 1, 10100, changedReference, 42, 'deterministic-slice');
    expect(first).toEqual(second);
    expect(first.closedSlice.exitFee).toBeCloseTo(615, 8);
    expect(first.closedSlice.instrumentSnapshot?.tickSize).toBe(1);
    expect(first.closedSlice.instrumentSnapshot?.tickValue).toBe(1);
    expect(first.closedSlice.closingInstrumentSnapshot?.tickSize).toBe(0.5);
    expect(first.closedSlice.closingInstrumentSnapshot?.tickValue).toBe(3);
    const recalculated = recalculateClosedSlice(first.closedSlice, { closeLots: 1, exitPrice: 10100,
      position: opened, entryFeeSlice: 0, spec: future });
    expect(recalculated.exitFee).toBe(first.closedSlice.exitFee);
    expect(recalculated.netPnL).toBe(first.closedSlice.netPnL);
    const live = evaluateOpenPosition(opened, 10100, changedReference);
    expect(live.entryNotional).toBe(20000);
    expect(live.currentNotional).toBe(121200);
    expect(live.netUnrealizedPct).toBeCloseTo((1200 - live.estExitFee) / 20000 * 100, 8);
  });

  test('strict validation refuses invalid lots, prices, tick specs and non-finite fees', () => {
    expect(() => pointValue({ ...future, tickSize: 0 })).toThrow();
    expect(() => evaluatePositionValuation({ lots: 0, entryPrice: 10, currentPrice: 11, direction: 'long', pointValue: 1,
      entryFee: 0, fee: future.fee, tickSize: 1 })).toThrow();
    expect(() => applyPartialClose(position('bad', 1, 100, 0), 1, Number.NaN, future, 1, 'bad-slice')).toThrow();
  });

  test('weighted group averages by lots times point value when instrument values differ', () => {
    const mixed = [
      { ...position('pv1', 1, 100, 0), instrumentSnapshot: { kind: 'futures' as const, lotSize: 1, tickSize: 1, tickValue: 1, fee: { brokerPct: 0, exchangeRubPerUnit: 0 } } },
      { ...position('pv2', 1, 200, 0), instrumentSnapshot: { kind: 'futures' as const, lotSize: 1, tickSize: 1, tickValue: 3, fee: { brokerPct: 0, exchangeRubPerUnit: 0 } } },
    ];
    expect(calculateWeightedAveragePosition(mixed, future, 150)?.weightedEntryPrice).toBe(175);
  });
});

test('MMU7: позиции и журнал — расчётный PnL, частичное закрытие, снимок спецификации', () => {
  const instrument=findInstrument('MMU7')!;
  const spec:InstrumentSpec={
    ticker:instrument.ticker,kind:'futures',lotSize:instrument.lotSize!,
    tickSize:instrument.tickSize!,tickValue:instrument.tickValue!,
    fee:{brokerPct:0,exchangeRubPerUnit:0},
  };
  expect(pointValue(spec)).toBe(10);
  const opened=openPositionRecord({
    id:'mmu7-open',ticker:'MMU7',direction:'short',lots:4,entryPrice:2300,
    entryFee:0,openedAtTime:1,spec,
  });
  expect(evaluateOpenPosition(opened,2290,spec).grossUnrealizedPnL).toBeCloseTo(400);
  const first=applyPartialClose(opened,2,2290,spec,2,'mmu7-close-1');
  expect(first.closedSlice.netPnL).toBeCloseTo(200);
  expect(first.position.openLots).toBe(2);
  const second=applyPartialClose(first.position,2,2310,spec,3,'mmu7-close-2');
  expect(second.closedSlice.netPnL).toBeCloseTo(-200);
  expect(second.position.openLots).toBe(0);
  expect(calculateAccountSummary(100000,[first.closedSlice,second.closedSlice]).cashBalance).toBeCloseTo(100000);
});
