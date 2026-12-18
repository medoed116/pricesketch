import type { MoexCandle } from './moex';
import { getMoscowDate, moscowTimeToUnixSeconds } from './moscow-time';
import { intradaySeconds } from './instruments';
import type { Timeframe } from './instruments';

const secondsPerDay = 86400;
type AggregationFrame = Exclude<Timeframe, '1m' | 'D'>;

export function candleStart(time: number, frame: Timeframe): number {
  const duration = intradaySeconds[frame];
  if (duration) {
    // Внутридневные интервалы начинаются от полуночи в действующей зоне МСК +03:00.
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

/** Дополняет отсутствующие часовые интервалы OHLCV из наблюдавшихся минутных свечей. */
export function supplementMissingHourlyCandles(
  hourly: readonly MoexCandle[], minute: readonly MoexCandle[],
): MoexCandle[] {
  const observedMinutes = new Map<number, Set<number>>();
  for (const candle of minute) {
    const hour = candleStart(candle.time, '1h');
    let minutes = observedMinutes.get(hour);
    if (!minutes) observedMinutes.set(hour, minutes = new Set());
    minutes.add(candle.time);
  }

  const native = new Set(hourly.map(candle => candle.time));
  const derived = aggregateCandles(minute, '1h').filter(candle => {
    if (native.has(candle.time)) return false;
    const minutes = observedMinutes.get(candle.time);
    if (!minutes || minutes.size < 45) return false;
    const activeSegments = new Set([...minutes].map(time => Math.floor((time - candle.time) / 600)));
    return activeSegments.size >= 5;
  });
  return [...hourly, ...derived].sort((a, b) => a.time - b.time);
}
