import { requireAuditedOHLCV } from './historical-data-audit';
import { causalWilderATR } from './causal-atr';
import type { HistoricalCandle } from './historical-data-audit';
import { benchmarkSearchMethods } from './search-benchmark';
import type { SearchBenchmarkConfig, SearchBenchmarkResult } from './search-benchmark';
import type { ATRBar } from './atr-adaptive';
/** Чистый read-only адаптер. Ни сеть, ни storage, ни торговый календарь не изменяются.
 * ATR предоставляется вызывающей стороной только из причинно рассчитанного ряда.
 */
export interface ResearchSnapshot {
  readonly candles: readonly HistoricalCandle[];
  readonly atr: readonly (number | null)[];
  /** Время фактического закрытия каждой свечи. Не равно времени её открытия. */
  readonly closedAt?: readonly number[];
  readonly sourceId: string;
  readonly timeframe: string;
}
export interface ResearchRun {
  readonly sourceId: string;
  readonly timeframe: string;
  readonly candleCount: number;
  readonly benchmark: SearchBenchmarkResult;
}
export function runGorynychResearch(
  snapshot: ResearchSnapshot, config: SearchBenchmarkConfig,
): ResearchRun {
  if(!snapshot.sourceId.trim() || !snapshot.timeframe.trim())
    throw new RangeError('Не указан источник или таймфрейм');
  const candles=requireAuditedOHLCV(snapshot.candles);
  if(snapshot.atr.length!==candles.length) throw new RangeError('ATR не совпадает с историей');
  if(snapshot.closedAt && (snapshot.closedAt.length!==candles.length ||
    snapshot.closedAt.some((t,i)=>!Number.isSafeInteger(t) || t<=candles[i].time)))
    throw new RangeError('Некорректные моменты закрытия свечей');
  const bars:ATRBar[]=candles.map((c,i)=>{
    const atr=snapshot.atr[i];
    if(atr!==null && (!Number.isFinite(atr) || atr<=0))
      throw new RangeError('Некорректное значение ATR');
    return {index:c.index,high:c.high,low:c.low,closed:true,availableAt:snapshot.closedAt?.[i] ?? c.time,atr};
  });
  return {sourceId:snapshot.sourceId,timeframe:snapshot.timeframe,
    candleCount:candles.length,benchmark:benchmarkSearchMethods(bars,config)};
}

/** Безопасный исследовательский вход: ATR вычисляется локально из OHLCV,
 * а не принимается как недоказанный внешний ряд.
 */
export function runGorynychResearchWithCausalATR(
  snapshot: Omit<ResearchSnapshot,'atr'>,
  config: SearchBenchmarkConfig,
  atrPeriod: number,
): ResearchRun {
  const atr=causalWilderATR(snapshot.candles,atrPeriod);
  return runGorynychResearch({...snapshot,atr},config);
}
