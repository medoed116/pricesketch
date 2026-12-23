import type { MoexCandle } from './moex';
import { getMoscowDate, moscowTimeToUnixSeconds } from './moscow-time';
import { aggregateCandles, candleStart } from './aggregate';
import { verifyDailyCoverage } from './settlement-coverage';

/** Separate display projection; never feed into order/position pricing or overwrite raw market history. */
export interface SettlementArchive {
  contract: string;
  board: 'RFUD';
  observedAt: number;
  prices: ReadonlyMap<string, number>;
}
type ProjectionFrame = 'D' | 'W' | 'M';
/** Independently verified, full-period trading-date coverage. Not derived from raw candles. */
export interface SettlementCoverageEvidence {
  readonly source: string;
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly expectedTradingDates: readonly string[];
}
type Projection =
  | { status: 'ready'; candles: MoexCandle[]; provisionalRaw: boolean }
  | { status: 'unavailable'; reason: string };

function dateKey(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const ms = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value;
}
const price = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;
function dateAt(ms: number): string {
  if (!Number.isFinite(ms)) throw new Error('Некорректное время наблюдения');
  return getMoscowDate(new Date(ms));
}

/** Decode only history for an exact RFUD security. Missing prices stay missing; no inference from CLOSE. */
export function decodeSettlementArchive(payload: unknown, contract: string, from: string, till: string, observedAt: number): SettlementArchive {
  if (!/^[A-Z0-9]+$/.test(contract) || !dateKey(from) || !dateKey(till) || from > till) throw new Error('Некорректный запрос архива');
  const today = dateAt(observedAt);
  const history = (payload as { history?: { columns?: unknown; data?: unknown } } | null)?.history;
  if (!Array.isArray(history?.columns) || !Array.isArray(history?.data)
    || !history.columns.every(c => typeof c === 'string') || new Set(history.columns).size !== history.columns.length) {
    throw new Error('Некорректная таблица архива');
  }
  const columns = history.columns as string[];
  const [dateIndex, securityIndex, boardIndex, priceIndex] = ['TRADEDATE','SECID','BOARDID','SETTLEPRICE'].map(name => columns.indexOf(name));
  if ([dateIndex,securityIndex,boardIndex,priceIndex].some(i => i < 0)) throw new Error('Отсутствуют поля архива');
  const prices = new Map<string, number>();
  const seen = new Set<string>();
  for (const row of history.data as unknown[]) {
    if (!Array.isArray(row) || row.length !== columns.length || row[securityIndex] !== contract || row[boardIndex] !== 'RFUD') {
      throw new Error('Архив другого инструмента или режима торгов');
    }
    const day = row[dateIndex], value = row[priceIndex];
    if (!dateKey(day) || day < from || day > till || day > today || seen.has(day)) throw new Error('Некорректная или повторная торговая дата');
    seen.add(day);
    if (value !== null && !price(value)) throw new Error('Некорректная расчётная цена');
    // Current date is not finalized even if the evening settlement is already published.
    if (day < today && price(value)) prices.set(day, value);
  }
  return { contract, board: 'RFUD', observedAt, prices };
}

function validCandle(c: MoexCandle): boolean {
  return !!c && Number.isSafeInteger(c.time) && [c.open,c.high,c.low,c.close].every(price)
    && Number.isFinite(c.volume) && c.volume >= 0 && c.high >= Math.max(c.open,c.low,c.close) && c.low <= Math.min(c.open,c.high,c.close);
}

/** All past days must have an independently supplied settlement within their observed price range.
 * A missing/out-of-range settlement makes the mode unavailable, rather than fabricating extrema
 * or silently mixing close definitions. The current candle is explicitly provisional/raw. */
export function projectSettlementHistory(
  rawDaily: readonly MoexCandle[], archive: SettlementArchive, contract: string, frame: ProjectionFrame, now: number,
  coverage?: SettlementCoverageEvidence,
): Projection {
  const unavailable = (reason: string): Projection => ({status:'unavailable',reason});
  try {
    const today = dateAt(now);
    if (archive.contract !== contract || archive.board !== 'RFUD' || !Number.isFinite(archive.observedAt)
      || archive.observedAt > now || !['D','W','M'].includes(frame) || !rawDaily.length) return unavailable('Несовместимый архив или пустая история');
    const archiveDay = dateAt(archive.observedAt);
    const daily: MoexCandle[] = [];
    let provisionalRaw = false;
    let confirmed = 0;
    for (const [index,candle] of rawDaily.entries()) {
      if (!validCandle(candle) || (index > 0 && rawDaily[index-1].time >= candle.time)) return unavailable('Некорректная исходная история');
      const day = dateAt(candle.time * 1000);
      if (day > today || candle.time !== moscowTimeToUnixSeconds(day+' 00:00:00')) return unavailable('Свеча вне дневной сетки');
      if (day === today) {
        provisionalRaw = true;
        daily.push({...candle});
        continue;
      }
      const close = archive.prices.get(day);
      if (day >= archiveDay || !price(close)) return unavailable('Нет подтверждённой расчётной цены: '+day);
      if (close < candle.low || close > candle.high) return unavailable('Расчётная цена вне торгового диапазона: '+day);
      daily.push({...candle,close});
      confirmed++;
    }
    if (!confirmed) return unavailable('Нет подтверждённых закрытых дат');
    if (frame !== 'D') {
      // A free-form source label is not proof of an independently verified contract calendar.
      // Fail closed until authenticated contract/date provenance is wired into this boundary.
      return unavailable('Нет подтверждённого календаря конкретного контракта для W/M');
      /* Pending verified contract-calendar provenance integration:
      if (!coverage?.source?.trim()) return unavailable('Нет независимого календаря торговых сессий');
      const first = daily[0], last = daily[daily.length-1];
      const start = dateAt(candleStart(first.time,frame)*1000);
      const lastStart = dateAt(candleStart(last.time,frame)*1000);
      const endExclusive = frame === 'W'
        ? new Date(Date.parse(lastStart+'T00:00:00Z') + 7*86400000).toISOString().slice(0,10)
        : lastStart.slice(0,7) === '9999-12' ? '' : new Date(Date.UTC(Number(lastStart.slice(0,4)),Number(lastStart.slice(5,7)),1)).toISOString().slice(0,10);
      const end = new Date(Date.parse(endExclusive+'T00:00:00Z')-86400000).toISOString().slice(0,10);
      // Until partial-period semantics are verified, only closed calendar buckets are allowed.
      if (end >= today) return unavailable('Период W/M ещё не завершён');
      if (coverage.periodStart !== start || coverage.periodEnd !== end) return unavailable('Календарь не покрывает полные границы W/M');
      const result = verifyDailyCoverage(daily.map(c=>dateAt(c.time*1000)),coverage.expectedTradingDates,start,end);
      if (!result.complete) return unavailable('Неполная история торговых сессий: '+result.reason);
      */
    }
    return {status:'ready', candles: frame === 'D' ? daily : aggregateCandles(daily, frame), provisionalRaw};
  } catch {
    return unavailable('Некорректные данные архива');
  }
}
