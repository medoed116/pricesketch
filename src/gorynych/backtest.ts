import { evaluateExitBar, validateExitLevels } from './execution';
import type { ExecutionBar, ExitEvent, ExitLevels } from './execution';
import { researchMetrics } from './statistics';
import type { ClosedTrade, PatternCounts, ResearchMetrics } from './statistics';
/** Вход передаётся только после подтверждённого сигнала. Источник сигнала здесь не определяется. */
export interface HistoricalEntry {
  readonly id: string;
  readonly signalAvailableIndex: number;
  readonly entryIndex: number;
  readonly entryPrice: number;
  readonly levels: ExitLevels;
  readonly quantity: number;
  readonly pointValue: number;
  readonly commission: number;
  readonly slippage: number;
}
export interface HistoricalResult {
  readonly closed: readonly ClosedTrade[];
  readonly unresolved: readonly string[];
  readonly metrics: ResearchMetrics;
  readonly exits: Readonly<Record<string, ExitEvent>>;
}
export function backtestConfirmedEntries(
  entries: readonly HistoricalEntry[],
  bars: readonly ExecutionBar[],
  counts: PatternCounts,
): HistoricalResult {
  let previous = -Infinity;
  const barMap = new Map<number, ExecutionBar>();
  for (const b of bars) {
    if (!Number.isSafeInteger(b.index) || b.index <= previous) throw new RangeError('Свечи должны быть упорядочены');
    previous = b.index;
    // validateBar выполняется при расчёте выхода; здесь отдельно проверяем данные,
    // чтобы отсутствие сделки не скрывало ошибочные свечи.
    if (![b.open,b.high,b.low,b.close].every(Number.isFinite) || b.low > b.high
      || b.open < b.low || b.open > b.high || b.close < b.low || b.close > b.high || b.closed !== true)
      throw new RangeError('Некорректная свеча');
    barMap.set(b.index,b);
  }
  const ids = new Set<string>();
  const closed: ClosedTrade[] = [], unresolved: string[] = [], exits: Record<string,ExitEvent> = Object.create(null);
  for (const entry of entries) {
    if (!entry.id || ids.has(entry.id)) throw new RangeError('Дублирующийся ID сделки');
    ids.add(entry.id);
    validateExitLevels(entry.levels);
    if (!Number.isSafeInteger(entry.signalAvailableIndex) || !Number.isSafeInteger(entry.entryIndex)
      || entry.entryIndex <= entry.signalAvailableIndex
      || ![entry.entryPrice,entry.quantity,entry.pointValue,entry.commission,entry.slippage].every(Number.isFinite)
      || entry.quantity <= 0 || entry.pointValue <= 0 || entry.commission < 0 || entry.slippage < 0
      || entry.entryPrice !== entry.levels.entry || !barMap.has(entry.entryIndex))
      throw new RangeError('Некорректный подтверждённый вход');
    let event: ExitEvent | null = null;
    let mae = 0, mfe = 0;
    const sign = entry.levels.side === 'long' ? 1 : -1;
    for (const bar of bars) {
      if (bar.index <= entry.entryIndex) continue;
      const adverse = sign * (bar.low - entry.entryPrice);
      const favorable = sign * (bar.high - entry.entryPrice);
      const worst = sign === 1 ? adverse : sign * (bar.high - entry.entryPrice);
      const best = sign === 1 ? favorable : sign * (bar.low - entry.entryPrice);
      mae = Math.max(mae, -worst, 0);
      mfe = Math.max(mfe, best, 0);
      event = evaluateExitBar(entry.levels,bar);
      if (event) break;
    }
    if (!event) { unresolved.push(entry.id); continue; }
    const grossPnL = sign * (event.price-entry.entryPrice)*entry.quantity*entry.pointValue;
    closed.push({ id: entry.id, grossPnL, commission: entry.commission, slippage: entry.slippage,
      durationBars: event.barIndex-entry.entryIndex, mae, mfe,
      stopReached: event.reason === 'stop', ambiguous: event.ambiguous });
    exits[entry.id] = event;
  }
  return { closed, unresolved, exits, metrics: researchMetrics(counts,closed) };
}
