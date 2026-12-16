import { candleStart } from './aggregate';
import { candleCloseTime } from './candle-close';
import { findInstrument, minuteGridVersion, timeframes, usesMinuteGrid } from './instruments';
import type { Instrument, Timeframe } from './instruments';
import { firstChangedCandle, loadDataVersion, loadMarketPage } from './market';
import type { MarketPage } from './market';
import { validateInput } from '../trading-intelligence/smc/contracts';
import type { SmcBar } from '../trading-intelligence/smc/contracts';
import type { SmtInput } from '../trading-intelligence/smc/smt';

type Leg = { ticker: Instrument['ticker']; tickSize: number };
export interface SmtMarketRequest {
  a: Leg;
  b: Leg;
  frame: Timeframe;
  depth: number;
  minCommonBars: number;
  maxAgeSeconds: number;
}

interface Snapshot {
  ticker: string;
  frame: Timeframe;
  page: MarketPage;
  receivedAt: number;
}

type Reason = 'selection' | 'version' | 'snapshot' | 'stale' | 'grid' | 'invalid' | 'coverage' | 'cancelled' | 'unavailable';
type Series = SmtInput & { receivedAt: number };
interface BoundaryConflict {
  ticker: string;
  time: number;
  cause: 'at-scheduled-close' | 'after-scheduled-close';
}
export type SmtMarketResult =
  | { status: 'unknown'; reason: Reason; diagnostics?: { commonBars: number; conflicts: BoundaryConflict[] } }
  | { status: 'ready'; a: Series; b: Series; updatedAt: number; commonBars: number; lastCommonClose: number };

const unknown = (reason: Reason) => ({ status: 'unknown', reason } as const);

function valid(request: SmtMarketRequest) {
  const { a, b, frame, depth, minCommonBars, maxAgeSeconds } = request;
  return a.ticker !== b.ticker && timeframes.includes(frame)
    && [a, b].every(x => findInstrument(x.ticker) && Number.isFinite(x.tickSize) && x.tickSize > 0)
    && Number.isSafeInteger(depth) && depth <= 500 && depth >= minCommonBars
    && Number.isSafeInteger(minCommonBars) && minCommonBars >= 5
    && Number.isSafeInteger(maxAgeSeconds) && maxAgeSeconds > 0;
}

function prepare(snapshot: Snapshot, request: SmtMarketRequest, leg: Leg, version: number, asOf: number,
  conflicts: BoundaryConflict[]): Series | Reason {
  const { page, receivedAt, frame } = snapshot;
  const { candles, updatedAt, lastMinute } = page;
  if (snapshot.ticker !== leg.ticker || frame !== request.frame) return 'selection';
  if (page.dataVersion !== version || (usesMinuteGrid(frame) && page.minuteGridVersion !== minuteGridVersion)) return 'version';
  const stamp = Date.parse(updatedAt) / 1000;
  if (!Number.isFinite(stamp) || !updatedAt.endsWith('Z') || !Number.isFinite(receivedAt)
    || stamp > receivedAt || receivedAt > asOf || (lastMinute !== undefined &&
      (!Number.isSafeInteger(lastMinute) || lastMinute % 60 || lastMinute > receivedAt))) return 'snapshot';
  if (asOf - stamp > request.maxAgeSeconds) return 'stale';
  if (!candles.length || candles.length > 500) return 'invalid';

  const bars: SmcBar[] = [];
  let end = -Infinity;
  for (let i = Math.max(0, candles.length - request.depth); i < candles.length; i++) {
    const candle = candles[i], { time } = candle;
    if (!Number.isSafeInteger(time) || time > receivedAt || time < end
      || (i > 0 && time <= candles[i - 1].time) || candleStart(time, frame) !== time) return 'grid';
    end = candleCloseTime(time, frame);
    if (!Number.isSafeInteger(end)) return 'grid';
    if (end <= time) {
      // Продолжаем только для диагностики. Вся пара будет отклонена до передачи в ядро.
      conflicts.push({ ticker: leg.ticker, time, cause: end === time ? 'at-scheduled-close' : 'after-scheduled-close' });
      continue;
    }
    // Последний бар без наблюдения за правой границей остаётся неподтверждённым.
    if (end <= stamp && (i + 1 < candles.length || (lastMinute !== undefined && lastMinute >= end))) {
      bars.push({ ...candle, closeTime: end, availableAt: receivedAt, closed: true });
    }
  }
  const input: Series = { symbol: leg.ticker, tickSize: leg.tickSize, timeframe: frame, asOf, receivedAt,
    version: JSON.stringify([version, page.minuteGridVersion]), historyRevision: 'window-v1', bars };
  validateInput(input);
  return input;
}

