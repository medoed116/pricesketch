import { closedPrefix, epsilon, positiveInteger, validateInput } from './contracts';
import type { Pivot, PivotOptions, SmcInput } from './contracts';
import { PivotConfirmationCore, pivotParameters } from './pivot-core';
import { SyncIntegrity } from './bounded-sync';

export interface SmtInput extends SmcInput {
  /** Для страниц без журнала исправлений. Остальные входы сохраняют прежний формат ID. */
  historyRevision?: 'window-v1';
}

export interface SmtOptions {
  pivot: PivotOptions;
  correlation: 'positive' | 'inverse';
  toleranceSeconds: number;
  maxSpanSeconds: number;
}

type Kind = Pivot['kind'];
export interface SmtPoint {
  kind: Kind;
  time: number;
  price: number;
  confirmedAt: number;
  availableAt: number;
  segmentStart: number;
}

export interface SmtPair {
  a: SmtPoint;
  b: SmtPoint;
  anchorTime: number;
  confirmedAt: number;
  availableAt: number;
}

export interface SmtEvent {
  id: string;
  direction: 'bullish' | 'bearish';
  leader: 'a' | 'b';
  previous: SmtPair;
  current: SmtPair;
  availableAt: number;
}

export interface SmtResult {
  asOf: number;
  closedBars: { a: number; b: number };
  gaps: { a: number; b: number };
  unmatched: number;
  pending: number;
  stale: number;
  pairs: SmtPair[];
  events: SmtEvent[];
}

function collect(input: SmcInput, asOf: number, options: PivotOptions) {
  const { length, arrivals } = closedPrefix({ ...input, asOf });
  const points: Record<Kind, SmtPoint[]> = { high: [], low: [] };
  let core = new PivotConfirmationCore(input, options);
  let start = 0, gaps = 0;
  for (let i = 0; i < length; i++) {
    const bar = input.bars[i];
    if (i && input.bars[i - 1].closeTime !== bar.time) {
      start = i;
      gaps++;
      core = new PivotConfirmationCore(input, options);
    }
    // Внутренние индексы ядра относятся к сегменту, для SMT нужны только UTC и цена.
    for (const { kind, time, price, availableAt } of core.push(bar, arrivals[i])) {
      points[kind].push({ kind, time, price, confirmedAt: bar.closeTime, availableAt,
        segmentStart: input.bars[start].time });
    }
  }
  return { points, length, gaps };
}

function updated(input: SmcInput, previous: SmtPoint, current: SmtPoint): boolean {
  const delta = current.kind === 'high' ? current.price - previous.price : previous.price - current.price;
  return delta >= input.tickSize - epsilon(input, previous.price, current.price);
}

function source(input: SmcInput) {
  return [input.symbol, input.timeframe, input.version, input.tickSize];
}

// Якорь предыдущего pivot всегда присутствует в подтверждённом префиксе.
function windowRevision(input: SmtInput, previous: SmtPoint, current: SmtPoint, left: number): string {
  if (!input.historyRevision) return '';
  const { bars } = input;
  let lo = 0, hi = bars.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (bars[mid].time < previous.time) lo = mid + 1;
    else hi = mid;
  }
  const hash = new SyncIntegrity();
  for (let i = lo - left; i < bars.length && bars[i].closeTime <= current.confirmedAt; i++) {
    const { time, closeTime, open, high, low, close, volume } = bars[i];
    hash.add({ kind: 'root', value: JSON.stringify([time, closeTime, open, high, low, close, volume]) });
  }
  return hash.value;
}

export function smtDivergence(a: SmtInput, b: SmtInput, options: SmtOptions): SmtResult {
  validateInput(a);
  validateInput(b);
  if (a.symbol === b.symbol || a.timeframe !== b.timeframe || !options?.pivot)
    throw new RangeError('Expected two distinct symbols, one timeframe and pivot parameters');
  const { correlation, toleranceSeconds, maxSpanSeconds } = options;
  if (!['positive', 'inverse'].includes(correlation) || !Number.isSafeInteger(toleranceSeconds) || toleranceSeconds < 0)
    throw new RangeError('Invalid SMT correlation or tolerance');
  positiveInteger(maxSpanSeconds);
  const pivot = pivotParameters(options.pivot);
  const context = JSON.stringify(['smt-v1', source(a), source(b), pivot, correlation, toleranceSeconds, maxSpanSeconds]);
  const asOf = Math.min(a.asOf, b.asOf);
  const left = collect(a, asOf, pivot), right = collect(b, asOf, pivot);
  const result: SmtResult = {
    asOf, closedBars: { a: left.length, b: right.length }, gaps: { a: left.gaps, b: right.gaps },
    unmatched: 0, pending: 0, stale: 0, pairs: [], events: [],
  };

  for (const kind of ['low', 'high'] as const) {
    const xs = left.points[kind];
    const ys = right.points[correlation === 'positive' ? kind : kind === 'low' ? 'high' : 'low'];
    let previous: SmtPair | undefined;
    let i = 0, j = 0;
    while (i < xs.length && j < ys.length) {
      const x = xs[i], y = ys[j];
      // Покрытие ограничено подтверждением каждого pivot, без более поздних баров.
      // Начало встречного сегмента не убывает, поэтому ранний pivot можно отбросить.
      const disjoint = x.confirmedAt <= y.segmentStart || y.confirmedAt <= x.segmentStart;
      if (disjoint || Math.abs(x.time - y.time) > toleranceSeconds) {
        if (x.time < y.time) i++;
        else j++;
        result.unmatched++;
        previous = undefined;
        continue;
      }
      i++;
      j++;
      const current = { a: x, b: y, anchorTime: Math.max(x.time, y.time),
        confirmedAt: Math.max(x.confirmedAt, y.confirmedAt), availableAt: Math.max(x.availableAt, y.availableAt) };
      result.pairs.push(current);
      const prior = previous;
      previous = current;
      if (!prior || prior.a.segmentStart !== x.segmentStart || prior.b.segmentStart !== y.segmentStart) continue;
      if (x.time - prior.a.time > maxSpanSeconds || y.time - prior.b.time > maxSpanSeconds) {
        result.stale++;
        continue;
      }
      const movedA = updated(a, prior.a, x), movedB = updated(b, prior.b, y);
      if (movedA === movedB) continue;
      const identity = [context, kind, prior.a.time, prior.b.time, x.time, y.time];
      if (a.historyRevision || b.historyRevision) {
        identity.push('window-v1', windowRevision(a, prior.a, x, pivot.left), windowRevision(b, prior.b, y, pivot.left));
      }
      result.events.push({
        id: identity.join('/'),
        direction: kind === 'low' ? 'bullish' : 'bearish', leader: movedA ? 'a' : 'b',
        previous: prior, current, availableAt: current.availableAt,
      });
    }
    result.pending += xs.length - i + ys.length - j;
  }
  // Стабильная сортировка сохраняет приоритет low при одновременной доставке.
  result.pairs.sort((x, y) => x.availableAt - y.availableAt);
  result.events.sort((x, y) => x.availableAt - y.availableAt);
  return result;
}
