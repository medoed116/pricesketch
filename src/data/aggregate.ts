import type { MoexCandle } from './moex';
import { getMoscowDate, moscowTimeToUnixSeconds } from './moscow-time';
import { intradaySeconds } from './instruments';
import type { Timeframe } from './instruments';

const secondsPerDay = 86400;
type AggregationFrame = Exclude<Timeframe, '1m' | 'D'>;

export function candleStart(time: number, frame: Timeframe): number {
  const duration = intradaySeconds[frame];
  if (duration) {
    // Minute Fibonacci frames use a continuous UTC-epoch grid, shifted to MSK.
    // Do not reset at midnight or at session boundaries. Preserve legacy frames.
    const offset = 3 * 3600;
    return Math.floor((time + offset) / duration) * duration - offset;
  }

  const day = getMoscowDate(new Date(time * 1000));
  const date = new Date(day + 'T00:00:00Z');
  if (frame === 'M') date.setUTCDate(1);
  if (frame === 'W') date.setTime(date.getTime() - ((date.getUTCDay() + 6) % 7) * secondsPerDay * 1000);
  return moscowTimeToUnixSeconds(date.toISOString().slice(0, 10) + ' 00:00:00');
}

export function aggregateCandles(candles: readonly MoexCandle[], frame: AggregationFrame): MoexCandle[] {
  const result: MoexCandle[] = [];

  for (const candle of candles) {
    const time = candleStart(candle.time, frame);
    const previous = result.at(-1);
    if (previous?.time !== time) {
      result.push({ ...candle, time });
      continue;
    }
    previous.high = Math.max(previous.high, candle.high);
    previous.low = Math.min(previous.low, candle.low);
    previous.close = candle.close;
    previous.volume += candle.volume;
  }
  return result;
}

export interface HourlyRecovery {
  candles: MoexCandle[];
  added: number;
  /** Hours with source trades but without enough observations for complete OHLCV. */
  uncertainHours: Set<number>;
}

/** Derive OHLCV only when every minute slot is observed; never infer no-trade minutes. */
export function recoverHourlyCandles(
  hourly: readonly MoexCandle[], minute: readonly MoexCandle[], tenMinute: readonly MoexCandle[] = [],
): HourlyRecovery {
  const observed = new Map<number, Set<number>>();
  const observedTen = new Map<number, Set<number>>();
  const evidence = new Set<number>();
  for (const candle of minute) {
    const hour = candleStart(candle.time, '1h');
    evidence.add(hour);
    let times = observed.get(hour);
    if (!times) observed.set(hour, times = new Set());
    times.add(candle.time);
  }
  for (const candle of tenMinute) {
    const hour = candleStart(candle.time, '1h');
    evidence.add(hour);
    let starts = observedTen.get(hour);
    if (!starts) observedTen.set(hour, starts = new Set());
    starts.add(candle.time);
  }

  const native = new Set(hourly.map(candle => candle.time));
  const fullMinutes = (time: number) => {
    const times = observed.get(time);
    return times?.size === 60 && Array.from({ length: 60 }, (_, offset) => times.has(time + offset * 60)).every(Boolean);
  };
  const fullTenMinutes = (time: number) => {
    const starts = observedTen.get(time);
    return starts?.size === 6 && Array.from({ length: 6 }, (_, offset) => starts.has(time + offset * 600)).every(Boolean);
  };
  const derivedMinute = aggregateCandles(minute, '1h').filter(candle => {
    if (native.has(candle.time)) return false;
    return fullMinutes(candle.time);
  });
  const derivedTen = aggregateCandles(tenMinute, '1h').filter(candle => !native.has(candle.time)
    && !derivedMinute.some(minuteCandle => minuteCandle.time === candle.time) && fullTenMinutes(candle.time));
  const derived = [...derivedMinute, ...derivedTen];
  const recovered = new Set(derived.map(candle => candle.time));
  return {
    candles: [...hourly, ...derived].sort((a, b) => a.time - b.time),
    added: derived.length,
    uncertainHours: new Set([...evidence].filter(hour => !native.has(hour) && !recovered.has(hour))),
  };
}

/** Parent OHLCV is withheld if any contributing hour is known to be incomplete. */
export function aggregateConfirmedHigherCandles(hourly: readonly MoexCandle[], uncertainHours: ReadonlySet<number>, frame: '3h' | '4h'): MoexCandle[] {
  const uncertainParents = new Set([...uncertainHours].map(hour => candleStart(hour, frame)));
  return aggregateCandles(hourly, frame).filter(candle => !uncertainParents.has(candle.time));
}
