import { confirmedABC } from './abc';
import type { ConfirmedABC, ConfirmedExtremum } from './abc';
import type { PivotBar } from './scan-fixed-radius';
/** ATR-adaptive research variant: fixed confirmed radius, minimum prominence
 * relative to ATR available on the pivot's confirmation candle.
 * The ATR series MUST be causal and externally validated.
 */
export interface ATRBar extends PivotBar {
  readonly atr: number | null;
}
export interface ATRAdaptiveResult {
  readonly pivots: readonly ConfirmedExtremum[];
  readonly patterns: readonly ConfirmedABC[];
}
export function scanATRAdaptive(
  bars: readonly ATRBar[], radius: number, minProminenceATR: number,
): ATRAdaptiveResult {
  if (!Number.isSafeInteger(radius) || radius < 1 || radius > 50
    || !Number.isFinite(minProminenceATR) || minProminenceATR <= 0)
    throw new RangeError('Некорректные параметры ATR-поиска');
  let previous = -1, time = -Infinity;
  for (const bar of bars) {
    if (!Number.isSafeInteger(bar.index) || bar.index <= previous
      || !Number.isFinite(bar.high) || !Number.isFinite(bar.low) || bar.low > bar.high
      || bar.closed !== true || !Number.isFinite(bar.availableAt) || bar.availableAt <= time
      || (bar.atr !== null && (!Number.isFinite(bar.atr) || bar.atr <= 0)))
      throw new RangeError('Некорректные свечи или ATR');
    previous = bar.index; time = bar.availableAt;
  }
  const pivots: ConfirmedExtremum[] = [];
  for (let i = radius; i + radius < bars.length; i++) {
    const center = bars[i], confirmation = bars[i + radius];
    // Не используем ATR, рассчитанный на будущих относительно подтверждения данных.
    if (confirmation.atr === null) continue;
    const neighbors = bars.slice(i - radius, i + radius + 1).filter((_,j) => j !== radius);
    const highProminence = center.high - Math.max(...neighbors.map(b => b.high));
    const lowProminence = Math.min(...neighbors.map(b => b.low)) - center.low;
    const threshold = confirmation.atr * minProminenceATR;
    const high = highProminence > 0 && highProminence >= threshold;
    const low = lowProminence > 0 && lowProminence >= threshold;
    if (high === low) continue;
    const kind = high ? 'high' : 'low', price = high ? center.high : center.low;
    const previousPivot = pivots[pivots.length - 1];
    if (previousPivot?.kind === kind) {
      if (high ? price <= previousPivot.price : price >= previousPivot.price) continue;
      pivots.pop();
    }
    pivots.push({
      id: JSON.stringify(['atr-adaptive',radius,minProminenceATR,center.index,kind]),
      kind,index:center.index,price,confirmationIndex:confirmation.index,
      availableAt:confirmation.availableAt,status:'confirmed',
    });
  }
  return { pivots, patterns: confirmedABC(pivots) };
}
