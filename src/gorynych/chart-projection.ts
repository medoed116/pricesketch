import { curvedBand, indexAt, priceAt, rectangularZone, PRICE_FACTORS, TIME_FACTORS } from './math';
import type { CombinedABC } from './combined-search';

/** Геометрия для слоя графика. Не является торговым сигналом.
 * Координаты остаются в индексах свечей и ценах, без пикселей/DOM.
 */
export interface GorynychChartProjection {
 readonly id:string;
 readonly direction:'bullish'|'bearish';
 readonly availableAt:number;
 readonly firstDecisionIndex:number;
 readonly anchors:CombinedABC['geometry'];
 readonly levels:readonly {k:number;price:number}[];
 readonly timeMarkers:readonly {q:number;index:number}[];
 readonly zones:readonly {zone:number;fromIndex:number;toIndex:number;lower:number;upper:number}[];
 readonly curves:readonly {index:number;green:number;red:number}[];
}
export function projectGorynychChart(
 models:readonly CombinedABC[],decisionIndex:number,asOf:number,curveSamples=33,
):GorynychChartProjection[]{
 if(!Number.isSafeInteger(decisionIndex)||!Number.isFinite(asOf)||!Number.isSafeInteger(curveSamples)
   ||curveSamples<2||curveSamples>256) throw new RangeError('Некорректные параметры проекции');
 const seen=new Set<string>();
 return models.filter(m=>m.firstDecisionIndex<=decisionIndex&&m.availableAt<=asOf).map(m=>{
  if(seen.has(m.id))throw new RangeError('Повтор модели в проекции');
  seen.add(m.id);
  const levels=PRICE_FACTORS.map(k=>({k,price:priceAt(m.geometry,k)}));
  const timeMarkers=TIME_FACTORS.map(q=>({q,index:indexAt(m.geometry,q)}));
  const zones=[0.5,0.8,1.3].map(q=>rectangularZone(m.geometry,q));
  if(zones.some(z=>!z))throw new RangeError('Отсутствует расчётная зона');
  const curves=Array.from({length:curveSamples},(_,i)=>{
   // Концы задаём точно: накопленная ошибка IEEE-754 не должна выходить за область кривых.
   const q=i===0?0.382:i===curveSamples-1?1.618:0.382+(1.618-0.382)*i/(curveSamples-1);
   const p=curvedBand(m.geometry,q);
   return {index:p.index,green:p.green,red:p.red};
  });
  return {id:m.id,direction:m.geometry.direction,availableAt:m.availableAt,
   firstDecisionIndex:m.firstDecisionIndex,anchors:m.geometry,levels,timeMarkers,
   zones:zones.map(z=>z!),curves};
 });
}
