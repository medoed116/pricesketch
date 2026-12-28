import { describe, expect, test } from 'bun:test';
import {
  exportPositionBackup, loadPositionPortfolio, positionStorageKeys, restorePositionBackup, savePositionPortfolio, validatePositionBackup, validatePositionPortfolioIntegrity,
  type StorageLike,
} from '../src/storage/position-portfolio';
import { applyPartialClose, openPositionRecord } from '../src/position-engine/index';
import { reconcilePositionJournal, retimeJournalEntry, validateCloseTimestamp } from '../src/storage/position-transactions';

class MemoryStorage implements StorageLike {
  values = new Map<string, string>();
  failAt?: string;
  getItem(key: string): string | null { return this.values.get(key) ?? null; }
  setItem(key: string, value: string): void {
    if (key === this.failAt) throw new Error('quota exceeded');
    this.values.set(key, value);
  }
  removeItem(key: string): void { this.values.delete(key); }
}

describe('position portfolio storage', () => {
  test('uses safe defaults for missing buckets', () => {
    const state = loadPositionPortfolio(new MemoryStorage());
    expect(state.storageWarning).toBe(false);
    expect(state.settings.initialDeposit).toBe(0);
    expect(state.settings.defaultFeeConfig).toEqual({ brokerPct: 0.1, exchangeRubPerUnit: 2 });
    expect(state.positions).toEqual([]);
    expect(state.journal).toEqual([]);
  });

  test('rejects wrong versions and malformed buckets without partially trusting them', () => {
    const storage = new MemoryStorage();
    storage.values.set(positionStorageKeys.settings, JSON.stringify({ schemaVersion: 9, data: { initialDeposit: 5000 } }));
    storage.values.set(positionStorageKeys.positions, '{broken');
    const state = loadPositionPortfolio(storage);
    expect(state.storageWarning).toBe(true);
    expect(state.settings.initialDeposit).toBe(0);
    expect(state.positions).toEqual([]);
    expect(savePositionPortfolio(state, storage)).toBe(false);
  });

  test('writes all buckets and restores old values if a write fails', () => {
    const storage = new MemoryStorage();
    storage.values.set(positionStorageKeys.settings, 'old-settings');
    storage.values.set(positionStorageKeys.positions, 'old-positions');
    storage.values.set(positionStorageKeys.journal, 'old-journal');
    const original = new Map(storage.values);
    const setItem = storage.setItem.bind(storage);
    let failOnce = true;
    storage.setItem = (key, value) => {
      if (key === positionStorageKeys.journal && failOnce) { failOnce = false; throw new Error('quota exceeded'); }
      setItem(key, value);
    };
    expect(savePositionPortfolio(loadPositionPortfolio(new MemoryStorage()), storage)).toBe(false);
    expect(storage.values).toEqual(original);
    storage.failAt = undefined;
    expect(savePositionPortfolio(loadPositionPortfolio(new MemoryStorage()), storage)).toBe(true);
    expect(JSON.parse(storage.getItem(positionStorageKeys.settings)!).schemaVersion).toBe(1);
  });

  test('keeps an interrupted-write marker when restoring previous buckets fails', () => {
    const storage = new MemoryStorage();
    const markerKey = 'pricesketch.position-portfolio.txn.v1';
    storage.values.set(markerKey, JSON.stringify({ previous: {
      [positionStorageKeys.settings]: null, [positionStorageKeys.positions]: 'old-positions', [positionStorageKeys.journal]: null,
    } }));
    storage.values.set(positionStorageKeys.positions, 'partially-written');
    storage.failAt = positionStorageKeys.positions;
    const recovered = loadPositionPortfolio(storage);
    expect(recovered.storageWarning).toBe(true);
    expect(storage.values.has(markerKey)).toBe(true);
    expect(savePositionPortfolio(recovered, storage)).toBe(false);
  });

  test('save does not clear rollback marker when its compensating restore fails', () => {
    const storage = new MemoryStorage();
    const markerKey = 'pricesketch.position-portfolio.txn.v1';
    storage.values.set(positionStorageKeys.journal, 'previous-journal');
    storage.failAt = positionStorageKeys.journal;
    expect(savePositionPortfolio(loadPositionPortfolio(new MemoryStorage()), storage)).toBe(false);
    expect(storage.values.has(markerKey)).toBe(true);
  });

  test('checks quantity, realized PnL and commission invariants across position and journal', () => {
    const spec = { ticker: 'TEST', kind: 'stock' as const, lotSize: 1, tickSize: 0.01, tickValue: 0.01,
      fee: { brokerPct: 0, exchangeRubPerUnit: 0 } };
    const opened = openPositionRecord({ id: 'p', ticker: 'TEST', direction: 'long', lots: 10, entryPrice: 100,
      entryFee: 0, openedAtTime: 1, spec, brokerEntryFee: 0, exchangeEntryFee: 0 });
    const closed = applyPartialClose(opened, 4, 110, spec, 2, 's');
    expect(validatePositionPortfolioIntegrity([closed.position], [{ ...closed.closedSlice, ticker: 'TEST' }])).toBe(true);
    expect(validatePositionPortfolioIntegrity([{ ...closed.position, openLots: 7 }], [{ ...closed.closedSlice, ticker: 'TEST' }])).toBe(false);
    expect(validatePositionPortfolioIntegrity([closed.position, closed.position], [{ ...closed.closedSlice, ticker: 'TEST' }])).toBe(false);
  });

  test('journal edits restore broker and exchange fee components from entry totals', () => {
    const position = { id: 'fee-p', ticker: 'TEST', direction: 'long' as const, openLots: 6, initialLots: 10,
      avgEntryPrice: 100, remainingEntryFee: 100, initialEntryFee: 100,
      remainingBrokerEntryFee: 80, initialBrokerEntryFee: 80, remainingExchangeEntryFee: 20, initialExchangeEntryFee: 20,
      realizedPnL: 0, realizedFees: 0, openedAtTime: 1, status: 'open' as const };
    const slice = { id: 'fee-s', positionId: position.id, ticker: 'TEST', direction: 'long' as const, closeLots: 4,
      exitPrice: 101, closedAtTime: 2, entryFeeSlice: 40, brokerEntryFeeSlice: 32, exchangeEntryFeeSlice: 8,
      exitFee: 0, grossPnL: 4, netPnL: -36 };
    const edited = reconcilePositionJournal(position, [{ ...slice, closeLots: 2, entryFeeSlice: 20,
      brokerEntryFeeSlice: 16, exchangeEntryFeeSlice: 4, grossPnL: 2, netPnL: -18 }]);
    expect(edited.remainingBrokerEntryFee).toBe(64);
    expect(edited.remainingExchangeEntryFee).toBe(16);
    expect(edited.openLots).toBe(8);
    const restored = reconcilePositionJournal(position, []);
    expect(restored.remainingBrokerEntryFee).toBe(80);
    expect(restored.remainingExchangeEntryFee).toBe(20);
    expect(restored.openLots).toBe(10);
  });

  test('journal visibility metadata round-trips without changing financial fields', () => {
    const spec = { ticker: 'TEST', kind: 'stock' as const, lotSize: 1, tickSize: 0.01, tickValue: 0.01,
      fee: { brokerPct: 0, exchangeRubPerUnit: 0 } };
    const opened = openPositionRecord({ id: 'visibility-p', ticker: 'TEST', direction: 'long', lots: 2,
      entryPrice: 100, entryFee: 0, openedAtTime: 1, spec, brokerEntryFee: 0, exchangeEntryFee: 0 });
    const closed = applyPartialClose(opened, 1, 110, spec, 2, 'visibility-s');
    const entry = { ...closed.closedSlice, ticker: 'TEST', drawingVisibility: 'hidden' as const,
      drawingSyncStatus: 'synced' as const, drawingId: 'financial-slice:visibility-s' };
    const storage = new MemoryStorage();
    const initial = loadPositionPortfolio(storage);
    expect(savePositionPortfolio({ ...initial, positions: [closed.position], journal: [entry] }, storage)).toBe(true);
    const restored = loadPositionPortfolio(storage).journal[0]!;
    expect(restored.drawingVisibility).toBe('hidden');
    expect(restored.drawingSyncStatus).toBe('synced');
    expect(restored.netPnL).toBe(entry.netPnL);
    expect(restored.closeLots).toBe(entry.closeLots);
  });

  test('backup buckets round-trip and a failed restore reports failure without claiming success', () => {
    const source = new MemoryStorage();
    const defaults = loadPositionPortfolio(source);
    expect(savePositionPortfolio({ ...defaults, settings: { ...defaults.settings, initialDeposit: 12345 } }, source)).toBe(true);
    const backup = exportPositionBackup(source);
    expect(validatePositionBackup(backup)).toBe(true);
    const target = new MemoryStorage();
    expect(restorePositionBackup(backup, target)).toBe(true);
    expect(loadPositionPortfolio(target).settings.initialDeposit).toBe(12345);
    target.failAt = positionStorageKeys.positions;
    expect(restorePositionBackup({ ...backup, [positionStorageKeys.settings]: null }, target)).toBe(false);
  });
});


