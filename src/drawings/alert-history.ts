import { loadMarketPage } from '../data/market';
import type { MarketPage } from '../data/market';
import type { Instrument, Timeframe } from '../data/instruments';
import { logicalToTime, timeToLogical } from './timeline';
import type { Drawing } from './model';

export function alertFrame(line: Drawing): Timeframe | undefined {
  if (line.type === 'fib-extension' || line.type === 'fib-retracement') return;
  const [a, b] = line.points;
  if (b && a.time !== b.time && (a.price !== b.price || line.type === 'disjoint-channel')) return line.alert?.frame;
}

export async function extendAlertHistory(
  instrument: Instrument, frame: Timeframe, first: MarketPage, oldest: number, signal: AbortSignal,
) {
  const pages: MarketPage[] = [first];
  for (let index = 1; index < first.pages && pages.at(-1)!.candles[0].time > oldest; index++) {
    const page = await loadMarketPage(instrument, frame, index, signal, 'no-store', first.dataVersion);
    if (page.updatedAt !== first.updatedAt || page.pages !== first.pages) throw new Error('Снимок данных обновился во время проверки оповещений');
    pages.push(page);
  }
  return pages.reverse().flatMap(page => page.candles);
}

export async function loadAlertScale(
  instrument: Instrument, frame: Timeframe, lines: readonly Drawing[], signal: AbortSignal, snapshot: MarketPage, earliest: number, minutes?: MarketPage["candles"],
) {
  const oldest = Math.min(earliest, ...lines.map(line => Math.min(...line.points.map(point => point.time))));
  if (frame === '1m' && minutes?.length && minutes[0].time <= oldest) {
    return Object.assign((time:number)=>timeToLogical(minutes, frame, time), {inverse:(index:number)=>logicalToTime(minutes, frame, index)});
  }
  const first = await loadMarketPage(instrument, frame, 0, signal, 'no-store', snapshot.dataVersion);
  if (first.updatedAt !== snapshot.updatedAt) throw Error('Шкала относится к другому снимку');
  const bars = await extendAlertHistory(instrument, frame, first, oldest, signal);
  return Object.assign((time: number) => timeToLogical(bars, frame, time), {inverse: (index:number) => logicalToTime(bars, frame, index)});
}
