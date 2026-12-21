import { findInstrument, minuteGridVersion, usesMinuteGrid } from './instruments';
import type { Instrument, Timeframe } from './instruments';
import { loadDataVersion, loadMarketPage } from './market';
import type { MarketPage } from './market';
import { createRequestPool } from './request-pool';
import type { PriceSnapshot } from '../chart/price-view';

export interface PaneMarket {
  readonly ticker: Instrument['ticker'];
  readonly timeframe: Timeframe;
}
export interface PaneSnapshot extends PriceSnapshot {
  readonly updatedAt: string;
  readonly lastMinute?: number;
  readonly closed?: boolean;
}
type Loader = (market: PaneMarket, signal: AbortSignal) => Promise<PaneSnapshot>;
interface Source {
  version(signal: AbortSignal): Promise<number>;
  page(instrument: Instrument, frame: Timeframe, version: number, signal: AbortSignal): Promise<MarketPage>;
}
const defaultSource: Source = {
  version: loadDataVersion,
  page: (instrument, frame, version, signal) => loadMarketPage(instrument, frame, 0, signal, 'no-cache', version),
};

/** Shared in-flight requests for auxiliary views only. No IndexedDB writes. */
export function createPaneMarketSource(source: Source = defaultSource): Loader {
  const manifest = createRequestPool((_key: 'manifest', signal) => source.version(signal));
  const pages = createRequestPool(async (key: string, signal): Promise<PaneSnapshot> => {
    const [versionString, ticker, frame] = key.split('/');
    const version = Number(versionString);
    const instrument = findInstrument(ticker);
    if (!instrument) throw new Error('Неизвестный инструмент');
    const timeframe = frame as Timeframe;
    const page = await source.page(instrument, timeframe, version, signal);
    if (page.dataVersion !== version || (usesMinuteGrid(timeframe) && page.minuteGridVersion !== minuteGridVersion))
      throw new Error('Версия данных изменилась');
    // Shared snapshots are immutable at runtime as well as at the type boundary.
    return Object.freeze({
      ticker: instrument.ticker, timeframe, dataVersion: version, updatedAt: page.updatedAt,
      lastMinute: page.lastMinute, closed: page.closed,
      candles: Object.freeze(page.candles.map(c => Object.freeze({ ...c }))),
    });
  });
  return async (market, signal) => {
    const version = await manifest.request('manifest', signal);
    return pages.request(`${version}/${market.ticker}/${market.timeframe}`, signal);
  };
}

export type PaneMarketState =
  | { readonly phase: 'idle' }
  | { readonly phase: 'loading' | 'ready' | 'error'; readonly market: PaneMarket;
      readonly snapshot?: PaneSnapshot; readonly error?: string };

export function createPaneMarketController(load: Loader, publish: (state: PaneMarketState) => void) {
  let state: PaneMarketState = { phase: 'idle' };
  let current: AbortController | undefined;
  let disposed = false;
  let running: Promise<void> | undefined;
  function emit(next: PaneMarketState) { state = next; publish(next); }
  function cancel() {
    const old = current;
    current = undefined;
    running = undefined;
    old?.abort();
  }
  function same(a: PaneMarket, b: PaneMarket) {
    return a.ticker === b.ticker && a.timeframe === b.timeframe;
  }
  function begin(market: PaneMarket, previous?: PaneSnapshot): Promise<void> {
    cancel();
    const controller = new AbortController();
    current = controller;
    const selection = { ...market };
    const active = () => !disposed && current === controller && !controller.signal.aborted;
    emit({ phase: 'loading', market: selection, snapshot: previous });
    const work = Promise.resolve().then(() => {
      if (!active()) return undefined;
      return load(selection, controller.signal);
    }).then(snapshot => {
      if (!active() || !snapshot) return;
      if (!same(selection, snapshot)) throw new Error('Ответ для другого инструмента или таймфрейма');
      if (previous && (snapshot.dataVersion < previous.dataVersion ||
        (snapshot.dataVersion === previous.dataVersion && Date.parse(snapshot.updatedAt) < Date.parse(previous.updatedAt)))) {
        throw new Error('Получен устаревший снимок');
      }
      emit({ phase: 'ready', market: selection, snapshot });
    }).catch(error => {
      if (active()) emit({ phase: 'error', market: selection, snapshot: previous,
        error: error instanceof Error ? error.message : String(error) });
    }).finally(() => {
      if (current === controller) { current = undefined; running = undefined; }
    });
    running = work;
    return work;
  }
  return {
    select(market: PaneMarket): Promise<void> {
      if (disposed) return Promise.resolve();
      if (state.phase !== 'idle' && same(state.market, market)) {
        if (running) return running;
        if (state.phase === 'ready') return Promise.resolve();
        return begin(market, state.snapshot);
      }
      return begin(market);
    },
    refresh(): Promise<void> {
      if (disposed || state.phase === 'idle') return Promise.resolve();
      return running ?? begin(state.market, state.snapshot);
    },
    dispose(): void { if (!disposed) { disposed = true; cancel(); state = { phase: 'idle' }; } },
    state: () => state,
  };
}
