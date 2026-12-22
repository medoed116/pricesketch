import { recordDebugEntry } from '../debug-log';
import { moscowTimeToUnixSeconds } from './moscow-time';

const baseUrl = 'https://iss.moex.com/iss';
const timeoutMs = 10_000;
const maxAttempts = 3;

const intervals = {
  '1m': 1,
  '10m': 10,
  '1h': 60,
  '1D': 24,
  '1W': 7,
  '1M': 31,
} as const;

export type MoexInterval = keyof typeof intervals;

export interface MoexCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export class RepeatedCandlePageError extends Error {
  constructor(readonly partialCandles: MoexCandle[]) {
    super('MOEX ISS повторила страницу свечей.');
    this.name = 'RepeatedCandlePageError';
  }
}

export interface MoexSecurity {
  ticker: string;
  shortName: string;
  name: string;
  primaryBoardId: string | null;
}

interface IssTable {
  columns: string[];
  data: unknown[][];
}

type IssTableName = 'candles' | 'securities' | 'series' | 'marketdata' | 'trades';

class MoexRequestError extends Error {
  constructor(message: string, readonly retryable = false, readonly retryAfterMs?: number) {
    super(message);
  }
}

// Политика фоновой загрузки передаётся явно: интерактивный клиент сохраняет прежние таймауты.
export interface MoexRetryPolicy {
  timeoutMs(attempt: number): number;
  delayMs(attempt: number, retryAfterMs?: number): number | null;
  sleep?(ms: number): Promise<void>;
  onRetry?(info: { url: URL; table: IssTableName; attempt: number; delayMs: number; reason: string }): void;
  onRecovery?(info: { url: URL; table: IssTableName; attempt: number }): void;
}

export function parseRetryAfter(value: string | null, now = Date.now()): number | undefined {
  if (value === null) return undefined;
  const text = value.trim();
  if (/^\d+$/.test(text)) return Number(text) * 1000;
  if (!/[A-Za-z]{3}/.test(text)) return undefined;
  const time = Date.parse(text);
  return Number.isFinite(time) ? Math.max(0, time - now) : undefined;
}

// ISS передаёт длинные номера сделок фьючерсов числами. Сохраняем исходные цифры до JSON.parse.
export function parseTradeJson(text: string): unknown {
  const tokens = /"(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;
  return JSON.parse(text.replace(tokens, token => /^-?\d{16,}$/.test(token) ? JSON.stringify(token) : token));
}

function readTable(payload: unknown, name: IssTableName): IssTable {
  const table = (payload as Partial<Record<IssTableName, IssTable>> | null)?.[name];
  if (!Array.isArray(table?.columns) || !table.columns.every((column) => typeof column === 'string')
    || !Array.isArray(table.data) || !table.data.every(Array.isArray)) {
    throw new MoexRequestError(`MOEX ISS вернула ответ без корректной таблицы ${name}.`);
  }

  return table;
}

async function requestTable(url: URL, name: IssTableName, attempt: number, attemptTimeout: number): Promise<IssTable> {
  const label = `GET ${url.pathname}${url.search} · попытка ${attempt}/${maxAttempts}`;
  recordDebugEntry('network', `Запрос MOEX ISS · ${label}`);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(new DOMException('Истекло время ожидания.', 'TimeoutError')), attemptTimeout);
  let status: number | undefined;
  let rowCount = 0;
  let detail = '';

  try {
    const response = await fetch(url, { signal: controller.signal });
    status = response.status;
    if (!response.ok) {
      const retryable = status === 408 || status === 429 || status >= 500;
      throw new MoexRequestError(`MOEX ISS вернула ошибку HTTP ${status}.`, retryable, parseRetryAfter(response.headers?.get('Retry-After') ?? null));
    }

    const payload = name === 'trades' ? parseTradeJson(await response.text()) : await response.json();
    const table = readTable(payload, name);
    rowCount = table.data.length;
    return table;
  } catch (error) {
    let problem: MoexRequestError;
    if (controller.signal.aborted) {
      problem = new MoexRequestError(`MOEX ISS не ответила за ${attemptTimeout / 1000} секунд.`, true);
    } else if (error instanceof MoexRequestError) {
      problem = error;
    } else if (error instanceof TypeError) {
      if (status === undefined) recordDebugEntry('error', `MOEX ISS · возможно CORS · ${label}`);
      problem = new MoexRequestError('Не удалось загрузить данные MOEX ISS. Проверьте подключение к сети.', true);
    } else {
      problem = new MoexRequestError('Не удалось прочитать JSON из ответа MOEX ISS.');
    }

    detail = ` · ${problem.message}`;
    throw problem;
  } finally {
    clearTimeout(timeout);
    const source = status === undefined ? 'нет HTTP-ответа' : `HTTP ${status}`;
    recordDebugEntry('network', `Ответ MOEX ISS · ${label} · ${source} · строк ${rowCount}${detail}`);
  }
}

