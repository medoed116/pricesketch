import { scanFixedRadius } from './scan-fixed-radius';
import { scanATRAdaptive } from './atr-adaptive';
import type { ATRBar } from './atr-adaptive';
import { scanConfirmedZigZag } from './confirmed-zigzag';
import { scanMultipleScales } from './multi-scale';
import { combineConfirmedABC } from './combined-search';
import type { MethodABC } from './combined-search';

/** Единый причинный прогон поиска. Это НЕ торговый бэктест и не оценка win rate. */
export interface SearchBenchmarkConfig {
  readonly fixedRadius: number;
  readonly adaptiveRadius: number;
  readonly minimumProminenceATR: number;
  readonly zigzagReversal: number;
  readonly scaleRadii: readonly number[];
  readonly minimumAgreement: number;
}
export interface SearchBenchmarkRow {
  readonly method: string;
  readonly confirmedPivots: number | null;
  readonly confirmedABC: number;
  readonly firstDecisionIndices: readonly number[];
}
export interface SearchBenchmarkResult {
  readonly rows: readonly SearchBenchmarkRow[];
  readonly consensus: readonly ReturnType<typeof combineConfirmedABC>[number][];
}
export function benchmarkSearchMethods(
  bars: readonly ATRBar[], config: SearchBenchmarkConfig,
): SearchBenchmarkResult {
  const fixed=scanFixedRadius(bars,config.fixedRadius);
  const adaptive=scanATRAdaptive(bars,config.adaptiveRadius,config.minimumProminenceATR);
  const zigzag=scanConfirmedZigZag(bars,config.zigzagReversal);
  const scales=scanMultipleScales(bars,config.scaleRadii);
  const sources: MethodABC[]=[
    {method:'fixed-radius',patterns:fixed.patterns},
    {method:'atr-adaptive',patterns:adaptive.patterns},
    {method:'confirmed-zigzag',patterns:zigzag.patterns},
    ...scales.map(s=>({method:'multiscale-radius-'+s.radius,patterns:s.patterns})),
  ];
  // Методы одной семьи не считаем независимыми подтверждениями.
  // ATR-поиск при том же радиусе — подмножество fixed-radius;
  // multiscale — повторный запуск fixed-radius на другом радиусе.
  // Для строгого консенсуса оставляем одну фиксированную семью и ZigZag.
  const independentSources=sources.filter(s=>s.method==='fixed-radius' || s.method==='confirmed-zigzag');
  const consensus=combineConfirmedABC(independentSources,config.minimumAgreement);
  const counts=[fixed.pivots.length,adaptive.pivots.length,zigzag.pivots.length,...scales.map(s=>s.confirmedPivotCount)];
  const rows=sources.map((source,i):SearchBenchmarkRow=>({
    method:source.method,confirmedPivots:counts[i],
    confirmedABC:source.patterns.length,
    firstDecisionIndices:source.patterns.map(p=>p.firstDecisionIndex),
  }));
  return {rows,consensus};
}
