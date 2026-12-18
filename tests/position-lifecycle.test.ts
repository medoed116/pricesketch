import { describe, expect, test } from 'bun:test';
import { applyPartialClose, calculateAccountSummary, openPositionRecord, recalculateClosedSlice } from '../src/position-engine/index';
import { reconcilePositionJournal } from '../src/storage/position-transactions';
import type { TradeJournalEntry } from '../src/storage/position-portfolio';

const spec = { ticker: 'TEST', kind: 'stock' as const, lotSize: 1, tickSize: 0.01, tickValue: 0.01,
  fee: { brokerPct: 8, exchangeRubPerUnit: 2 } };

describe('position lifecycle integration', () => {
  test('open 10, close 4+6, edit 4→2, delete a close and restore quantity/fees/balance', () => {
    const opened = openPositionRecord({ id: 'p', ticker: 'TEST', direction: 'long', lots: 10, entryPrice: 100,
      entryFee: 100, brokerEntryFee: 80, exchangeEntryFee: 20, openedAtTime: 1, spec });
    const first = applyPartialClose(opened, 4, 101, spec, 2, 'a').closedSlice;
    const fixedFirst: TradeJournalEntry = { ...first, ticker: 'TEST' };
    expect(fixedFirst.brokerEntryFeeSlice).toBe(32);
    expect(fixedFirst.exchangeEntryFeeSlice).toBe(8);
    const edit = recalculateClosedSlice(fixedFirst, { closeLots: 2, exitPrice: 101, position: opened,
      entryFeeSlice: 20, brokerEntryFeeSlice: 16, exchangeEntryFeeSlice: 4, spec });
    const edited: TradeJournalEntry = { ...fixedFirst, closeLots: 2, entryFeeSlice: edit.entryFeeSlice,
      brokerEntryFeeSlice: edit.brokerEntryFeeSlice, exchangeEntryFeeSlice: edit.exchangeEntryFeeSlice,
      grossPnL: edit.grossPnL, exitFee: edit.exitFee, netPnL: edit.netPnL };
    const afterEdit = reconcilePositionJournal(opened, [edited]);
    expect(afterEdit.openLots).toBe(8);
    expect(afterEdit.remainingBrokerEntryFee).toBe(64);
    expect(afterEdit.remainingExchangeEntryFee).toBe(16);
    const secondResult = applyPartialClose(afterEdit, 6, 102, spec, 3, 'b');
    const second: TradeJournalEntry = { ...secondResult.closedSlice, ticker: 'TEST' };
    const closed = reconcilePositionJournal(opened, [edited, second]);
    expect(closed.openLots).toBe(2);
    expect(closed.remainingBrokerEntryFee).toBe(16);
    expect(closed.remainingExchangeEntryFee).toBe(4);
    const cash = calculateAccountSummary(10000, [edited, second]).cashBalance;
    const afterDelete = reconcilePositionJournal(opened, [edited]);
    expect(afterDelete.openLots).toBe(8);
    expect(afterDelete.remainingBrokerEntryFee).toBe(64);
    expect(afterDelete.remainingExchangeEntryFee).toBe(16);
    expect(calculateAccountSummary(10000, [edited]).cashBalance).toBeCloseTo(cash - second.netPnL, 8);
    const afterDeletingAll = reconcilePositionJournal(opened, []);
    expect(afterDeletingAll.openLots).toBe(10);
    expect(afterDeletingAll.remainingBrokerEntryFee).toBe(80);
    expect(afterDeletingAll.remainingExchangeEntryFee).toBe(20);
    expect(calculateAccountSummary(10000, []).cashBalance).toBe(10000);
  });

  test('short closes keep direction and entry/closing snapshots independent', () => {
    const opened = openPositionRecord({ id: 'short', ticker: 'TEST', direction: 'short', lots: 1, entryPrice: 100,
      entryFee: 10, openedAtTime: 1, spec });
    const slice = applyPartialClose(opened, 1, 90, { ...spec, fee: { brokerPct: 0, exchangeRubPerUnit: 0 } }, 2, 'short-close').closedSlice;
    const edited = recalculateClosedSlice(slice, { closeLots: 1, exitPrice: 95, position: opened,
      entryFeeSlice: slice.entryFeeSlice, spec: { ...spec, fee: { brokerPct: 90, exchangeRubPerUnit: 10 } } });
    expect(slice.direction).toBe('short');
    expect(edited.closingInstrumentSnapshot.fee).toEqual(slice.closingInstrumentSnapshot!.fee);
    expect(edited.netPnL).toBeLessThan(edited.grossPnL);
  });
});
