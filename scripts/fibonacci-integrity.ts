import { aggregateCandles, candleStart } from '../src/data/aggregate';
import { intradaySeconds, type Timeframe } from '../src/data/instruments';
import type { MoexCandle } from '../src/data/moex';

const comparable = (a: MoexCandle, b: MoexCandle) =>
  a.open === b.open && a.high === b.high && a.low === b.low && a.close === b.close
  && Math.abs(a.volume - b.volume) <= Math.max(1e-8, Math.abs(b.volume) * 1e-8);

/**
 * Cross-check 1m source against independently fetched native MOEX 10m candles.
 * Only compare full ten-minute windows inside the minute-history coverage.
 * A missing 1m bar is not by itself a gap: there may have been no trades.
 */
export function disputedTenMinuteWindows(minutes: readonly MoexCandle[], nativeTen: readonly MoexCandle[]): Set<number> {
  const disputed = new Set<number>();
  if (!minutes.length) return disputed;
  const first = minutes[0].time;
  const last = minutes[minutes.length - 1].time;
  const derived = new Map(aggregateCandles(minutes, '10m').map(bar => [bar.time, bar]));
  for (const native of nativeTen) {
    if (native.time < first || native.time + 9 * 60 > last) continue;
    const candidate = derived.get(native.time);
    if (!candidate || !comparable(candidate, native)) disputed.add(native.time);
  }
  return disputed;
}

/** Reject only disputed Fibonacci buckets and the truncated start/end of the fetched 1m range. */
export function verifiedFibonacciCandles(
  minutes: readonly MoexCandle[], nativeTen: readonly MoexCandle[],
  frame: Timeframe, disputed = disputedTenMinuteWindows(minutes, nativeTen), includeLatestPartial = false,
): MoexCandle[] {
  if (!minutes.length) return [];
  const duration = intradaySeconds[frame];
  if (!duration) throw new Error('Expected an intraday timeframe');
  const first = minutes[0].time;
  const last = minutes[minutes.length - 1].time;
  const disputedParents = new Set<number>();
  for (const time of disputed) {
    // A native 10m candle can overlap two Fibonacci buckets.
    for (let t = time; t < time + 600; t += 60) disputedParents.add(candleStart(t, frame));
  }
  return aggregateCandles(minutes, frame as Exclude<Timeframe, '1m' | 'D'>)
    .filter(bar => bar.time >= first && (bar.time + duration - 60 <= last || (includeLatestPartial && bar.time === candleStart(last, frame))) && !disputedParents.has(bar.time));
}
