/** Хронологическое разделение 60/20/20 без перемешивания и пересечения сделок. */
export interface ResearchPeriod {
  readonly id: string;
  readonly entryIndex: number;
  readonly exitIndex: number;
}
export interface ChronologicalSplit {
  readonly development: readonly ResearchPeriod[];
  readonly validation: readonly ResearchPeriod[];
  readonly final: readonly ResearchPeriod[];
  /** Сделки, пересекающие границу выборок, исключены из всех выборок. */
  readonly excluded: readonly ResearchPeriod[];
  readonly boundaries: readonly [number, number];
}
/**
 * Границы вычисляются по числу исторических свечей, а не по числу сделок.
 * Индексы свечей: [startIndex, endIndexExclusive).
 */
export function chronologicalSplit(
  periods: readonly ResearchPeriod[],
  startIndex: number,
  endIndexExclusive: number,
): ChronologicalSplit {
  if (!Number.isSafeInteger(startIndex) || !Number.isSafeInteger(endIndexExclusive)
    || endIndexExclusive <= startIndex) throw new RangeError('Некорректный исторический интервал');
  const length = endIndexExclusive - startIndex;
  const first = startIndex + Math.floor(length * 0.6);
  const second = startIndex + Math.floor(length * 0.8);
  const development: ResearchPeriod[] = [], validation: ResearchPeriod[] = [], final: ResearchPeriod[] = [], excluded: ResearchPeriod[] = [];
  const ids = new Set<string>();
  for (const p of periods) {
    if (!p.id || ids.has(p.id) || !Number.isSafeInteger(p.entryIndex) || !Number.isSafeInteger(p.exitIndex)
      || p.entryIndex < startIndex || p.exitIndex >= endIndexExclusive || p.exitIndex < p.entryIndex)
      throw new RangeError('Некорректный период сделки');
    ids.add(p.id);
    if (p.exitIndex < first) development.push(p);
    else if (p.entryIndex >= first && p.exitIndex < second) validation.push(p);
    else if (p.entryIndex >= second) final.push(p);
    else excluded.push(p);
  }
  return { development, validation, final, excluded, boundaries: [first, second] };
}
