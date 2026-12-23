import type { ConfirmedABC } from './abc';
/** Исследовательский импульсный вариант: проверка AB по ATR,
 * доступному к подтверждению B. Порог НЕ является коэффициентом автора.
 * Фильтрация не меняет и не переподтверждает исходные ABC.
 */
export interface ImpulseCandidate {
  readonly pattern: ConfirmedABC;
  readonly atrAtBConfirmation: number | null;
}
export function filterConfirmedImpulse(
  candidates: readonly ImpulseCandidate[], minABtoATR: number,
): ConfirmedABC[] {
  if (!Number.isFinite(minABtoATR) || minABtoATR <= 0)
    throw new RangeError('Некорректный исследовательский порог');
  const ids=new Set<string>();
  return candidates.flatMap(({pattern,atrAtBConfirmation})=>{
    if (!pattern.id || ids.has(pattern.id)) throw new RangeError('Дублирующаяся ABC');
    ids.add(pattern.id);
    const {a,b,c}=pattern.anchors;
    if (![a.price,b.price,c.price].every(Number.isFinite)
      || !Number.isSafeInteger(pattern.firstDecisionIndex)
      || pattern.firstDecisionIndex <= pattern.confirmedIndex)
      throw new RangeError('Некорректная подтверждённая ABC');
    if (atrAtBConfirmation===null) return [];
    if (!Number.isFinite(atrAtBConfirmation) || atrAtBConfirmation<=0)
      throw new RangeError('Некорректный ATR');
    return Math.abs(b.price-a.price)/atrAtBConfirmation>=minABtoATR ? [pattern] : [];
  });
}
