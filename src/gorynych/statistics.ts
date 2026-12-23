/** Исследовательская статистика Горыныча. Не генерирует торговые сигналы. */
export interface ClosedTrade {
  readonly id: string;
  /** Валовая прибыль/убыток до издержек в единой денежной единице. */
  readonly grossPnL: number;
  readonly commission: number;
  readonly slippage: number;
  readonly durationBars: number;
  readonly mae: number;
  readonly mfe: number;
  readonly stopReached: boolean;
  readonly ambiguous: boolean;
}
export interface PatternCounts {
  readonly totalPatterns: number;
  readonly confirmedSignals: number;
  readonly touched: number;
  readonly reversals: number;
  readonly expired: number;
}
export interface ResearchMetrics {
  readonly totalPatterns: number;
  readonly confirmedSignals: number;
  readonly touchRate: number | null;
  readonly reversalRate: number | null;
  readonly expirationRate: number | null;
  readonly trades: number;
  readonly winRate: number | null;
  readonly stopRate: number | null;
  readonly averageWin: number | null;
  readonly averageLoss: number | null;
  readonly profitFactor: number | null;
  readonly expectancy: number | null;
  readonly maximumDrawdown: number;
  readonly averageMAE: number | null;
  readonly averageMFE: number | null;
  readonly losingStreak: number;
  readonly averageDuration: number | null;
  readonly ambiguousTrades: number;
  /** 95% интервал Wilson для доли прибыльных сделок. */
  readonly winRateInterval95: readonly [number, number] | null;
}
const mean = (values: readonly number[]): number | null =>
  values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
function wilson(success: number, n: number): readonly [number, number] | null {
  if (!n) return null;
  const z = 1.959963984540054;
  const p = success / n;
  const d = 1 + z * z / n;
  const center = (p + z * z / (2 * n)) / d;
  const margin = z * Math.sqrt((p * (1 - p) + z * z / (4 * n)) / n) / d;
  return [Math.max(0, center - margin), Math.min(1, center + margin)];
}
/** Порядок сделок — хронологический порядок завершения; перестановка меняет drawdown. */
export function researchMetrics(counts: PatternCounts, trades: readonly ClosedTrade[]): ResearchMetrics {
  const values = Object.values(counts);
  if (values.some(v => !Number.isSafeInteger(v) || v < 0)
    || counts.confirmedSignals > counts.totalPatterns || counts.touched > counts.totalPatterns
    || counts.reversals > counts.touched || counts.expired > counts.totalPatterns) throw new RangeError('Некорректные счётчики моделей');
  const ids = new Set<string>();
  let equity = 0, peak = 0, maximumDrawdown = 0, losingStreak = 0, currentStreak = 0;
  const net: number[] = [], wins: number[] = [], losses: number[] = [];
  let stopCount = 0, ambiguousTrades = 0;
  for (const t of trades) {
    if (!t.id || ids.has(t.id) || [t.grossPnL, t.commission, t.slippage, t.durationBars, t.mae, t.mfe].some(v => !Number.isFinite(v))
      || t.commission < 0 || t.slippage < 0 || t.durationBars < 0 || t.mae < 0 || t.mfe < 0
      || !Number.isSafeInteger(t.durationBars)) throw new RangeError('Некорректная завершённая сделка');
    ids.add(t.id);
    const value = t.grossPnL - t.commission - t.slippage;
    if (!Number.isFinite(value)) throw new RangeError('Переполнение PnL');
    net.push(value);
    if (value > 0) { wins.push(value); currentStreak = 0; }
    else if (value < 0) { losses.push(-value); currentStreak++; losingStreak = Math.max(losingStreak, currentStreak); }
    else currentStreak = 0;
    if (t.stopReached) stopCount++;
    if (t.ambiguous) ambiguousTrades++;
    equity += value;
    if (!Number.isFinite(equity)) throw new RangeError('Переполнение equity');
    peak = Math.max(peak, equity);
    maximumDrawdown = Math.max(maximumDrawdown, peak - equity);
  }
  const grossProfit = wins.reduce((a, b) => a + b, 0);
  const grossLoss = losses.reduce((a, b) => a + b, 0);
  return {
    totalPatterns: counts.totalPatterns, confirmedSignals: counts.confirmedSignals,
    touchRate: counts.totalPatterns ? counts.touched / counts.totalPatterns : null,
    reversalRate: counts.touched ? counts.reversals / counts.touched : null,
    expirationRate: counts.totalPatterns ? counts.expired / counts.totalPatterns : null,
    trades: trades.length, winRate: trades.length ? wins.length / trades.length : null,
    stopRate: trades.length ? stopCount / trades.length : null,
    averageWin: mean(wins), averageLoss: mean(losses),
    profitFactor: grossLoss ? grossProfit / grossLoss : grossProfit ? Infinity : null,
    expectancy: mean(net), maximumDrawdown,
    averageMAE: mean(trades.map(t => t.mae)), averageMFE: mean(trades.map(t => t.mfe)),
    losingStreak, averageDuration: mean(trades.map(t => t.durationBars)),
    ambiguousTrades, winRateInterval95: wilson(wins.length, trades.length),
  };
}
