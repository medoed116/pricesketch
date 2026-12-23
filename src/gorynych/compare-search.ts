import type { ConfirmedABC } from './abc';
/** Сопоставление вариантов поиска на одинаковом историческом окне.
 * Не присваивает вероятности и не выбирает победителя по неподтверждённой метрике. */
export interface SearchVariant {
  readonly name: string;
  readonly patterns: readonly ConfirmedABC[];
}
export interface SearchComparison {
  readonly variant: string;
  readonly count: number;
  readonly firstDecisionIndex: number | null;
  readonly lastDecisionIndex: number | null;
  readonly uniqueGeometry: number;
  readonly sharedWithAll: number;
}
function geometryKey(p: ConfirmedABC): string {
  const a=p.anchors;
  return JSON.stringify([a.direction,a.a.index,a.a.price,a.b.index,a.b.price,a.c.index,a.c.price]);
}
export function compareSearchVariants(
  variants: readonly SearchVariant[],
  startDecisionIndex: number,
  endDecisionIndex: number,
): SearchComparison[] {
  if (!Number.isSafeInteger(startDecisionIndex) || !Number.isSafeInteger(endDecisionIndex)
    || startDecisionIndex > endDecisionIndex) throw new RangeError('Некорректный исторический интервал');
  const names=new Set<string>();
  const filtered=variants.map(v=>{
    if (!v.name || names.has(v.name)) throw new RangeError('Повторяющееся название варианта');
    names.add(v.name);
    const keys=new Set<string>();
    const available=v.patterns.filter(p=>{
      if (!Number.isSafeInteger(p.firstDecisionIndex) || !Number.isSafeInteger(p.confirmedIndex)
        || p.firstDecisionIndex <= p.confirmedIndex) throw new RangeError('Некорректное подтверждение ABC');
      if (p.firstDecisionIndex < startDecisionIndex || p.firstDecisionIndex > endDecisionIndex) return false;
      const key=geometryKey(p);
      if (keys.has(key)) throw new RangeError('Повторяющаяся геометрия ABC');
      keys.add(key);
      return true;
    });
    return { name:v.name, available, keys };
  });
  const shared=new Set(filtered[0]?.keys ?? []);
  for(const v of filtered.slice(1)) for(const key of shared) if(!v.keys.has(key)) shared.delete(key);
  return filtered.map(v=>({
    variant:v.name,count:v.available.length,
    firstDecisionIndex:v.available.length?Math.min(...v.available.map(p=>p.firstDecisionIndex)):null,
    lastDecisionIndex:v.available.length?Math.max(...v.available.map(p=>p.firstDecisionIndex)):null,
    uniqueGeometry:v.keys.size,
    sharedWithAll:[...v.keys].filter(k=>shared.has(k)).length,
  }));
}
