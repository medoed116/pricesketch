import type { MoexCandle } from '../src/data/moex';
import type { MarketPage } from '../src/data/market';
import { getMoscowDate, moscowTimeToUnixSeconds } from '../src/data/moscow-time';
import { candleReason } from './candle-quality';

const pageSize = 500;
const maxPages = 1000;
const overlapDays = 2;
export const minuteLookbackDays = 38;
const maxBaselineAge = 7 * 24 * 60 * 60 * 1000;

function shift(day: string, days: number): string {
  const time = Date.parse(day + 'T00:00:00Z');
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== day) throw new Error('Некорректная календарная дата');
  return new Date(time + days * 86400000).toISOString().slice(0, 10);
}
export const dayStart = (day: string) => moscowTimeToUnixSeconds(shift(day, 0) + ' 00:00:00');
const dateOf = (time: number) => getMoscowDate(new Date(time * 1000));

export function sameCandle(a: MoexCandle, b: MoexCandle): boolean {
  return a.time === b.time && a.open === b.open && a.high === b.high && a.low === b.low
    && a.close === b.close && a.volume === b.volume;
}

export function validateMinuteRows(rows: MoexCandle[], label: string): void {
  if (!Array.isArray(rows) || !rows.length) throw new Error(label + ': пустой ряд');
  for (let i = 0; i < rows.length; i++) {
    if (!rows[i] || candleReason(rows[i], '1m') || (i > 0 && rows[i].time <= rows[i - 1].time)) {
      throw new Error(label + ': непригодная свеча или порядок на позиции ' + i);
    }
  }
}

type Get = (path: string) => Promise<unknown>;
export interface MinuteBaseline {
  candles: MoexCandle[];
  updatedAt: string;
  pages: number;
}

// Все страницы принадлежат одному опубликованному снимку. Индекс 0 — самые новые 500 свечей.
export async function readMinuteBaseline(ticker: string, version: number, get: Get): Promise<MinuteBaseline> {
  const base = encodeURIComponent(ticker) + '/1m/';
  const read = async (index: number | 'tail') => {
    const p = await get(base + index + '.json') as MarketPage;
    if (!p || p.dataVersion !== version || !Number.isFinite(Date.parse(p.updatedAt))
      || !Number.isSafeInteger(p.pages) || p.pages < 1 || p.pages > maxPages
      || !Number.isSafeInteger(p.lastMinute) || (index !== 'tail' && index >= p.pages)) {
      throw new Error('Некорректная структура или версия снимка ' + ticker);
    }
    validateMinuteRows(p.candles, ticker + '/' + index);
    if (index === 'tail' ? p.candles.length > 16
      : p.candles.length > pageSize || (index < p.pages - 1 && p.candles.length !== pageSize)) {
      throw new Error('Некорректная длина страницы ' + ticker);
    }
    return p;
  };
  const first = await read(0);
  const consistent = (page: MarketPage) => {
    if (page.updatedAt !== first.updatedAt || page.pages !== first.pages || page.lastMinute !== first.lastMinute
      || page.closed !== first.closed) throw new Error('Снимок изменился во время чтения ' + ticker);
    return page;
  };
  const pages = [first];
  let next = 1;
  const workers = Array.from({ length: Math.min(4, first.pages - 1) }, async () => {
    while (next < first.pages) {
      const index = next++;
      pages[index] = consistent(await read(index));
    }
  });
  const settled = await Promise.allSettled(workers);
  for (const result of settled) if (result.status === 'rejected') throw result.reason;
  const tail = consistent(await read('tail'));
  const candles = pages.reverse().flatMap(p => p.candles);
  validateMinuteRows(candles, ticker + ' снимок');
  if (candles.at(-1)!.time !== first.lastMinute || tail.candles.length !== Math.min(16, candles.length)
    || tail.candles.some((candle, i) => !sameCandle(candle, candles[candles.length - tail.candles.length + i]))) {
    throw new Error('Хвост опубликованного снимка не совпадает с историей ' + ticker);
  }
  return { candles, updatedAt: first.updatedAt, pages: first.pages };
}

export function planMinuteIncrement(baseline: MinuteBaseline, now: number) {
  validateMinuteRows(baseline.candles, 'База');
  const observed = Date.parse(baseline.updatedAt);
  if (!Number.isFinite(observed) || observed > now || now - observed > maxBaselineAge
    || baseline.candles.at(-1)!.time * 1000 > now) throw new Error('Базовый снимок устарел или датирован будущим');
  const till = getMoscowDate(new Date(now));
  const from = shift(till, -minuteLookbackDays);
  // Перекрываем последние три календарных дня от последней фактической свечи, а не текущей даты.
  const lastDate = dateOf(baseline.candles.at(-1)!.time);
  const proposed = shift(lastDate, -overlapDays);
  const overlapFrom = proposed < from ? from : proposed;
  if (overlapFrom >= till || overlapFrom === from) throw new Error('Нет пригодного более раннего участка для ускорения');
  return { from, till, overlapFrom, stableBefore: dayStart(till), bufferedBefore: Math.floor(now / 60000) * 60 - 30 * 60 };
}

export function makeMinuteCandidate(old: MoexCandle[], fresh: MoexCandle[], from: string, overlapFrom: string, till: string): MoexCandle[] {
  validateMinuteRows(old, 'База');
  validateMinuteRows(fresh, 'Перекрытие');
  const start = dayStart(from), boundary = dayStart(overlapFrom), end = dayStart(shift(till, 1));
  if (boundary <= start || boundary >= end) throw new Error('Некорректное окно перекрытия');
  if (fresh.some(c => c.time < boundary || c.time >= end)) throw new Error('Свежая свеча вне запрошенного окна');
  const oldOverlap = new Set(old.filter(c => c.time >= boundary && c.time < end).map(c => c.time));
  if (!fresh.some(c => oldOverlap.has(c.time))) throw new Error('Перекрытие не имеет общего якоря со снимком');
  // Заменяем весь свежий участок, а не объединяем его с устаревшими свечами: удалённые ISS записи не остаются.
  const candidate = [...old.filter(c => c.time >= start && c.time < boundary), ...fresh];
  validateMinuteRows(candidate, 'Кандидат');
  return candidate;
}

export function compareMinuteRows(candidate: MoexCandle[], reference: MoexCandle[], before: number, from = -Infinity) {
  const actual = new Map(candidate.filter(c => c.time >= from && c.time < before).map(c => [c.time, c]));
  const expected = new Map(reference.filter(c => c.time >= from && c.time < before).map(c => [c.time, c]));
  let missing = 0, extra = 0, changed = 0, matched = 0;
  const examples: Array<{ time: number; kind: 'missing' | 'extra' | 'changed'; candidate?: MoexCandle; reference?: MoexCandle }> = [];
  const add = (time: number, kind: 'missing' | 'extra' | 'changed', a?: MoexCandle, b?: MoexCandle) => {
    if (examples.length < 8) examples.push({ time, kind, candidate: a, reference: b });
  };
  for (const [time, b] of expected) {
    const a = actual.get(time);
    if (!a) { missing++; add(time, 'missing', undefined, b); }
    else if (!sameCandle(a, b)) { changed++; add(time, 'changed', a, b); }
    else matched++;
  }
  for (const [time, a] of actual) if (!expected.has(time)) { extra++; add(time, 'extra', a); }
  return { reference: expected.size, candidate: actual.size, matched, missing, extra, changed, examples, equal: missing + extra + changed === 0 };
}