describe('Фактическое время закрытия', () => {
  test('историческое закрытие и правка даты сохраняют финансовый результат и backup', () => {
    const spec = { ticker: 'TEST', kind: 'stock' as const, lotSize: 1, tickSize: 0.01, tickValue: 0.01, fee: { brokerPct: 0.1, exchangeRubPerUnit: 2 } };
    const opened = openPositionRecord({ id: 'time-p', ticker: 'TEST', direction: 'long', lots: 10, entryPrice: 100, entryFee: 21, brokerEntryFee: 1, exchangeEntryFee: 20, openedAtTime: 1000, spec });
    const closed = applyPartialClose(opened, 4, 110, spec, validateCloseTimestamp(2000, opened.openedAtTime, 4000), 'time-s');
    const updated = retimeJournalEntry(closed.closedSlice, 1500, opened.openedAtTime, 4000);
    expect(updated).toEqual({ ...closed.closedSlice, closedAtTime: 1500 });
    expect(closed.closedSlice.closedAtTime).toBe(2000);
    expect(validatePositionPortfolioIntegrity([closed.position], [updated])).toBe(true);
    const source = new MemoryStorage(), target = new MemoryStorage();
    expect(savePositionPortfolio({ ...loadPositionPortfolio(source), positions: [closed.position], journal: [updated] }, source)).toBe(true);
    expect(restorePositionBackup(exportPositionBackup(source), target)).toBe(true);
    expect(loadPositionPortfolio(target).journal).toEqual([updated]);
    expect(loadPositionPortfolio(target).positions).toEqual([closed.position]);
  });
  test('отклоняет будущую, нечисловую и предшествующую входу дату', () => {
    for (const value of [NaN, Infinity, 0, -1, 999, 4001]) expect(() => validateCloseTimestamp(value, 1000, 4000)).toThrow();
    expect(validateCloseTimestamp(1000, 1000, 4000)).toBe(1000);
    expect(validateCloseTimestamp(4000, 1000, 4000)).toBe(4000);
    expect(validateCloseTimestamp(500, 0, 4000)).toBe(500);
  });
});
