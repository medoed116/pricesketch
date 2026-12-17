// Запуск: bun scripts/audit-instruments.ts > docs/trading-intelligence/instruments-iss-audit.json
import { instruments, timeframes } from '../src/data/instruments';
import { aggregateCandles } from '../src/data/aggregate';
import { loadMoexHistory, shiftDate } from './market-moex';
import { getMoscowDate } from '../src/data/moscow-time';

const checkedAt = new Date().toISOString();
const till = getMoscowDate(new Date());
const result = [];
let blocked = false;
for (const instrument of instruments.filter(i => i.type === 'future' || i.type === 'perpetual')) {
  const url = `https://iss.moex.com/iss/engines/futures/markets/forts/securities/${instrument.secid}.json?iss.meta=off`;
  const candleUrl = `https://iss.moex.com/iss/engines/futures/markets/forts/securities/${instrument.secid}/candles.json?iss.meta=off&interval=24&from=${shiftDate(till, -1830)}`;
  async function request(url: string) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
      return response.ok ? { status: response.status, payload: await response.json() } : { status: response.status };
    } catch (error) { return { status: null, error: String(error) }; }
  }
  const [metadata, probe] = await Promise.all([request(url), request(candleUrl)]);
  const counts: Record<string, number | null> = Object.fromEntries(timeframes.map(tf => [tf, null]));
  const errors: string[] = [];
  if (probe.status === 200 && metadata.status !== 503) {
    for (const [frame, interval, days, derived] of [
      ['1m', '1m', 38, ['5m', '15m', '30m']], ['10m', '10m', 38, []],
      ['1h', '1h', 240, ['3h', '4h']], ['D', '1D', 1830, ['W', 'M']],
    ] as const) {
      try {
        const candles = await loadMoexHistory(instrument, [], interval, shiftDate(till, -days), till);
        counts[frame] = candles.length;
        for (const tf of derived) counts[tf] = aggregateCandles(candles, tf).length;
      } catch (error) { errors.push(`${frame}: ${error}`); if (String(error).includes('503')) { blocked = true; break; } }
    }
  }
  const table = metadata.payload?.securities;
  const row = table?.data?.find((row: unknown[]) => row[table.columns.indexOf('SECID')] === instrument.secid);
  const actual = row ? Object.fromEntries(table.columns.map((key: string, index: number) => [key, row[index]])) : null;
  const discrepancies: string[] = [];
  if (actual) {
    for (const [field, expected] of [['MINSTEP', instrument.tickSize], ['LOTVOLUME', instrument.lotSize], ['LASTTRADEDATE', instrument.expiration]] as const) {
      if (expected !== null && actual[field] !== undefined && actual[field] !== expected) discrepancies.push(`${field}: ISS=${actual[field]}, реестр=${expected}`);
    }
    if (instrument.tickValueType === 'fixed' && actual.STEPPRICE !== undefined && actual.STEPPRICE !== instrument.tickValue) discrepancies.push(`STEPPRICE: ISS=${actual.STEPPRICE}, реестр=${instrument.tickValue}`);
  }
  result.push({ ticker: instrument.ticker, secid: instrument.secid, url, candleUrl, metadataStatus: metadata.status,
    candleStatus: probe.status, actual, discrepancies, counts, errors });
  if (metadata.status === 503 || probe.status === 503 || blocked) { blocked = true; break; }
}
console.log(JSON.stringify({ checkedAt, blocked, skipped: instruments.filter(i => (i.type === 'future' || i.type === 'perpetual') && !result.some(row => row.ticker === i.ticker)).map(i => i.ticker), window: { minutes: 38, hours: 240, days: 1830 }, result }, null, 2));

if (blocked) process.exitCode = 2;