export async function fetchTable(url: URL, name: IssTableName, policy?: MoexRetryPolicy): Promise<IssTable> {
  for (let attempt = 1; ; attempt++) {
    try {
      const table = await requestTable(url, name, attempt, policy?.timeoutMs(attempt) ?? timeoutMs);
      if (attempt > 1) policy?.onRecovery?.({ url, table: name, attempt });
      return table;
    } catch (error) {
      if (!(error instanceof MoexRequestError) || !error.retryable || attempt >= maxAttempts) throw error;
      if (policy) {
        const delay = policy.delayMs(attempt, error.retryAfterMs);
        if (delay === null) throw error;
        policy.onRetry?.({ url, table: name, attempt, delayMs: delay, reason: error.message });
        await (policy.sleep ? policy.sleep(delay) : new Promise<void>(resolve => setTimeout(resolve, delay)));
      }
    }
  }
}

function columnIndex(table: IssTable, column: string): number {
  const index = table.columns.indexOf(column);
  if (index === -1) throw new Error(`В ответе MOEX ISS отсутствует поле ${column}.`);
  return index;
}

function readNumber(value: unknown, column: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Некорректное числовое значение MOEX ISS в поле ${column}.`);
  }
  return value;
}

function readText(value: unknown, column: string): string {
  if (typeof value !== 'string') throw new Error(`Некорректное текстовое значение MOEX ISS в поле ${column}.`);
  return value;
}

export function boardPath(market: 'shares' | 'forts'): string {
  return market === 'shares' ? 'stock/markets/shares/boards/TQBR' : 'futures/markets/forts/boards/RFUD';
}

export async function getMarketClosed(ticker: string): Promise<boolean | undefined> {
  const url = new URL(`${baseUrl}/engines/${boardPath('shares')}/securities/${encodeURIComponent(ticker)}.json`);
  url.search = new URLSearchParams({
    'iss.meta': 'off', 'iss.only': 'marketdata', 'marketdata.columns': 'TRADINGSTATUS',
  }).toString();
  const table = await fetchTable(url, 'marketdata');
  const status = table.data[0]?.[table.columns.indexOf('TRADINGSTATUS')];
  if (status === 'C' || status === 'N') return true;
  if (status === 'T') return false;
}

export async function getCandles(
  ticker: string,
  interval: MoexInterval,
  from: string,
  till: string,
  market: 'shares' | 'forts' | 'index' = 'shares',
  onInvalid?: (time: unknown, reason: string) => void,
  acceptCandle?: (candle: MoexCandle) => boolean,
  policy?: MoexRetryPolicy,
): Promise<MoexCandle[]> {
  const symbol = ticker.trim().toUpperCase();
  if (!symbol || symbol === '.' || symbol === '..') throw new Error('Укажите тикер MOEX.');

  const path = market === 'index' ? 'stock/markets/index' : boardPath(market);
  const url = new URL(`${baseUrl}/engines/${path}/securities/${encodeURIComponent(symbol)}/candles.json`);
  url.search = new URLSearchParams({ 'iss.meta': 'off', interval: String(intervals[interval]), from, till }).toString();

  const candles = new Map<number, MoexCandle>();
  let start = 0;
  const pagesSeen = new Set<string>();

  while (true) {
    url.searchParams.set('start', String(start));
    const table = await fetchTable(url, 'candles', policy);
    if (table.data.length === 0) break;
    const signature = JSON.stringify(table.data);
    if (pagesSeen.has(signature)) {
      throw new RepeatedCandlePageError([...candles.values()].sort((a, b) => a.time - b.time));
    }
    pagesSeen.add(signature);

    const [begin, open, high, low, close, volume] = ['begin', 'open', 'high', 'low', 'close', 'volume']
      .map((column) => columnIndex(table, column));
    const previousCount = candles.size;
    let invalid = 0;
    for (const row of table.data) {
      try {
        const time = moscowTimeToUnixSeconds(readText(row[begin], 'begin'));
        const candle = {
          time,
          open: readNumber(row[open], 'open'),
          high: readNumber(row[high], 'high'),
          low: readNumber(row[low], 'low'),
          close: readNumber(row[close], 'close'),
          volume: market === 'index' && row[volume] == null ? 0 : readNumber(row[volume], 'volume'),
        };
        if (acceptCandle && !acceptCandle(candle)) {
          invalid++;
          continue;
        }
        candles.set(time, candle);
      } catch (error) {
        if (!onInvalid) throw error;
        invalid++;
        onInvalid(row[begin], error instanceof Error ? error.message : String(error));
      }
    }

    if (candles.size === previousCount && invalid < table.data.length) {
      throw new RepeatedCandlePageError([...candles.values()].sort((a, b) => a.time - b.time));
    }
    start += table.data.length;
  }

  return [...candles.values()].sort((left, right) => left.time - right.time);
}

export async function searchSecurities(query: string): Promise<MoexSecurity[]> {
  const text = query.trim();
  if (!text) return [];

  const url = new URL(`${baseUrl}/securities.json`);
  url.search = new URLSearchParams({ 'iss.meta': 'off', q: text }).toString();
  const table = await fetchTable(url, 'securities');
  if (table.data.length === 0) return [];

  const [ticker, shortName, name, board] = ['secid', 'shortname', 'name', 'primary_boardid']
    .map((column) => columnIndex(table, column));
  return table.data.map((row) => ({
    ticker: readText(row[ticker], 'secid'),
    shortName: readText(row[shortName], 'shortname'),
    name: readText(row[name], 'name'),
    primaryBoardId: row[board] === null ? null : readText(row[board], 'primary_boardid'),
  }));
}
