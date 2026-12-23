import type { Instrument, Timeframe } from '../data/instruments';
import type { VerifiedCandleInterval } from './verified-closure';
import type { SearchBenchmarkConfig } from './search-benchmark';
import { loadGorynychPublishedPages } from './market-history-loader';
import { assemblePublishedHistory } from './published-history';
import { researchFromPublishedPages } from './published-research';
/** Read-only запуск на опубликованной истории PriceSketch.
 * Доказательства интервалов передаются извне: этот модуль не объявляет
 * торговый календарь MOEX проверенным по одному только названию.
 */
export interface GorynychLiveResearchInput {
 readonly instrument:Instrument;
 readonly timeframe:Timeframe;
 readonly observationTime:number;
 readonly atrPeriod:number;
 readonly search:SearchBenchmarkConfig;
 readonly calendarId:string;
 readonly resolveVerifiedIntervals:(candles:ReadonlyArray<{time:number;index:number}>)=>Promise<readonly VerifiedCandleInterval[]>;
 readonly signal?:AbortSignal;
}
export async function runGorynychOnPublishedMarket(input:GorynychLiveResearchInput){
 const pages=await loadGorynychPublishedPages(input.instrument,input.timeframe,input.signal);
 const history=assemblePublishedHistory(pages);
 const intervals=await input.resolveVerifiedIntervals(history.candles);
 if(input.signal?.aborted) throw new DOMException('Исследование отменено','AbortError');
 return researchFromPublishedPages({
  pages,verifiedIntervals:intervals,observationTime:input.observationTime,
  sourceId:`PriceSketch:published:${input.instrument.ticker}:${input.timeframe}:v${history.version}`,
  calendarId:input.calendarId,timeframe:input.timeframe,
  atrPeriod:input.atrPeriod,search:input.search,
 });
}
