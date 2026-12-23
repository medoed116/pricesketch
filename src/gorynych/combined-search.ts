import type { ConfirmedABC } from './abc';
/** Исследовательская комбинация: совпадение геометрии ABC между
 * независимыми методами. Не является авторским сигналом или score.
 * Модель становится доступна только после последнего подтверждения.
 */
export interface CombinedABC {
  readonly geometry: ConfirmedABC['anchors'];
  readonly id: string;
  readonly sourceMethods: readonly string[];
  readonly confirmedIndex: number;
  readonly firstDecisionIndex: number;
  readonly availableAt: number;
}
export interface MethodABC {
  readonly method: string;
  readonly patterns: readonly ConfirmedABC[];
}
const geometryKey=(p:ConfirmedABC)=>JSON.stringify([
  p.anchors.direction,p.anchors.a.index,p.anchors.a.price,
  p.anchors.b.index,p.anchors.b.price,p.anchors.c.index,p.anchors.c.price,
]);
export function combineConfirmedABC(
  methods: readonly MethodABC[], minimumAgreement: number,
): CombinedABC[] {
  if (!Number.isSafeInteger(minimumAgreement) || minimumAgreement < 2
    || minimumAgreement > methods.length) throw new RangeError('Недостаточно независимых методов');
  const names=new Set<string>();
  const matches=new Map<string,{patterns:ConfirmedABC[];methods:string[]}>();
  for(const source of methods){
    if(!source.method || names.has(source.method)) throw new RangeError('Повторный метод');
    names.add(source.method);
    const seen=new Set<string>();
    for(const p of source.patterns){
      if(!p.id || !Number.isSafeInteger(p.confirmedIndex)
        || !Number.isSafeInteger(p.firstDecisionIndex)
        || p.firstDecisionIndex<=p.confirmedIndex || !Number.isFinite(p.availableAt))
        throw new RangeError('Некорректная подтверждённая ABC');
      const key=geometryKey(p);
      if(seen.has(key)) throw new RangeError('Повтор геометрии в одном методе');
      seen.add(key);
      const match=matches.get(key)??{patterns:[],methods:[]};
      match.patterns.push(p);match.methods.push(source.method);matches.set(key,match);
    }
  }
  return [...matches].filter(([,v])=>v.methods.length>=minimumAgreement).map(([key,v])=>{
    const confirmedIndex=Math.max(...v.patterns.map(p=>p.confirmedIndex));
    const firstDecisionIndex=Math.max(...v.patterns.map(p=>p.firstDecisionIndex),confirmedIndex+1);
    return {id:key,geometry:v.patterns[0].anchors,sourceMethods:v.methods,
      confirmedIndex,firstDecisionIndex,availableAt:Math.max(...v.patterns.map(p=>p.availableAt))};
  }).sort((a,b)=>a.firstDecisionIndex-b.firstDecisionIndex||a.id.localeCompare(b.id));
}

/** Отображать консенсус разрешено только после подтверждения всех источников. */
export function availableCombinedABC(
  models: readonly CombinedABC[], decisionIndex: number, asOf: number,
): CombinedABC[] {
  if (!Number.isSafeInteger(decisionIndex) || !Number.isFinite(asOf))
    throw new RangeError('Некорректный момент принятия решения');
  return models.filter(model =>
    model.firstDecisionIndex <= decisionIndex && model.availableAt <= asOf);
}
