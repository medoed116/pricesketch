import { findInstrument, minuteGridVersion, usesMinuteGrid } from './instruments';
import type { Instrument, Timeframe } from './instruments';
import { combineCandles, loadDataVersion, loadMarketPage } from './market';
import type { MarketPage } from './market';
import { createRequestPool } from './request-pool';
import { saveHistory } from './market-storage';
import type { PriceSnapshot } from '../chart/price-view';

export interface PaneMarket {
  readonly ticker: Instrument['ticker'];
  readonly timeframe: Timeframe;
}
export interface PaneSnapshot extends PriceSnapshot {
  readonly updatedAt: string;
  readonly lastMinute?: number;
  readonly closed?: boolean;
  readonly pages?: number;
  readonly nextPage?: number;
}
type Operation = 'refresh' | 'earlier';
type Loader = (market: PaneMarket, signal: AbortSignal, previous?: PaneSnapshot, operation?: Operation) => Promise<PaneSnapshot>;
interface Source {
  version(signal: AbortSignal): Promise<number>;
  page(instrument: Instrument, frame: Timeframe, version: number, signal: AbortSignal, page: number | 'tail'): Promise<MarketPage>;
}
const defaultSource: Source = {
  version: loadDataVersion,
  page: (instrument, frame, version, signal, page) => loadMarketPage(instrument, frame, page, signal, 'no-cache', version),
};

