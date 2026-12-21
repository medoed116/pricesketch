import { aggregateClosedSlices, remainingEntryFee } from '../position-engine/index';
import type { PositionRecord } from '../position-engine/index';
import type { TradeJournalEntry } from './position-portfolio';

/** Возвращает состояние позиции из журнала, включая все части комиссии исходного входа. */
export function reconcilePositionJournal(position: PositionRecord, journal: readonly TradeJournalEntry[]): PositionRecord {
  const slices = journal.filter(slice => slice.positionId === position.id);
  const totals = aggregateClosedSlices(slices);
  if (totals.closeLots > position.initialLots) throw new RangeError('Journal close quantity exceeds initial position lots');
  const totalEntryFee = position.initialEntryFee ?? position.remainingEntryFee + aggregateClosedSlices(
    journal.filter(slice => slice.positionId === position.id)).entryFeeSlice;
  const totalBrokerFee = position.initialBrokerEntryFee ?? (position.remainingBrokerEntryFee ?? 0)
    + Math.max(0, totals.brokerEntryFee ?? 0);
  const totalExchangeFee = position.initialExchangeEntryFee ?? (position.remainingExchangeEntryFee ?? 0)
    + Math.max(0, totals.exchangeEntryFee ?? 0);
  const openLots = position.initialLots - totals.closeLots;
  return { ...position, openLots, status: openLots ? 'open' : 'closed',
    remainingEntryFee: remainingEntryFee(totalEntryFee, totals.entryFeeSlice),
    remainingBrokerEntryFee: remainingEntryFee(totalBrokerFee, totals.brokerEntryFee ?? 0),
    remainingExchangeEntryFee: remainingEntryFee(totalExchangeFee, totals.exchangeEntryFee ?? 0),
    realizedPnL: totals.netPnL, realizedFees: totals.entryFeeSlice + totals.exitFee };
}

/** Время фактического исполнения — UTC в секундах, независимо от часового пояса интерфейса. */
export function validateCloseTimestamp(closedAtTime: number, openedAtTime: number | undefined, now: number): number {
  if (!Number.isFinite(closedAtTime) || closedAtTime <= 0 || !Number.isFinite(now) || closedAtTime > now) {
    throw new RangeError('Укажите корректное время закрытия, не позже текущего момента.');
  }
  // Нулевой вход старого импорта означает неизвестную дату.
  if (openedAtTime !== undefined && openedAtTime > 0 && closedAtTime < openedAtTime) {
    throw new RangeError('Время закрытия не может быть раньше времени входа.');
  }
  return closedAtTime;
}

/** Исправление только времени не меняет ни одну денежную величину, объём или snapshot. */
export function retimeJournalEntry(slice: TradeJournalEntry, closedAtTime: number, openedAtTime: number | undefined, now: number): TradeJournalEntry {
  return { ...slice, closedAtTime: validateCloseTimestamp(closedAtTime, openedAtTime ?? slice.positionOpenedAtTime, now) };
}
