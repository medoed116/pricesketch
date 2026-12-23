import { rectangularZone } from './math';
import type { ConfirmedABC } from './abc';

/** Фиксация первого касания зон на закрытых свечах, без торговой интерпретации. */
export interface ClosedBar {
  readonly index: number;
  readonly high: number;
  readonly low: number;
  readonly closed: true;
  readonly availableAt: number;
}
export interface ZoneTouch {
  readonly patternId: string;
  readonly zone: 1 | 2 | 3;
  readonly barIndex: number;
  readonly availableAt: number;
}
export type ZoneLifecycle = 'waiting' | 'in-zone' | 'touched' | 'expired';
export interface ZoneSnapshot {
  readonly patternId: string;
  readonly state: ZoneLifecycle;
  readonly firstTouch: ZoneTouch | null;
}
/**
 * Временная зона задаётся индексом торговой свечи. На границе двух зон
 * принадлежность определяется только функцией rectangularZone.
 * Не выдаёт сигнал входа, стопа или разворота.
 */
export function zoneSnapshot(pattern: ConfirmedABC, bars: readonly ClosedBar[], decisionIndex: number, asOf: number): ZoneSnapshot {
  if (!Number.isSafeInteger(decisionIndex) || !Number.isFinite(asOf)) throw new RangeError('Некорректный момент решения');
  const result = (state: ZoneLifecycle, firstTouch: ZoneTouch | null = null): ZoneSnapshot => ({ patternId: pattern.id, state, firstTouch });
  if (decisionIndex < pattern.firstDecisionIndex || asOf < pattern.availableAt) return result('waiting');
  const span = pattern.anchors.b.index - pattern.anchors.a.index;
  const start = pattern.anchors.c.index + 0.382 * span;
  const end = pattern.anchors.c.index + 1.618 * span;
  if (![span, start, end].every(Number.isFinite) || span <= 0) throw new RangeError('Некорректная временная геометрия');
  let firstTouch: ZoneTouch | null = null;
  let currentInZone = false;
  let previousIndex = -1;
  for (const bar of bars) {
    if (!Number.isSafeInteger(bar.index) || bar.index <= previousIndex) throw new RangeError('Свечи должны идти по возрастанию индексов');
    previousIndex = bar.index;
    if (!Number.isFinite(bar.low) || !Number.isFinite(bar.high) || bar.low > bar.high
      || !Number.isFinite(bar.availableAt) || bar.closed !== true) throw new RangeError('Некорректная закрытая свеча');
    if (bar.index > decisionIndex) break;
    if (bar.index < pattern.firstDecisionIndex || bar.availableAt > asOf || bar.index < start || bar.index > end) continue;
    const q = (bar.index - pattern.anchors.c.index) / span;
    const zone = rectangularZone(pattern.anchors, q);
    if (!zone) continue;
    const intersectsPrice = bar.low <= zone.upper && bar.high >= zone.lower;
    if (bar.index === decisionIndex) currentInZone = intersectsPrice;
    if (!firstTouch && intersectsPrice) {
      firstTouch = { patternId: pattern.id, zone: zone.zone as 1 | 2 | 3, barIndex: bar.index, availableAt: bar.availableAt };
    }
  }
  if (decisionIndex > end) return result('expired', firstTouch);
  if (currentInZone) return result('in-zone', firstTouch);
  if (firstTouch) return result('touched', firstTouch);
  return result('waiting');
}