/** Shared in-flight auxiliary requests and the existing versioned candle cache. */
export function createPaneMarketSource(source: Source = defaultSource): Loader {
  const manifest = createRequestPool((_key: 'manifest', signal) => source.version(signal));
  const pages = createRequestPool(async (key: string, signal): Promise<PaneSnapshot> => {
    const [versionString, ticker, frame, pageString] = key.split('/');
    const version = Number(versionString);
    const instrument = findInstrument(ticker);
    if (!instrument) throw new Error('Неизвестный инструмент');
    const timeframe = frame as Timeframe;
    const index = pageString === 'tail' ? 'tail' : Number(pageString);
    const page = await source.page(instrument, timeframe, version, signal, index);
    if (page.dataVersion !== version || (usesMinuteGrid(timeframe) && page.minuteGridVersion !== minuteGridVersion))
      throw new Error('Версия данных изменилась');
    return Object.freeze({
      ticker: instrument.ticker, timeframe, dataVersion: version, updatedAt: page.updatedAt,
      lastMinute: page.lastMinute, closed: page.closed, pages: page.pages,
      nextPage: index === 'tail' ? 1 : index + 1,
      candles: Object.freeze(page.candles.map(c => Object.freeze({ ...c }))),
    });
  });
  function merge(earlier: PaneSnapshot, later: PaneSnapshot, nextPage: number): PaneSnapshot {
    return Object.freeze({ ...later, nextPage,
      candles: Object.freeze(combineCandles([...earlier.candles], [...later.candles])) });
  }
  // Replace the authoritative overlapping suffix, rather than keeping candles
  // removed from a revised publication.
  function refreshWith(previous: PaneSnapshot, latest: PaneSnapshot): PaneSnapshot {
    if (Date.parse(latest.updatedAt) < Date.parse(previous.updatedAt)) throw Error('Получен устаревший снимок');
    if (Date.parse(latest.updatedAt) === Date.parse(previous.updatedAt)) return previous;
    const first = latest.candles[0]?.time;
    if (first === undefined || first > (previous.candles.at(-1)?.time ?? -Infinity)) return latest;
    const prefix = previous.candles.filter(candle => candle.time < first);
    return Object.freeze({ ...latest, nextPage: 1,
      candles: Object.freeze([...prefix, ...latest.candles]) });
  }
  const load: Loader = async (market, signal, previous, operation = 'refresh') => {
    const version = await manifest.request('manifest', signal);
    const request = (page: number | 'tail') => pages.request(`${version}/${market.ticker}/${market.timeframe}/${page}`, signal);
    if (!previous || previous.dataVersion !== version) return request(0);
    if (operation === 'earlier') {
      if (previous.nextPage === undefined || previous.pages === undefined || previous.nextPage >= previous.pages) return previous;
      // After a fresh publication, pages can shift. Scan at most four
      // overlapping pages per action and never join different publications.
      let history = previous;
      for (let attempt = 0; attempt < 4 && history.nextPage! < history.pages!; attempt++) {
        const page = await request(history.nextPage!);
        if (page.updatedAt !== history.updatedAt || page.pages !== history.pages)
          throw Error('История обновилась. Сначала обновите котировки.');
        const first = history.candles[0]?.time;
        history = merge(page, history, history.nextPage! + 1);
        if (history.candles[0]?.time < (first ?? Infinity)) break;
      }
      return history;
    }
    // Same-version refresh uses tail, with a page-zero recovery for gaps
    // or an unavailable tail. A cancelled consumer never starts a fallback.
    let latest: PaneSnapshot;
    try {
      latest = await request('tail');
    } catch (error) {
      if (signal.aborted) throw error;
      latest = await request(0);
      return refreshWith(previous, latest);
    }
    if ((latest.candles[0]?.time ?? Infinity) > (previous.candles.at(-1)?.time ?? -Infinity))
      latest = await request(0);
    return refreshWith(previous, latest);
  };
  // Injected sources remain pure and deterministic in unit tests. The app
  // shares only validated market history, never drawing or portfolio storage.
  return async (market, signal, previous, operation) => {
    const snapshot = await load(market, signal, previous, operation);
    if (signal.aborted) throw signal.reason;
    if (source !== defaultSource || snapshot === previous || snapshot.pages === undefined || snapshot.nextPage === undefined)
      return snapshot;
    const key = `${market.ticker}/${market.timeframe}${usesMinuteGrid(market.timeframe) ? `@${minuteGridVersion}` : ''}`;
    const saved = await saveHistory(key, {
      dataVersion: snapshot.dataVersion, updatedAt: snapshot.updatedAt, pages: snapshot.pages,
      nextPage: snapshot.nextPage, lastMinute: snapshot.lastMinute, closed: snapshot.closed,
      minuteGridVersion: usesMinuteGrid(market.timeframe) ? minuteGridVersion : undefined,
      candles: [...snapshot.candles],
    }, snapshot.dataVersion);
    if (signal.aborted) throw signal.reason;
    if (!saved) return snapshot;
    // Do not adopt a publication not observed by this controller's request:
    // cache writes may have raced with A. On the next refresh it will catch up.
    if (saved.updatedAt !== snapshot.updatedAt || saved.dataVersion !== snapshot.dataVersion) return snapshot;
    return Object.freeze({ ...snapshot, pages: saved.pages, nextPage: saved.nextPage,
      candles: Object.freeze(saved.candles.map(candle => Object.freeze({ ...candle }))) });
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
  function begin(market: PaneMarket, previous?: PaneSnapshot, operation: Operation = 'refresh'): Promise<void> {
    cancel();
    const controller = new AbortController();
    current = controller;
    const selection = { ...market };
    const active = () => !disposed && current === controller && !controller.signal.aborted;
    emit({ phase: 'loading', market: selection, snapshot: previous });
    const work = Promise.resolve().then(() => {
      if (!active()) return undefined;
      return load(selection, controller.signal, previous, operation);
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
    loadEarlier(): Promise<void> {
      if (disposed || state.phase === 'idle' || !state.snapshot || state.snapshot.nextPage === undefined ||
        state.snapshot.pages === undefined || state.snapshot.nextPage >= state.snapshot.pages) return Promise.resolve();
      return running ?? begin(state.market, state.snapshot, 'earlier');
    },
    dispose(): void { if (!disposed) { disposed = true; cancel(); state = { phase: 'idle' }; } },
    state: () => state,
  };
}
