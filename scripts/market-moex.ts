import { fetchTable, getCandles, RepeatedCandlePageError } from '../src/data/moex';
import type { MoexCandle, MoexInterval } from '../src/data/moex';
import { getMoscowDate } from '../src/data/moscow-time';
import type { Instrument } from '../src/data/instruments';
import { marketRetryPolicy } from './moex-background-retry';

export function shiftDate(date: string, days: number): string {
  const result = new Date(date + 'T00:00:00Z');
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}

/** Retry a repeated ISS page by querying disjoint date ranges; discard all partial pages. */
export async function loadCompleteDateRanges(
  load: (from: string, till: string) => Promise<MoexCandle[]>, from: string, till: string,
): Promise<MoexCandle[]> {
  try {
    return await load(from, till);
  } catch (error) {
    if (!(error instanceof RepeatedCandlePageError) || from >= till) throw error;
    const days = Math.round((Date.parse(`${till}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
    const middle = shiftDate(from, Math.floor(days / 2));
    const rightStart = shiftDate(middle, 1);
    const [left, right] = await Promise.all([
      loadCompleteDateRanges(load, from, middle), loadCompleteDateRanges(load, rightStart, till),
    ]);
    const candles = new Map<number, MoexCandle>();
    for (const candle of [...left, ...right]) candles.set(candle.time, candle);
    return [...candles.values()].sort((a, b) => a.time - b.time);
  }
}

interface Contract {
  code: string;
  first: string;
  last: string;
}

export async function findContracts(instrument: Instrument): Promise<Contract[]> {
  if (!instrument.series) return [];
  const url = new URL('https://iss.moex.com/iss/statistics/engines/futures/markets/forts/series.json');
  url.search = new URLSearchParams({
    'iss.meta': 'off',
    asset_code: instrument.series,
    show_expired: '1',
  }).toString();

  const contracts = new Map<string, Contract>();
  const tickerPattern = new RegExp(`^${instrument.contract}[FGHJKMNQUVXZ]\\d{1,2}$`);
  let start = 0;
  while (true) {
    url.searchParams.set('start', String(start));
    const { columns, data } = await fetchTable(url, 'series', marketRetryPolicy);
    if (data.length === 0) break;
    const keys = columns.map(column => column.toLowerCase());
    const codeIndex = keys.indexOf('secid');
    const firstIndex = keys.indexOf('start_date');
    const lastIndex = keys.indexOf('expiration_date');
    if ([codeIndex, firstIndex, lastIndex].includes(-1)) {
      throw new Error(`Поля списка контрактов ${instrument.ticker}: ${columns.join(', ')}`);
    }

    const previous = contracts.size;
    for (const row of data) {
      const [code, first, last] = [row[codeIndex], row[firstIndex], row[lastIndex]];
      if (typeof code === 'string' && tickerPattern.test(code)
        && typeof first === 'string' && typeof last === 'string') {
        contracts.set(code, { code, first: first.slice(0, 10), last: last.slice(0, 10) });
      }
    }
    if (previous === contracts.size) break;
    start += data.length;
  }
  if (contracts.size === 0) throw new Error(`MOEX не вернула срочные контракты ${instrument.ticker}`);
  return [...contracts.values()].sort((a, b) => a.last.localeCompare(b.last));
}

export async function loadMoexHistory(
  instrument: Instrument, contracts: Contract[], interval: MoexInterval, from: string, till: string,
  onInvalid?: (time: unknown, reason: string) => void,
  acceptCandle?: (candle: MoexCandle) => boolean,
): Promise<MoexCandle[]> {
  if (!instrument.series) {
    return loadCompleteDateRanges((begin, end) => getCandles(instrument.contract, interval, begin, end, instrument.ticker === 'IRUS' ? 'index' : instrument.ticker === 'SBER' ? 'shares' : 'forts', onInvalid, acceptCandle, marketRetryPolicy), from, till);
  }

  const candles: MoexCandle[] = [];
  let next = from;
  for (const contract of contracts) {
    if (contract.last < next || contract.first > till) continue;
    const begin = next > contract.first ? next : contract.first;
    const end = till < contract.last ? till : contract.last;
    if (begin > end) continue;
    const page = await loadCompleteDateRanges((rangeFrom, rangeTill) => getCandles(contract.code, interval, rangeFrom, rangeTill, 'forts', onInvalid, acceptCandle, marketRetryPolicy), begin, end);
    candles.push(...page.filter(candle => {
      const date = getMoscowDate(new Date(candle.time * 1000));
      return date >= begin && date <= end;
    }));
    if (end === till) break;
    next = shiftDate(end, 1);
  }
  return candles;
}
