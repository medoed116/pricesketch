import { confirmedABC } from './abc';
import type { ConfirmedExtremum, ConfirmedABC } from './abc';
import type { PivotBar } from './scan-fixed-radius';
/** Исследовательский ZigZag с подтверждением разворота по закрытой свече.
 * Порог — настраиваемая гипотеза, НЕ установленный коэффициент автора.
 * Подтверждённые вершины неизменны, незавершённая вершина не публикуется.
 */
export interface ZigZagResult {
  readonly pivots: readonly ConfirmedExtremum[];
  readonly patterns: readonly ConfirmedABC[];
}
export function scanConfirmedZigZag(bars: readonly PivotBar[], reversal: number): ZigZagResult {
  if (!Number.isFinite(reversal) || reversal <= 0) throw new RangeError('Некорректный порог ZigZag');
  let lastIndex=-1, lastTime=-Infinity;
  for (const b of bars) {
    if (!Number.isSafeInteger(b.index) || b.index <= lastIndex || !Number.isFinite(b.availableAt)
      || b.availableAt <= lastTime || !Number.isFinite(b.high) || !Number.isFinite(b.low)
      || b.low > b.high || b.closed !== true) throw new RangeError('Некорректная последовательность свечей');
    lastIndex=b.index; lastTime=b.availableAt;
  }
  const pivots: ConfirmedExtremum[]=[];
  if (bars.length < 2) return {pivots,patterns:[]};
  // Первое направление определяется только после движения >= порога от первой свечи.
  let mode: 'unknown'|'seekHigh'|'seekLow'='unknown';
  let high=bars[0],low=bars[0];
  const confirm=(kind:'high'|'low',extreme:PivotBar,now:PivotBar)=>{
    if (pivots.length && extreme.index <= pivots[pivots.length-1].index) return;
    pivots.push({id:JSON.stringify(['zigzag',reversal,kind,extreme.index]),
      kind,index:extreme.index,price:kind==='high'?extreme.high:extreme.low,
      confirmationIndex:now.index,availableAt:now.availableAt,status:'confirmed'});
  };
  for(let i=1;i<bars.length;i++){
    const b=bars[i];
    if(mode==='unknown'){
      if(b.high>high.high) high=b;
      if(b.low<low.low) low=b;
      // Не выводим первую вершину из свечи, которая сама ещё образует экстремум.
      if(b.index>high.index && high.high-b.low>=reversal && high.index< b.index && high.index>bars[0].index){
        confirm('high',high,b); mode='seekLow'; low=b;
      } else if(b.index>low.index && b.high-low.low>=reversal && low.index<b.index && low.index>bars[0].index){
        confirm('low',low,b); mode='seekHigh'; high=b;
      }
    }else if(mode==='seekHigh'){
      if(b.high>high.high) high=b;
      if(b.index>high.index && high.high-b.low>=reversal){
        confirm('high',high,b); mode='seekLow'; low=b;
      }
    }else{
      if(b.low<low.low) low=b;
      if(b.index>low.index && b.high-low.low>=reversal){
        confirm('low',low,b); mode='seekHigh'; high=b;
      }
    }
  }
  return {pivots,patterns:confirmedABC(pivots)};
}
