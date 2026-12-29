import { findInstrument } from '../src/data/instruments';
import { loadMoexHistory } from './market-moex';

const ticker = 'MMU7';
const instrument = findInstrument(ticker);
if (!instrument) throw Error('Missing MMU7');
const origin = 'https://medoed116.github.io/pricesketch';
const fetchJson = async (url: string) => {
  const response = await fetch(url, { headers: { 'cache-control': 'no-cache' } });
  if (!response.ok) throw Error(`HTTP ${response.status} ${url}`);
  return response.json();
};
const manifest = await fetchJson(`${origin}/data/market/manifest.json`);
const published = await fetchJson(`${origin}/data/market/MMU7/1m/tail.json?v=${Date.now()}`);
if (published.dataVersion !== manifest.dataVersion) throw Error('Manifest and snapshot version mismatch');
const iss = await loadMoexHistory(instrument, [], '1m', '2026-12-24', '2026-12-24');
const dayStart = Date.parse('2026-12-23T21:00:00Z') / 1000;
const dayEnd = Date.parse('2026-12-24T21:00:00Z') / 1000;
const today = published.candles.filter((c: {time:number}) => c.time >= dayStart && c.time < dayEnd);
const publishedMap = new Map(today.map((c: {time:number}) => [c.time, c]));
const missing = iss.filter(c => !publishedMap.has(c.time));
const differing = iss.filter(c => {
  const p = publishedMap.get(c.time) as typeof c | undefined;
  return p && ['open','high','low','close','volume'].some(k => p[k as keyof typeof c] !== c[k as keyof typeof c]);
});
const fmt = (time?: number) => time ? new Date(time * 1000).toISOString() : 'none';
console.log(JSON.stringify({
  checkedAt: new Date().toISOString(), manifestVersion: manifest.dataVersion,
  publishedAt: published.updatedAt, publishedLastMinute: fmt(published.lastMinute),
  publishedDayCountInTail: today.length, issDayCount: iss.length,
  publishedLastCandle: today.at(-1), issLastCandle: iss.at(-1),
  missingInPublishedTail: missing.length, missingExamples: missing.slice(-12),
  differingOHLCV: differing.length, differingExamples: differing.slice(-12),
}, null, 2));
if (missing.length || differing.length) process.exitCode = 1;
