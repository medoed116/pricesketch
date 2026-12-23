import type { HistoricalCandle } from './historical-data-audit';
import { requireAuditedOHLCV } from './historical-data-audit';
import { verifyClosedCandleIntervals } from './verified-closure';
import type { VerifiedCandleInterval } from './verified-closure';
/** Только для внутридневных свечей, у которых внешним источником доказаны
 * start и endExclusive. Не выводим конец из фиксированного количества секунд:
 * биржевые перерывы и особые сессии требуют отдельного календаря.
 */
export interface CalendarVerifiedSnapshot {
  readonly candles: readonly HistoricalCandle[];
  readonly intervals: readonly VerifiedCandleInterval[];
  readonly observationTime: number;
  readonly sourceId: string;
  readonly calendarId: string;
}
export interface SealedResearchSnapshot {
  readonly candles: readonly HistoricalCandle[];
  readonly sourceId: string;
  readonly calendarId: string;
  readonly observationTime: number;
  readonly verifiedClosedThrough: number;
}
export function sealCalendarVerifiedSnapshot(input: CalendarVerifiedSnapshot): SealedResearchSnapshot {
  if(!input.sourceId.trim() || !input.calendarId.trim())
    throw new RangeError('Нет источника данных или идентификатора календаря');
  requireAuditedOHLCV(input.candles);
  const closure=verifyClosedCandleIntervals(input.candles,input.intervals,input.observationTime);
  const candles=input.candles.map(c=>Object.freeze({...c}));
  return Object.freeze({candles:Object.freeze(candles),sourceId:input.sourceId,
    calendarId:input.calendarId,observationTime:input.observationTime,
    verifiedClosedThrough:closure.verifiedClosedThrough});
}
