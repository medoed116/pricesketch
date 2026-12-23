import type { MarketPage } from '../data/market';
import type { HistoricalCandle } from './historical-data-audit';
import { requireAuditedOHLCV } from './historical-data-audit';
/** Строгая сборка уже загруженных страниц PriceSketch. Никаких запросов,
 * изменений хранилища или допущений о пропущенных торговых интервалах.
 */
export interface HistoricalPages {
  readonly version: number;
  readonly updatedAt: string;
  readonly candles: readonly HistoricalCandle[];
}
/** ВАЖНО: page.closed не доказывает закрытие каждой свечи. Для строгого
 * исследования вызывающий обязан передать verifiedClosedThrough, установленный
 * независимой проверкой календаря/интервала. Без него результат — только
 * техническая сборка, НЕ доказательство завершённости истории. */
export function assemblePublishedHistory(pages: readonly MarketPage[], verifiedClosedThrough?: number): HistoricalPages {
  if(!pages.length) throw new RangeError('Нет страниц истории');
  const version=pages[0].dataVersion;
  const updatedAt=pages[0].updatedAt;
  const expectedPages=pages[0].pages;
  if(!Number.isSafeInteger(version) || version<1 || !Number.isSafeInteger(expectedPages)
    || expectedPages<1 || !Number.isFinite(Date.parse(updatedAt)))
    throw new RangeError('Некорректная версия снимка');
  // Набор страниц должен быть полным; иначе выборка не является доказуемо полной.
  if(pages.length!==expectedPages) throw new RangeError('Неполный набор страниц истории');
  if(verifiedClosedThrough!==undefined && (!Number.isSafeInteger(verifiedClosedThrough) || verifiedClosedThrough<0))
    throw new RangeError('Некорректная граница закрытых свечей');
  const times=new Set<number>();
  const candles:HistoricalCandle[]=[];
  for(const page of pages){
    if(page.dataVersion!==version || page.updatedAt!==updatedAt || page.pages!==expectedPages
      || !Array.isArray(page.candles) || !page.candles.length)
      throw new RangeError('Несогласованные страницы снимка');
    for(const candle of page.candles){
      if(verifiedClosedThrough!==undefined && candle.time>=verifiedClosedThrough)
        throw new RangeError('История содержит свечу без подтверждённого закрытия');
      if(times.has(candle.time)) throw new RangeError('Дублирующаяся свеча между страницами');
      times.add(candle.time);
      candles.push({index:candles.length,time:candle.time,open:candle.open,high:candle.high,
        low:candle.low,close:candle.close,volume:candle.volume,closed:true});
    }
  }
  requireAuditedOHLCV(candles);
  return {version,updatedAt,candles};
}
