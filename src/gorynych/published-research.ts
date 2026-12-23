import type { MarketPage } from '../data/market';
import type { VerifiedCandleInterval } from './verified-closure';
import { assemblePublishedHistory } from './published-history';
import { runGorynychResearchPipeline } from './research-pipeline';
import type { SearchBenchmarkConfig } from './search-benchmark';
/** Read-only исследование уже загруженных страниц опубликованного снимка.
 * Интервалы НЕ выводятся из timeframe: их предоставляет проверенный календарь.
 * Это исключает выдуманные границы H3/H4 и дневных свечей.
 */
export interface PublishedResearchInput {
 readonly pages: readonly MarketPage[];
 readonly verifiedIntervals: readonly VerifiedCandleInterval[];
 readonly observationTime: number;
 readonly sourceId: string;
 readonly calendarId: string;
 readonly timeframe: string;
 readonly atrPeriod: number;
 readonly search: SearchBenchmarkConfig;
}
export function researchFromPublishedPages(input:PublishedResearchInput) {
 const history=assemblePublishedHistory(input.pages);
 const publicationTime=Math.floor(Date.parse(history.updatedAt)/1000);
 if(!Number.isSafeInteger(input.observationTime) || input.observationTime>publicationTime)
  throw new RangeError('Момент наблюдения позднее публикации снимка: закрытие свечей не доказано');
 const result=runGorynychResearchPipeline({
  candles:history.candles,intervals:input.verifiedIntervals,
  observationTime:input.observationTime,sourceId:input.sourceId,
  calendarId:input.calendarId,timeframe:input.timeframe,
  atrPeriod:input.atrPeriod,search:input.search,
 });
 return {dataVersion:history.version,updatedAt:history.updatedAt,...result};
}
