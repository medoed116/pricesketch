import type { HistoricalCandle } from './historical-data-audit';
import { requireAuditedOHLCV } from './historical-data-audit';
/** Подтверждение закрытия свечей на основании ДОКАЗАННОГО интервала [start,end).
 * Интервалы должны поступать из проверенного торгового календаря/сборщика.
 * Для D/W/M без авторитетных границ применять нельзя.
 */
export interface VerifiedCandleInterval {
  readonly start: number;
  readonly endExclusive: number;
}
export interface ClosureAudit {
  readonly verifiedClosedThrough: number;
  readonly candleCount: number;
}
export function verifyClosedCandleIntervals(
  candles: readonly HistoricalCandle[],
  intervals: readonly VerifiedCandleInterval[],
  observationTime: number,
): ClosureAudit {
  requireAuditedOHLCV(candles);
  if(!Number.isSafeInteger(observationTime) || intervals.length!==candles.length)
    throw new RangeError('Отсутствует доказательство закрытия для каждой свечи');
  let lastEnd=-Infinity;
  for(let i=0;i<candles.length;i++){
    const interval=intervals[i],c=candles[i];
    if(!Number.isSafeInteger(interval.start) || !Number.isSafeInteger(interval.endExclusive)
      || interval.endExclusive<=interval.start || interval.start!==c.time
      || interval.start<lastEnd || interval.endExclusive>observationTime)
      throw new RangeError('Свеча не подтверждена закрытым торговым интервалом');
    lastEnd=interval.endExclusive;
  }
  return {verifiedClosedThrough:candles[candles.length-1].time,candleCount:candles.length};
}
