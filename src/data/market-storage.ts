import { defaultFavorites, findInstrument, instruments, timeframes } from './instruments';
import type { Instrument, Timeframe } from './instruments';
import { combineCandles, loadDataVersion } from './market';
import type { MarketPage } from './market';

const preferencesKey = 'replicatw.market.preferences';
const store = 'candles';

export interface Preferences {
  ticker: Instrument['ticker'];
  timeframe: Timeframe;
  tickerOrder?: string[];
  favorites: Instrument['ticker'][];
}

export interface CachedHistory extends MarketPage {
  nextPage: number;
}

export function readPreferences(): Preferences {
  const defaults: Preferences = { ticker: 'IRUS.P', timeframe: '1h', favorites: [...defaultFavorites] };

  try {
    const saved = JSON.parse(localStorage.getItem(preferencesKey) ?? 'null') as Partial<Preferences> | null;
    if (!saved) return defaults;
    return {
      ticker: findInstrument(saved.ticker)?.ticker ?? defaults.ticker,
      timeframe: saved.timeframe && timeframes.includes(saved.timeframe) ? saved.timeframe : defaults.timeframe,
      tickerOrder: Array.isArray(saved.tickerOrder) ? saved.tickerOrder.filter(value => typeof value === 'string') : undefined,
      favorites: Array.isArray(saved.favorites)
        ? [...new Set(saved.favorites.filter(ticker => findInstrument(ticker)))]
        : defaults.favorites,
    };
  } catch {
    return defaults;
  }
}

export function savePreferences(preferences: Preferences): void {
  try {
    localStorage.setItem(preferencesKey, JSON.stringify(preferences));
  } catch {
    // Экран доступен и при выключенном локальном хранилище.
  }
}

let database: Promise<IDBDatabase | undefined> | undefined;
function openDatabase(): Promise<IDBDatabase | undefined> {
  database ??= new Promise<IDBDatabase | undefined>(resolve => {
    const request = indexedDB.open('replicatw.market', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(store);
    request.onsuccess = () => resolve(request.result);
    request.onerror = request.onblocked = () => resolve(undefined);
  }).catch(() => undefined);
  return database;
}

const versionKey = '__dataVersion';

/** Atomic cache conflict policy. Do not resurrect stale publications or
 * discard a contiguous older prefix merely because another pane is shallow. */
export function reconcileCachedHistory(previous: CachedHistory | undefined, incoming: CachedHistory): CachedHistory {
  if (!previous?.candles?.length || previous.dataVersion !== incoming.dataVersion) return incoming;
  const oldStamp = Date.parse(previous.updatedAt), stamp = Date.parse(incoming.updatedAt);
  if (!Number.isFinite(oldStamp)) return incoming;
  if (oldStamp > stamp) return previous;
  const oldFirst = previous.candles[0].time, oldLast = previous.candles.at(-1)!.time;
  const first = incoming.candles[0].time, last = incoming.candles.at(-1)!.time;
  const overlaps = first <= oldLast && oldFirst <= last;
  if (oldStamp === stamp) {
    if (!overlaps || previous.pages !== incoming.pages) return oldLast > last ? previous : incoming;
    return { ...incoming, nextPage: Math.max(previous.nextPage, incoming.nextPage),
      candles: combineCandles(previous.candles, incoming.candles) };
  }
  if (!overlaps || oldFirst >= first) return incoming;
  return { ...incoming, nextPage: 1,
    candles: [...previous.candles.filter(candle => candle.time < first), ...incoming.candles] };
}

async function versionedStore(db: IDBDatabase, version: number, key?: string, history?: CachedHistory): Promise<CachedHistory | undefined> {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(store, 'readwrite');
    const candles = transaction.objectStore(store);
    let result: CachedHistory | undefined;
    const request = candles.get(versionKey);
    request.onsuccess = () => {
      // A response started before a data-version change cannot roll back
      // the cache, even if it completes after the newer transaction.
      if (typeof request.result === 'number' && request.result > version) return;
      if (request.result !== version) {
        candles.clear();
        candles.put(version, versionKey);
        if (key && history && history.dataVersion === version) {
          result = history;
          candles.put(history, key);
        }
      } else if (key) {
        const cached = candles.get(key);
        cached.onsuccess = () => {
          const previous = cached.result as CachedHistory | undefined;
          if (history && history.dataVersion === version) {
            result = reconcileCachedHistory(previous, history);
            candles.put(result, key);
          } else result = previous;
        };
      }
    };
    transaction.oncomplete = () => resolve(result?.dataVersion === version ? result : undefined);
    transaction.onerror = transaction.onabort = () => reject(transaction.error);
  });
}

export async function clearCandleCache(): Promise<boolean> {
  try {
    const db = await openDatabase();
    if (!db) return false;
    return await new Promise<boolean>(resolve => {
      const transaction = db.transaction(store, 'readwrite');
      transaction.objectStore(store).clear();
      transaction.oncomplete = () => resolve(true);
      transaction.onerror = transaction.onabort = () => resolve(false);
    });
  } catch {
    return false;
  }
}

export async function readHistory(key: string, versionHint?: number): Promise<CachedHistory | undefined> {
  try {
    const version = versionHint ?? await loadDataVersion();
    const db = await openDatabase();
    return db ? await versionedStore(db, version, key) : undefined;
  } catch {
    return undefined;
  }
}

export async function saveHistory(key: string, history: CachedHistory, versionHint?: number): Promise<CachedHistory | undefined> {
  try {
    const version = versionHint ?? await loadDataVersion();
    const db = await openDatabase();
    if (db && history.dataVersion === version) return await versionedStore(db, version, key, history);
  } catch {
    // Сетевой ответ уже отображён на экране.
  }
  return undefined;
}
