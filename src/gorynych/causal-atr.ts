import type { HistoricalCandle } from './historical-data-audit';
import { requireAuditedOHLCV } from './historical-data-audit';
/** Причный ATR по Уайлдеру на закрытых OHLC свечах.
 * Период задаёт исследователь, не считается установленным параметром автора.
 * Первое значение доступно после period закрытых True Range.
 */
export function causalWilderATR(
  candles: readonly HistoricalCandle[], period: number,
): readonly (number | null)[] {
  if(!Number.isSafeInteger(period) || period<1 || period>10000)
    throw new RangeError('Некорректный период ATR');
  requireAuditedOHLCV(candles);
  const result:(number|null)[]=Array(candles.length).fill(null);
  let sum=0,atr=0;
  for(let i=0;i<candles.length;i++){
    const c=candles[i],prev=i>0?candles[i-1]:null;
    const tr=prev?Math.max(c.high-c.low,Math.abs(c.high-prev.close),Math.abs(c.low-prev.close))
      :c.high-c.low;
    if(i<period) sum+=tr;
    if(i===period-1) {atr=sum/period;result[i]=atr>0?atr:null;}
    if(i>=period) {atr=(atr*(period-1)+tr)/period;result[i]=atr>0?atr:null;}
  }
  return result;
}
