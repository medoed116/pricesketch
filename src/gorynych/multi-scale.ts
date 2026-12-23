import { scanFixedRadius } from './scan-fixed-radius';
import type { PivotBar } from './scan-fixed-radius';
import type { ConfirmedABC } from './abc';
/** Вариант №4 спецификации: независимые масштабы подтверждённых экстремумов.
 * Не объединяет вершины разных масштабов и не присваивает качественный балл. */
export interface ScaleResult {
  readonly radius: number;
  readonly patterns: readonly ConfirmedABC[];
  readonly confirmedPivotCount: number;
}
export function scanMultipleScales(
  bars: readonly PivotBar[],
  radii: readonly number[],
): readonly ScaleResult[] {
  if (!radii.length || radii.length > 16) throw new RangeError('Требуется 1..16 масштабов');
  const seen = new Set<number>();
  return radii.map(radius => {
    if (!Number.isSafeInteger(radius) || radius < 1 || radius > 50 || seen.has(radius))
      throw new RangeError('Некорректный или повторный радиус');
    seen.add(radius);
    const scan = scanFixedRadius(bars, radius);
    return { radius, patterns: scan.patterns, confirmedPivotCount: scan.pivots.length };
  });
}
/** Модели известны только после подтверждения всех трёх вершин.
 * Исследовательский срез не меняет время их первоначального появления. */
export function availableAtDecision(
  scales: readonly ScaleResult[], decisionIndex: number, asOf: number,
): readonly ScaleResult[] {
  if (!Number.isSafeInteger(decisionIndex) || !Number.isFinite(asOf))
    throw new RangeError('Некорректный момент решения');
  return scales.map(scale => ({
    ...scale,
    patterns: scale.patterns.filter(p => p.firstDecisionIndex <= decisionIndex && p.availableAt <= asOf),
  }));
}