export function synchronizeSmt(request: SmtMarketRequest, left: Snapshot, right: Snapshot,
  version: number, asOf: number): SmtMarketResult {
  if (!valid(request)) return unknown('selection');
  if (!Number.isSafeInteger(version) || version < 1) return unknown('version');
  if (!Number.isFinite(asOf) || left.page.updatedAt !== right.page.updatedAt) return unknown('snapshot');
  try {
    const conflicts: BoundaryConflict[] = [];
    const a = prepare(left, request, request.a, version, asOf, conflicts);
    if (typeof a === 'string') return unknown(a);
    const b = prepare(right, request, request.b, version, asOf, conflicts);
    if (typeof b === 'string') return unknown(b);

    // Пересечение нужно только для проверки покрытия. Ядро получает все бары.
    let i = 0, j = 0, commonBars = 0, run = 0, longest = 0, lastCommonClose = -Infinity;
    while (i < a.bars.length && j < b.bars.length) {
      const x = a.bars[i], y = b.bars[j];
      if (x.closeTime <= y.time) { i++; continue; }
      if (y.closeTime <= x.time) { j++; continue; }
      if (x.time !== y.time || x.closeTime !== y.closeTime) return unknown('grid');
      run = lastCommonClose === x.time ? run + 1 : 1;
      longest = Math.max(longest, run);
      lastCommonClose = x.closeTime;
      commonBars++;
      i++;
      j++;
    }
    if (conflicts.length) return { status: 'unknown', reason: 'grid', diagnostics: { commonBars, conflicts } };
    if (longest < request.minCommonBars) return unknown('coverage');
    if (asOf - lastCommonClose > request.maxAgeSeconds) return unknown('stale');
    return { status: 'ready', a, b, updatedAt: Date.parse(left.page.updatedAt) / 1000, commonBars, lastCommonClose };
  } catch {
    return unknown('invalid');
  }
}

const source = { version: loadDataVersion, page: loadMarketPage, now: () => Date.now() / 1000 };

export function createSmtMarketLoader(api = source) {
  let cache: Snapshot[] = [];
  let active: { key: string; controller: AbortController; result: Promise<SmtMarketResult> } | undefined;

  async function read(leg: Leg, frame: Timeframe, version: number, signal: AbortSignal): Promise<Snapshot> {
    const { ticker } = leg;
    const instrument = findInstrument(ticker)!;
    const previous = cache.find(x => x.ticker === ticker && x.frame === frame && x.page.dataVersion === version);
    let expectedStamp: string | undefined;
    if (previous) {
      const tail = await api.page(instrument, frame, 'tail', signal, 'no-cache', version);
      signal.throwIfAborted();
      expectedStamp = tail.updatedAt;
      const old = previous.page;
      if (tail.updatedAt === old.updatedAt) {
        const suffix = old.candles.slice(-16);
        if (tail.dataVersion !== version || tail.minuteGridVersion !== old.minuteGridVersion
          || tail.pages !== old.pages || tail.lastMinute !== old.lastMinute || tail.candles.length !== suffix.length
          || firstChangedCandle(suffix, tail.candles, 0) !== suffix.length) throw new Error('Снимок изменён без новой метки');
        return previous;
      }
      if (Date.parse(tail.updatedAt) < Date.parse(old.updatedAt)) throw new Error('Устаревший снимок');
    }
    const page = await api.page(instrument, frame, 0, signal, 'no-cache', version);
    if (previous && page.updatedAt !== expectedStamp) throw new Error('Устаревшая страница');
    return { ticker, frame, page, receivedAt: api.now() };
  }

  async function run(request: SmtMarketRequest, controller: AbortController): Promise<SmtMarketResult> {
    const { signal } = controller;
    try {
      const version = await api.version(signal);
      signal.throwIfAborted();
      const [a, b] = await Promise.all([request.a, request.b].map(leg => read(leg, request.frame, version, signal)));
      signal.throwIfAborted();
      const current = await api.version(signal);
      signal.throwIfAborted();
      if (current !== version) return unknown('version');
      const result = synchronizeSmt(request, a, b, version, api.now());
      if (result.status === 'ready') cache = [a, b];
      return result;
    } catch {
      if (signal.aborted) return unknown('cancelled');
      controller.abort();
      return unknown('unavailable');
    } finally {
      if (active?.controller === controller) active = undefined;
    }
  }

  function cancel() {
    active?.controller.abort();
    active = undefined;
  }

  function load(request: SmtMarketRequest): Promise<SmtMarketResult> {
    if (!valid(request)) {
      cancel();
      return Promise.resolve(unknown('selection'));
    }
    const key = JSON.stringify(request);
    if (active?.key === key) return active.result;
    cancel();
    const controller = new AbortController();
    const result = run(structuredClone(request), controller);
    active = { key, controller, result };
    return result;
  }

  return { load, cancel };
}
