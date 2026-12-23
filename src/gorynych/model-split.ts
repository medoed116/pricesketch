import type { ConfirmedABC } from './abc';
import type { CombinedABC } from './combined-search';
import { chronologicalSplit } from './chronological-split';
import type { ChronologicalSplit, ResearchPeriod } from './chronological-split';
/** Разделение обнаружений по моменту ПЕРВОГО доступного решения.
 * Не оценивает сделки или доходность: здесь только подтверждённые события.
 */
export interface ModelSplit {
  readonly development: readonly string[];
  readonly validation: readonly string[];
  readonly final: readonly string[];
  readonly excluded: readonly string[];
  readonly boundaries: readonly [number,number];
}
export function splitConfirmedModels(
  models: readonly (ConfirmedABC|CombinedABC)[],
  startIndex: number,
  endIndexExclusive: number,
): ModelSplit {
  const outside:string[]=[];
  const seenIds=new Set<string>();
  const periods:ResearchPeriod[]=models.flatMap(model=>{
    if(!model.id || seenIds.has(model.id) || !Number.isSafeInteger(model.firstDecisionIndex)
      || !Number.isSafeInteger(model.confirmedIndex)
      || model.firstDecisionIndex<=model.confirmedIndex)
      throw new RangeError('Некорректная модель или момент подтверждения');
    seenIds.add(model.id);
    // Модель, подтверждённая на последней свече, ещё не могла дать решение
    // внутри исследуемой истории. Не переносим её в финальную выборку.
    if(model.confirmedIndex<startIndex || model.firstDecisionIndex>=endIndexExclusive){
      outside.push(model.id);return [];
    }
    return [{id:model.id,entryIndex:model.confirmedIndex,exitIndex:model.firstDecisionIndex}];
  });
  const result:ChronologicalSplit=chronologicalSplit(periods,startIndex,endIndexExclusive);
  return {development:result.development.map(x=>x.id),
    validation:result.validation.map(x=>x.id),final:result.final.map(x=>x.id),
    excluded:[...result.excluded.map(x=>x.id),...outside],boundaries:result.boundaries};
}
