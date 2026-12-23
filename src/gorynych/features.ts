import type { ConfirmedABC } from './abc';
/** Признаки моделей из раздела 9 исходной спецификации.
 * Никаких весов, порогов качества и торговых сигналов. */
export interface ABCFeatures {
  readonly id: string;
  readonly amplitudeAB: number;
  readonly amplitudeBC: number;
  readonly retracement: number;
  readonly durationAB: number;
  readonly durationBC: number;
  readonly timeRatio: number;
  readonly impulseStrength: number | null;
  readonly confirmedIndex: number;
  readonly firstDecisionIndex: number;
}
export function extractABCFeatures(pattern: ConfirmedABC, atrAtB?: number): ABCFeatures {
  const { a, b, c } = pattern.anchors;
  const amplitudeAB = Math.abs(b.price - a.price);
  const amplitudeBC = Math.abs(c.price - b.price);
  const durationAB = b.index - a.index;
  const durationBC = c.index - b.index;
  if (![amplitudeAB, amplitudeBC, durationAB, durationBC].every(Number.isFinite)
    || amplitudeAB <= 0 || durationAB <= 0 || durationBC <= 0
    || !Number.isSafeInteger(pattern.confirmedIndex) || !Number.isSafeInteger(pattern.firstDecisionIndex)
    || pattern.firstDecisionIndex <= pattern.confirmedIndex)
    throw new RangeError('Некорректная геометрия или подтверждение ABC');
  if (atrAtB !== undefined && (!Number.isFinite(atrAtB) || atrAtB <= 0))
    throw new RangeError('ATR должен быть положительным');
  const retracement = amplitudeBC / amplitudeAB;
  const timeRatio = durationBC / durationAB;
  const impulseStrength = atrAtB === undefined ? null : amplitudeAB / atrAtB;
  if (![retracement,timeRatio].every(Number.isFinite)
    || (impulseStrength !== null && !Number.isFinite(impulseStrength)))
    throw new RangeError('Переполнение признаков');
  return { id:pattern.id, amplitudeAB, amplitudeBC, retracement,
    durationAB, durationBC, timeRatio, impulseStrength,
    confirmedIndex:pattern.confirmedIndex, firstDecisionIndex:pattern.firstDecisionIndex };
}
/** Исследовательская сводка, без оценки «лучшая модель». */
export function summarizeABCFeatures(patterns: readonly ConfirmedABC[], atrByPattern?: ReadonlyMap<string,number>): ABCFeatures[] {
  return patterns.map(p => extractABCFeatures(p, atrByPattern?.get(p.id)));
}
