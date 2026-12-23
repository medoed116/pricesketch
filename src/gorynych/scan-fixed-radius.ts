import { confirmedABC } from './abc';
import type { ConfirmedABC, ConfirmedExtremum } from './abc';
/** Исследовательский вариант №1: фиксированный радиус, строгие экстремумы.
 * Доступность вершины наступает лишь после закрытия r свечей справа.
 */
export interface PivotBar {
  readonly index: number;
  readonly high: number;
  readonly low: number;
  readonly closed: true;
  readonly availableAt: number;
}
export interface FixedRadiusScan {
  readonly pivots: readonly ConfirmedExtremum[];
  readonly patterns: readonly ConfirmedABC[];
}
export function scanFixedRadius(bars: readonly PivotBar[], radius: number): FixedRadiusScan {
  if (!Number.isSafeInteger(radius) || radius < 1 || radius > 50) throw new RangeError('Радиус вне 1..50');
  let previous = -1, time = -Infinity;
  for (const b of bars) {
    if (!Number.isSafeInteger(b.index) || b.index <= previous || !Number.isFinite(b.high)
      || !Number.isFinite(b.low) || b.low > b.high || b.closed !== true
      || !Number.isFinite(b.availableAt) || b.availableAt <= time)
      throw new RangeError('Некорректная последовательность закрытых свечей');
    previous = b.index; time = b.availableAt;
  }
  const pivots: ConfirmedExtremum[] = [];
  for (let i = radius; i + radius < bars.length; i++) {
    const center = bars[i];
    let high = true, low = true;
    for (let j = i - radius; j <= i + radius; j++) {
      if (j === i) continue;
      high &&= center.high > bars[j].high;
      low &&= center.low < bars[j].low;
    }
    if (high === low) continue;
    const kind = high ? 'high' : 'low';
    const price = high ? center.high : center.low;
    const last = pivots[pivots.length - 1];
    // При повторении типа сохраняем последнюю, более выраженную вершину;
    // это поведение исходного HTML-прототипа, а не доказанное правило автора.
    if (last?.kind === kind) {
      if (high ? price <= last.price : price >= last.price) continue;
      pivots.pop();
    }
    const confirmation = bars[i + radius];
    pivots.push({
      id: JSON.stringify(['fixed-radius',radius,center.index,kind]),
      kind, index: center.index, price, confirmationIndex: confirmation.index,
      availableAt: confirmation.availableAt, status: 'confirmed',
    });
  }
  return { pivots, patterns: confirmedABC(pivots) };
}
