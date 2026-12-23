/** Исследовательский движок исполнения. Вход/стоп/цель задаются извне,
 * поскольку оригинальные правила Горыныча ещё не восстановлены. */
export type Side = 'long' | 'short';
export interface ExecutionBar {
  readonly index: number;
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly close: number;
  readonly closed: true;
}
export interface ExitLevels {
  readonly side: Side;
  readonly entry: number;
  readonly stop: number;
  readonly target: number;
  readonly tickSize: number;
}
export type ExitReason = 'stop' | 'target';
export interface ExitEvent {
  readonly reason: ExitReason;
  readonly price: number;
  readonly barIndex: number;
  readonly ambiguous: boolean;
  readonly gap: boolean;
  readonly resolvedByLowerTimeframe: boolean;
}
function onGrid(v: number, tick: number): boolean {
  const ratio = v / tick;
  return Math.abs(ratio - Math.round(ratio)) <= 1e-8;
}
export function validateExitLevels(x: ExitLevels): void {
  if (!['long', 'short'].includes(x.side) || ![x.entry, x.stop, x.target, x.tickSize].every(Number.isFinite)
    || x.tickSize <= 0 || ![x.entry, x.stop, x.target].every(p => onGrid(p, x.tickSize))
    || (x.side === 'long' ? !(x.stop < x.entry && x.entry < x.target) : !(x.target < x.entry && x.entry < x.stop)))
    throw new RangeError('Некорректные уровни исполнения');
}
function validateBar(b: ExecutionBar): void {
  if (!Number.isSafeInteger(b.index) || ![b.open, b.high, b.low, b.close].every(Number.isFinite)
    || b.low > b.high || b.open < b.low || b.open > b.high || b.close < b.low || b.close > b.high || b.closed !== true)
    throw new RangeError('Некорректная закрытая свеча');
}
/** Возвращает выход на одной свече; без предположений о порядке OHLC внутри неё.
 * Если переданы проверенные младшие свечи, их порядок используется только для
 * определения первого достигнутого уровня. */
export function evaluateExitBar(
  x: ExitLevels, bar: ExecutionBar, lowerTimeframe?: readonly ExecutionBar[],
): ExitEvent | null {
  validateExitLevels(x);
  validateBar(bar);
  const stopAtOpen = x.side === 'long' ? bar.open <= x.stop : bar.open >= x.stop;
  const targetAtOpen = x.side === 'long' ? bar.open >= x.target : bar.open <= x.target;
  if (stopAtOpen || targetAtOpen) {
    return { reason: stopAtOpen ? 'stop' : 'target', price: bar.open, barIndex: bar.index,
      ambiguous: false, gap: bar.open !== (stopAtOpen ? x.stop : x.target), resolvedByLowerTimeframe: false };
  }
  const stopHit = x.side === 'long' ? bar.low <= x.stop : bar.high >= x.stop;
  const targetHit = x.side === 'long' ? bar.high >= x.target : bar.low <= x.target;
  if (!stopHit && !targetHit) return null;
  if (stopHit && targetHit && lowerTimeframe?.length) {
    let prev = -Infinity;
    for (const sub of lowerTimeframe) {
      validateBar(sub);
      if (sub.index <= prev || sub.low < bar.low || sub.high > bar.high)
        throw new RangeError('Несогласованные младшие свечи');
      prev = sub.index;
    }
    for (const sub of lowerTimeframe) {
      const event = evaluateExitBar(x, sub);
      if (event) return { ...event, barIndex: bar.index, ambiguous: event.ambiguous,
        resolvedByLowerTimeframe: !event.ambiguous };
    }
    // Недостаточное покрытие младшими свечами: консервативный стоп.
  }
  return { reason: stopHit ? 'stop' : 'target', price: stopHit ? x.stop : x.target,
    barIndex: bar.index, ambiguous: stopHit && targetHit, gap: false, resolvedByLowerTimeframe: false };
}
/** Рассматриваются только свечи после доступного сигнала и фактического входа. */
export function firstExit(
  x: ExitLevels, bars: readonly ExecutionBar[], entryBarIndex: number,
): ExitEvent | null {
  validateExitLevels(x);
  if (!Number.isSafeInteger(entryBarIndex)) throw new RangeError('Некорректный индекс входа');
  let prev = -Infinity;
  for (const bar of bars) {
    validateBar(bar);
    if (bar.index <= prev) throw new RangeError('Свечи не упорядочены');
    prev = bar.index;
    if (bar.index <= entryBarIndex) continue;
    const exit = evaluateExitBar(x, bar);
    if (exit) return exit;
  }
  return null;
}
