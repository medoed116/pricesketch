import { loadDataVersion, loadMarketPage } from '../data/market';
import type { MarketPage } from '../data/market';
import type { Instrument, Timeframe } from '../data/instruments';
/** Чтение опубликованной истории PriceSketch, без изменения сборщика/кеша.
 * Вся серия обязана иметь одну версию и дату публикации.
 */
export async function loadGorynychPublishedPages(
 instrument:Instrument,frame:Timeframe,signal?:AbortSignal,
):Promise<readonly MarketPage[]> {
 const version=await loadDataVersion(signal);
 const first=await loadMarketPage(instrument,frame,0,signal,'no-cache',version);
 if(!Number.isSafeInteger(first.pages) || first.pages<1 || first.pages>1000)
   throw new RangeError('Недопустимое число страниц истории');
 const pages:MarketPage[]=[first];
 for(let i=1;i<first.pages;i++){
   const page=await loadMarketPage(instrument,frame,i,signal,'no-cache',version);
   if(page.pages!==first.pages || page.updatedAt!==first.updatedAt)
     throw new RangeError('История изменена во время загрузки');
   pages.push(page);
 }
 const versionAfter=await loadDataVersion(signal);
 if(versionAfter!==version) throw new RangeError('Версия истории изменилась во время загрузки');
 // Сборщик fetch-market.ts публикует page 0 как НОВЕЙШУЮ страницу.\n // Исследовательская история обязана идти от старых свечей к новым.\n return pages.reverse();
}
