/** Проверка исторических OHLCV перед исследованием Горыныча.
 * Временная сетка и торговые перерывы определяются внешним календарём:
 * отсутствие свечи само по себе не является ошибкой.
 */
export interface HistoricalCandle {
  readonly index: number;
  readonly time: number;
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly close: number;
  readonly volume: number;
  readonly closed: boolean;
}
export interface CandleIssue {
  readonly index: number;
  readonly code: 'invalid-number'|'invalid-ohlc'|'invalid-volume'|'unclosed'|'non-monotonic-index'|'non-monotonic-time';
}
export interface HistoricalAudit {
  readonly valid: boolean;
  readonly issues: readonly CandleIssue[];
  readonly candleCount: number;
}
export function auditHistoricalOHLCV(candles: readonly HistoricalCandle[]): HistoricalAudit {
  const issues:CandleIssue[]=[];
  let previousIndex=-Infinity,previousTime=-Infinity;
  for(const c of candles){
    const add=(code:CandleIssue['code'])=>issues.push({index:c.index,code});
    if (![c.time,c.open,c.high,c.low,c.close,c.volume].every(Number.isFinite)) add('invalid-number');
    else if (c.low>c.high || c.open<c.low || c.open>c.high || c.close<c.low || c.close>c.high) add('invalid-ohlc');
    if(!Number.isFinite(c.volume) || c.volume<0) add('invalid-volume');
    if(c.closed!==true) add('unclosed');
    if(!Number.isSafeInteger(c.index) || c.index<=previousIndex) add('non-monotonic-index');
    if(!Number.isSafeInteger(c.time) || c.time<=previousTime) add('non-monotonic-time');
    previousIndex=c.index;previousTime=c.time;
  }
  return {valid:issues.length===0,issues,candleCount:candles.length};
}
export function requireAuditedOHLCV(candles: readonly HistoricalCandle[]): readonly HistoricalCandle[] {
  const audit=auditHistoricalOHLCV(candles);
  if(!audit.valid || candles.length===0)
    throw new RangeError('Исторические OHLCV не прошли проверку: '+JSON.stringify(audit.issues));
  return candles;
}
