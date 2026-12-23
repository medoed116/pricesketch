import {scanFixedRadius} from './scan-fixed-radius';
import {ZONES,priceAt,indexAt,validateABC} from './math';
import type {ConfirmedABC} from './abc';

/** Исследовательский тест достижения зоны, НЕ тест доходности сделки. */
export interface ZoneBar {readonly time:number;readonly high:number;readonly low:number}
export interface ZoneObservation {
 readonly modelId:string;readonly zone:1|2|3;readonly direction:'bullish'|'bearish';
 readonly decisionIndex:number;readonly fromIndex:number;readonly toIndex:number;
 readonly lower:number;readonly upper:number;readonly eligible:boolean;
 readonly exclusionReason:'window-before-confirmation'|'window-start-before-confirmation'|'incomplete-history'|null;
 readonly firstTouchIndex:number|null;readonly adverseBeforeTouch:number|null;
}
export function evaluateHistoricalZones(bars:readonly ZoneBar[],radius=2):readonly ZoneObservation[] {
 const patterns=scanFixedRadius(bars.map((b,index)=>({
  index,high:b.high,low:b.low,closed:true as const,availableAt:b.time
 })),radius).patterns;
 return evaluateConfirmedHistoricalZones(bars,patterns);
}
/** Позволяет отдельно проверить геометрию/касания на заранее размеченных ABC,
 * не подменяя качество детектора качеством расчёта зон. */
export function evaluateConfirmedHistoricalZones(bars:readonly ZoneBar[],patterns:readonly ConfirmedABC[]):readonly ZoneObservation[] {
 for(let i=0;i<bars.length;i++){
  const b=bars[i];
  if(!Number.isFinite(b.time)||!Number.isFinite(b.high)||!Number.isFinite(b.low)||b.low>b.high||
   (i>0&&b.time<=bars[i-1].time))throw new RangeError('Некорректная история OHLC');
 }
 const observations:ZoneObservation[]=[];
 for(const model of patterns){
  validateABC(model.anchors);
  if(!Number.isSafeInteger(model.confirmedIndex)||model.confirmedIndex<model.anchors.c.index||
   !Number.isFinite(model.availableAt)||model.availableAt>bars[model.confirmedIndex]?.time||
   model.confirmedIndex>=bars.length||model.firstDecisionIndex!==model.confirmedIndex+1)
   throw new RangeError('Некорректный момент подтверждения ABC');
  const anchors=model.anchors;
  for(let zi=0;zi<ZONES.length;zi++){
   const z=ZONES[zi];
   const fromIndex=Math.ceil(indexAt(anchors,z.from));
   // Общая граница принадлежит следующей зоне, как в rectangularZone().
   const toIndex=zi===ZONES.length-1?Math.floor(indexAt(anchors,z.to)):
    Math.ceil(indexAt(anchors,z.to))-1;
   const lower=Math.min(priceAt(anchors,z.lowK),priceAt(anchors,z.highK));
   const upper=Math.max(priceAt(anchors,z.lowK),priceAt(anchors,z.highK));
   const start=Math.max(model.firstDecisionIndex,fromIndex);
   // Неполные будущие окна исключены из знаменателя, а не записаны в неудачи.
   // Полное окно должно быть наблюдаемо после решения: иначе ранние касания
   // невидимы для стратегии и статистика будет смещена.
   const exclusionReason=start>toIndex?'window-before-confirmation':
    fromIndex<model.firstDecisionIndex?'window-start-before-confirmation':
    toIndex>=bars.length?'incomplete-history':null;
   const eligible=exclusionReason===null;
   let firstTouchIndex:number|null=null,adverseBeforeTouch:number|null=null;
   if(eligible){
    const reference=bars[model.confirmedIndex];
    let worst=0;
    for(let i=start;i<=toIndex;i++){
     const bar=bars[i];
     // Экскурсия относительно диапазона подтверждающей свечи, НЕ торговый MAE.
     // На свече касания порядок High/Low неизвестен: не приписываем
     // неблагоприятную экскурсию до касания по её полному диапазону.
     if(bar.high>=lower&&bar.low<=upper){firstTouchIndex=i;break;}
     worst=Math.max(worst,anchors.direction==='bullish'?reference.high-bar.low:bar.high-reference.low,0);
    }
    adverseBeforeTouch=worst;
   }
   observations.push({modelId:model.id,zone:(zi+1) as 1|2|3,direction:anchors.direction,
    decisionIndex:model.firstDecisionIndex,fromIndex,toIndex,lower,upper,eligible,exclusionReason,
    firstTouchIndex,adverseBeforeTouch});
  }
 }
 return observations;
}
/** Интервал Уилсона 95% для доли касаний (не для вероятности прибыли).
 * null при отсутствии наблюдений; применим к биномиальной оценке только
 * при достаточной независимости моделей, которую нужно проверять отдельно.
 */
export function wilsonTouchInterval(reached:number,total:number):readonly [number,number]|null {
 if(!Number.isSafeInteger(total)||total<0||!Number.isSafeInteger(reached)||reached<0||reached>total)
  throw new RangeError('Некорректный размер выборки касаний');
 if(total===0)return null;
 if(reached===total)return [1/(1+1.959963984540054**2/total),1];
 if(reached===0)return [0,1.959963984540054**2/(total+1.959963984540054**2)];
 const z=1.959963984540054;
 const p=reached/total;
 const d=1+z*z/total;
 const center=(p+z*z/(2*total))/d;
 const half=z*Math.sqrt(p*(1-p)/total+z*z/(4*total*total))/d;
 return [Math.max(0,center-half),Math.min(1,center+half)];
}
export function summarizeHistoricalZones(rows:readonly ZoneObservation[]){
 return ([1,2,3] as const).map(zone=>{
  const eligible=rows.filter(x=>x.zone===zone&&x.eligible);
  const reached=eligible.filter(x=>x.firstTouchIndex!==null).length;
  const excluded=rows.filter(x=>x.zone===zone&&!x.eligible);
  const excludedBeforeConfirmation=excluded.filter(x=>x.exclusionReason==='window-before-confirmation').length;
  const excludedPartialWindow=excluded.filter(x=>x.exclusionReason==='window-start-before-confirmation').length;
  const excludedIncompleteHistory=excluded.filter(x=>x.exclusionReason==='incomplete-history').length;
  return {zone,total:rows.filter(x=>x.zone===zone).length,eligible:eligible.length,reached,
   missed:eligible.length-reached,excluded:excluded.length,excludedBeforeConfirmation,
   excludedPartialWindow,excludedIncompleteHistory,
   rate:eligible.length?reached/eligible.length:null,
   touchInterval95:wilsonTouchInterval(reached,eligible.length)};
 });
}
