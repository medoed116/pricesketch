import { describe, expect, test } from 'bun:test';
import {
  loadPositionPortfolio, positionStorageKeys, savePositionPortfolio, validatePositionPortfolioIntegrity,
  type StorageLike,
} from '../src/storage/position-portfolio';
import { applyPartialClose, openPositionRecord } from '../src/position-engine/index';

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
  });

  test('writes all buckets and restores old values if a write fails', () => {
    const storage = new MemoryStorage();
    storage.values.set(positionStorageKeys.settings, 'old-settings');
    storage.values.set(positionStorageKeys.positions, 'old-positions');
    storage.values.set(positionStorageKeys.journal, 'old-journal');
    const original = new Map(storage.values);
    storage.failAt = positionStorageKeys.journal;
    expect(savePositionPortfolio(loadPositionPortfolio(new MemoryStorage()), storage)).toBe(false);
    expect(storage.values).toEqual(original);
    storage.failAt = undefined;
    expect(savePositionPortfolio(loadPositionPortfolio(new MemoryStorage()), storage)).toBe(true);
    expect(JSON.parse(storage.getItem(positionStorageKeys.settings)!).schemaVersion).toBe(1);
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
});
