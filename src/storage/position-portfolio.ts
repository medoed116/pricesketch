import { aggregateClosedSlices, pointValue } from '../position-engine/index';
import type { ClosedSliceRecord, FeeConfig, InstrumentSnapshot, InstrumentSpec, PositionRecord } from '../position-engine/index';

export const positionStorageKeys = {
  settings: 'pricesketch.position-calc.v1',
  positions: 'pricesketch.open-positions.v1',
  journal: 'pricesketch.trade-journal.v1',
} as const;
const transactionKey = 'pricesketch.position-portfolio.txn.v1';

export interface PositionSettings {
  initialDeposit: number;
  riskMode: 'percent' | 'amount';
  riskValue: number;
  includeCommissionInRisk: boolean;
  badgeAnchor: 'left' | 'center' | 'right';
  autoFollow: boolean;
  followOffsetBars: number;
  showAverageEntryLine: boolean;
  instrumentSpecs: Record<string, InstrumentSpec>;
  latestPrices: Record<string, { price: number; time: number }>;
}

export type TradeJournalEntry = ClosedSliceRecord & { drawingId?: string };
export interface PositionPortfolioState {
  settings: PositionSettings;
  positions: PositionRecord[];
  journal: TradeJournalEntry[];
  storageWarning: boolean;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const defaultPositionSettings = (): PositionSettings => ({
  initialDeposit: 0,
  riskMode: 'percent',
  riskValue: 1,
  includeCommissionInRisk: true,
  badgeAnchor: 'right',
  autoFollow: false,
  followOffsetBars: 0,
  showAverageEntryLine: true,
  instrumentSpecs: {},
  latestPrices: {},
});

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function finite(value: unknown, min = -Infinity): value is number { return typeof value === 'number' && Number.isFinite(value) && value >= min; }
function integer(value: unknown): value is number { return typeof value === 'number' && Number.isSafeInteger(value); }
function fee(value: unknown): value is FeeConfig {
  return object(value) && finite(value.brokerPct, 0) && value.brokerPct < 100 && finite(value.exchangeRubPerUnit, 0);
}
function snapshot(value: unknown): value is InstrumentSnapshot {
  if (!object(value) || (value.kind !== 'stock' && value.kind !== 'futures') || !finite(value.lotSize, Number.MIN_VALUE)
    || !finite(value.tickSize, Number.MIN_VALUE) || !finite(value.tickValue, 0) || !fee(value.fee)) return false;
  return (value.kind === 'stock' || value.tickValue > 0)
    && (value.goPerUnit === undefined || finite(value.goPerUnit, Number.MIN_VALUE));
}
function instrumentSpec(value: unknown): value is InstrumentSpec {
  return object(value) && typeof value.ticker === 'string' && value.ticker.length > 0 && snapshot(value);
}
function validPosition(value: unknown): value is PositionRecord {
  if (!object(value) || typeof value.id !== 'string' || !value.id || typeof value.ticker !== 'string' || !value.ticker
    || (value.direction !== 'long' && value.direction !== 'short') || !integer(value.openLots) || value.openLots < 0
    || !integer(value.initialLots) || value.initialLots <= 0 || value.openLots > value.initialLots
    || !finite(value.avgEntryPrice, Number.MIN_VALUE) || !finite(value.remainingEntryFee, 0)
    || !finite(value.realizedPnL) || !finite(value.realizedFees, 0) || !finite(value.openedAtTime, 0)
    || (value.status !== undefined && value.status !== 'open' && value.status !== 'closed')
    || (value.autoFollow !== undefined && typeof value.autoFollow !== 'boolean')
    || (value.followOffsetBars !== undefined && (!integer(value.followOffsetBars) || value.followOffsetBars < 0))
    || (value.initialEntryFee !== undefined && !finite(value.initialEntryFee, 0))
    || (value.initialBrokerEntryFee !== undefined && !finite(value.initialBrokerEntryFee, 0))
    || (value.initialExchangeEntryFee !== undefined && !finite(value.initialExchangeEntryFee, 0))
    || (value.remainingBrokerEntryFee !== undefined && !finite(value.remainingBrokerEntryFee, 0))
    || (value.remainingExchangeEntryFee !== undefined && !finite(value.remainingExchangeEntryFee, 0))
    || (value.stopLossPrice !== undefined && !finite(value.stopLossPrice, Number.MIN_VALUE))
    || (value.takeProfitPrice !== undefined && !finite(value.takeProfitPrice, Number.MIN_VALUE))
    || (value.entryRiskRub !== undefined && !finite(value.entryRiskRub, 0))
    || (value.instrumentSnapshot !== undefined && !snapshot(value.instrumentSnapshot))) return false;
  if (value.drawingSyncStatus !== undefined && !['pending', 'synced', 'error'].includes(String(value.drawingSyncStatus))) return false;
  return true;
}
function validJournal(value: unknown): value is TradeJournalEntry {
  return object(value) && typeof value.id === 'string' && !!value.id && typeof value.positionId === 'string' && !!value.positionId
    && typeof value.ticker === 'string' && !!value.ticker && (value.direction === 'long' || value.direction === 'short')
    && integer(value.closeLots) && value.closeLots > 0 && finite(value.exitPrice, Number.MIN_VALUE)
    && finite(value.closedAtTime, 0) && finite(value.entryFeeSlice, 0) && finite(value.exitFee, 0)
    && finite(value.grossPnL) && finite(value.netPnL)
    && (value.entryPrice === undefined || finite(value.entryPrice, Number.MIN_VALUE))
    && (value.positionInitialLots === undefined || (integer(value.positionInitialLots) && value.positionInitialLots > 0))
    && (value.positionInitialEntryFee === undefined || finite(value.positionInitialEntryFee, 0))
    && (value.positionInitialBrokerEntryFee === undefined || finite(value.positionInitialBrokerEntryFee, 0))
    && (value.positionInitialExchangeEntryFee === undefined || finite(value.positionInitialExchangeEntryFee, 0))
    && (value.brokerEntryFeeSlice === undefined || finite(value.brokerEntryFeeSlice, 0))
    && (value.exchangeEntryFeeSlice === undefined || finite(value.exchangeEntryFeeSlice, 0))
    && (value.brokerExitFee === undefined || finite(value.brokerExitFee, 0))
    && (value.exchangeExitFee === undefined || finite(value.exchangeExitFee, 0))
    && (value.instrumentSnapshot === undefined || snapshot(value.instrumentSnapshot))
    && (value.closingInstrumentSnapshot === undefined || snapshot(value.closingInstrumentSnapshot))
    && (value.drawingId === undefined || typeof value.drawingId === 'string')
    && (value.drawingSyncStatus === undefined || ['pending', 'synced', 'error'].includes(String(value.drawingSyncStatus)));
}
function defaultOnError<T>(read: () => T, fallback: T): { value: T; invalid: boolean } {
  try { return { value: read(), invalid: false }; } catch { return { value: fallback, invalid: true }; }
}
function parseBucket<T>(storage: StorageLike, key: string, validate: (value: unknown) => value is T, fallback: T): { value: T; invalid: boolean } {
  const raw = storage.getItem(key);
  if (raw === null) return { value: fallback, invalid: false };
  const parsed: unknown = JSON.parse(raw);
  if (!object(parsed) || parsed.schemaVersion !== 1 || !validate(parsed.data)) return { value: fallback, invalid: true };
  return { value: parsed.data, invalid: false };
}
function validSettings(value: unknown): value is PositionSettings {
  if (!object(value) || !finite(value.initialDeposit, 0) || (value.riskMode !== 'percent' && value.riskMode !== 'amount')
    || !finite(value.riskValue, 0) || typeof value.includeCommissionInRisk !== 'boolean'
    || !['left', 'center', 'right'].includes(String(value.badgeAnchor)) || typeof value.autoFollow !== 'boolean'
    || !integer(value.followOffsetBars) || value.followOffsetBars < 0
    || typeof value.showAverageEntryLine !== 'boolean' || !object(value.instrumentSpecs) || !object(value.latestPrices)) return false;
  for (const [ticker, spec] of Object.entries(value.instrumentSpecs)) {
    if (!ticker || !instrumentSpec(spec) || spec.ticker !== ticker) return false;
    try { pointValue(spec); } catch { return false; }
  }
  for (const [ticker, quote] of Object.entries(value.latestPrices)) {
    if (!ticker || !object(quote) || !finite(quote.price, Number.MIN_VALUE) || !finite(quote.time, 0)) return false;
  }
  return true;
}
const validPositionList = (value: unknown): value is PositionRecord[] => Array.isArray(value) && value.every(validPosition);
const validJournalList = (value: unknown): value is TradeJournalEntry[] => Array.isArray(value) && value.every(validJournal);

export function validatePositionPortfolioIntegrity(positions: readonly PositionRecord[], journal: readonly TradeJournalEntry[]): boolean {
  const positionIds = new Set<string>(), sliceIds = new Set<string>();
  for (const position of positions) {
    if (positionIds.has(position.id)) return false;
    positionIds.add(position.id);
  }
  const grouped = new Map<string, TradeJournalEntry[]>();
  for (const slice of journal) {
    if (sliceIds.has(slice.id)) return false;
    sliceIds.add(slice.id);
    if (slice.brokerEntryFeeSlice !== undefined && slice.exchangeEntryFeeSlice !== undefined
      && Math.abs(slice.brokerEntryFeeSlice + slice.exchangeEntryFeeSlice - slice.entryFeeSlice) > 1e-6) return false;
    const list = grouped.get(slice.positionId) ?? [];
    list.push(slice); grouped.set(slice.positionId, list);
  }
  for (const position of positions) {
    const slices = grouped.get(position.id) ?? [];
    const totals = aggregateClosedSlices(slices);
    if (totals.closeLots > position.initialLots || position.openLots !== position.initialLots - totals.closeLots
      || Math.abs(position.realizedPnL - totals.netPnL) > 1e-6
      || (position.initialEntryFee !== undefined && Math.abs(position.remainingEntryFee + totals.entryFeeSlice - position.initialEntryFee) > 1e-6)) return false;
  }
  return true;
}

export function loadPositionPortfolio(storage: StorageLike): PositionPortfolioState {
  let interrupted = false;
  try {
    const pending = storage.getItem(transactionKey);
    if (pending) {
      const rollback: unknown = JSON.parse(pending);
      if (object(rollback) && object(rollback.previous)) {
        for (const key of Object.values(positionStorageKeys)) {
          const value = rollback.previous[key];
          if (value === null) storage.removeItem(key);
          else if (typeof value === 'string') storage.setItem(key, value);
        }
      }
      storage.removeItem(transactionKey);
      interrupted = true;
    }
  } catch { interrupted = true; }
  const defaults = defaultPositionSettings();
  const settings = defaultOnError(() => parseBucket(storage, positionStorageKeys.settings, validSettings, defaults), { value: defaults, invalid: true });
  const positions = defaultOnError(() => parseBucket(storage, positionStorageKeys.positions, validPositionList, []), { value: [], invalid: true });
  const journal = defaultOnError(() => parseBucket(storage, positionStorageKeys.journal, validJournalList, []), { value: [], invalid: true });
  return {
    settings: settings.value.value,
    positions: positions.value.value,
    journal: journal.value.value,
    storageWarning: interrupted || settings.invalid || settings.value.invalid || positions.invalid || positions.value.invalid || journal.invalid || journal.value.invalid
      || !validatePositionPortfolioIntegrity(positions.value.value, journal.value.value),
  };
}

/** Записывает три bucket как одну логическую транзакцию и откатывает предыдущие значения при ошибке LocalStorage. */
export function savePositionPortfolio(state: PositionPortfolioState, storage: StorageLike): boolean {
  if (!validatePositionPortfolioIntegrity(state.positions, state.journal)) return false;
  const previous = new Map<string, string | null>();
  try {
    previous.set(positionStorageKeys.settings, storage.getItem(positionStorageKeys.settings));
    previous.set(positionStorageKeys.positions, storage.getItem(positionStorageKeys.positions));
    previous.set(positionStorageKeys.journal, storage.getItem(positionStorageKeys.journal));
    storage.setItem(transactionKey, JSON.stringify({ previous: Object.fromEntries(previous) }));
    storage.setItem(positionStorageKeys.settings, JSON.stringify({ schemaVersion: 1, data: state.settings }));
    storage.setItem(positionStorageKeys.positions, JSON.stringify({ schemaVersion: 1, data: state.positions }));
    storage.setItem(positionStorageKeys.journal, JSON.stringify({ schemaVersion: 1, data: state.journal }));
    storage.removeItem(transactionKey);
    return true;
  } catch {
    for (const [key, value] of previous) {
      try { if (value === null) storage.removeItem(key); else storage.setItem(key, value); } catch { /* Сохраняем максимально возможный прежний снимок. */ }
    }
    try { storage.removeItem(transactionKey); } catch { /* При сбое маркер восстановит предыдущий снимок при следующей загрузке. */ }
    return false;
  }
}
