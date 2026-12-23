import type { HistoricalCandle } from './historical-data-audit';
import type { VerifiedCandleInterval } from './verified-closure';
import { sealCalendarVerifiedSnapshot } from './sealed-snapshot';
import { runGorynychResearchWithCausalATR } from './research-adapter';
import type { SearchBenchmarkConfig } from './search-benchmark';
import { splitConfirmedModels } from './model-split';
/** Оркестрация исследования: никаких торговых сигналов, сетевых запросов,
 * оптимизации параметров или заявлений о вероятности успеха.
 */
export interface ResearchPipelineInput {
  readonly candles: readonly HistoricalCandle[];
  readonly intervals: readonly VerifiedCandleInterval[];
  readonly observationTime: number;
  readonly sourceId: string;
  readonly calendarId: string;
  readonly timeframe: string;
  readonly atrPeriod: number;
  readonly search: SearchBenchmarkConfig;
}
export function runGorynychResearchPipeline(input: ResearchPipelineInput) {
  const snapshot=sealCalendarVerifiedSnapshot(input);
  const research=runGorynychResearchWithCausalATR({
    candles:snapshot.candles,closedAt:input.intervals.map(i=>i.endExclusive),
    sourceId:snapshot.sourceId,timeframe:input.timeframe,
  },input.search,input.atrPeriod);
  const models=research.benchmark.consensus;
  const start=snapshot.candles[0].index;
  const end=snapshot.candles[snapshot.candles.length-1].index+1;
  const split=splitConfirmedModels(models,start,end);
  return {sourceId:snapshot.sourceId,calendarId:snapshot.calendarId,
    observationTime:snapshot.observationTime,verifiedClosedThrough:snapshot.verifiedClosedThrough,
    timeframe:input.timeframe,candleCount:research.candleCount,
    benchmark:research.benchmark,split,
    tradingMetricsAvailable:false as const};
}
