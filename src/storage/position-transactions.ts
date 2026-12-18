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
