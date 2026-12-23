import { validateABC } from './math';
import type { ABC } from './math';

/** Подтверждённая вершина: время расположения не равно времени подтверждения. */
export interface ConfirmedExtremum {
  readonly id: string;
  readonly kind: 'high' | 'low';
  readonly index: number;
  readonly price: number;
  readonly confirmationIndex: number;
  readonly availableAt: number;
  readonly status: 'confirmed';
}
export interface ConfirmedABC {
  readonly id: string;
  readonly anchors: ABC;
  /** Не раньше последнего подтверждения всех трёх вершин. */
  readonly confirmedIndex: number;
  /** Первый индекс свечи, на которой допустимо принимать решение. */
  readonly firstDecisionIndex: number;
  readonly availableAt: number;
}
/** Только строгие последовательные H-L-H или L-H-L, без подбора будущих экстремумов. */
export function confirmedABC(pivots: readonly ConfirmedExtremum[]): ConfirmedABC[] {
  const sorted = [...pivots].sort((a, b) => a.index - b.index || a.confirmationIndex - b.confirmationIndex || a.id.localeCompare(b.id));
  const result: ConfirmedABC[] = [];
  const seen = new Set<string>();
  for (let i = 2; i < sorted.length; i++) {
    const [a, b, c] = [sorted[i - 2], sorted[i - 1], sorted[i]];
    if ([a, b, c].some(p => p.status !== 'confirmed' || !p.id || !Number.isSafeInteger(p.index)
      || !Number.isSafeInteger(p.confirmationIndex) || p.confirmationIndex < p.index
      || !Number.isFinite(p.availableAt) || !Number.isFinite(p.price))) continue;
    if (!(a.index < b.index && b.index < c.index)) continue;
    const direction = a.kind === 'high' && b.kind === 'low' && c.kind === 'high' ? 'bearish'
      : a.kind === 'low' && b.kind === 'high' && c.kind === 'low' ? 'bullish' : null;
    if (!direction) continue;
    const anchors: ABC = { a: { index: a.index, price: a.price }, b: { index: b.index, price: b.price },
      c: { index: c.index, price: c.price }, direction };
    try { validateABC(anchors); } catch (error) {
      if (error instanceof RangeError) continue;
      throw error;
    }
    const id = JSON.stringify([a.id, b.id, c.id]);
    if (seen.has(id)) continue;
    seen.add(id);
    const confirmedIndex = Math.max(a.confirmationIndex, b.confirmationIndex, c.confirmationIndex);
    if (!Number.isSafeInteger(confirmedIndex + 1)) continue;
    result.push({ id, anchors, confirmedIndex, firstDecisionIndex: confirmedIndex + 1,
      availableAt: Math.max(a.availableAt, b.availableAt, c.availableAt) });
  }
  return result;
}
/** Фильтр доступности без заднего изменения времени возникновения модели. */
export function availableABC(patterns: readonly ConfirmedABC[], decisionIndex: number, asOf: number): ConfirmedABC[] {
  if (!Number.isSafeInteger(decisionIndex) || !Number.isFinite(asOf)) throw new RangeError('Некорректное время решения');
  return patterns.filter(p => p.firstDecisionIndex <= decisionIndex && p.availableAt <= asOf);
}
