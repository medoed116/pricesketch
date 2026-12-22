// Read-only audit of the deployed PriceSketch daily snapshot against native MOEX ISS.
// No production writes. Fails closed on missing, stale or contradictory evidence.
const root = 'https://medoed116.github.io/pricesketch/data/market';
const iss = 'https://iss.moex.com/iss/engines/futures/markets/forts/boards/RFUD/securities/IMOEXF/candles.json';
const target = '2026-12-14';
const fields = ['open', 'high', 'low', 'close', 'volume'];
const getJson = async url => {
  const response = await fetch(url, { signal: AbortSignal.timeout(30000), headers: { 'cache-control': 'no-cache' } });
  if (!response.ok) throw Error(`HTTP ${response.status}: ${url}`);
  return response.json();
};
const manifest = await getJson(`${root}/manifest.json?audit=${Date.now()}`);
if (!Number.isSafeInteger(manifest.dataVersion)) throw Error('Invalid published manifest');
const first = await getJson(`${root}/IRUS.P/D/0.json?audit=${Date.now()}`);
if (first.dataVersion !== manifest.dataVersion || !Number.isInteger(first.pages) || first.pages < 1)
  throw Error('Published page version or pagination mismatch');
const pages = [first];
for (let page = 1; page < first.pages; page++) {
  const next = await getJson(`${root}/IRUS.P/D/${page}.json?audit=${Date.now()}`);
  if (next.dataVersion !== first.dataVersion || next.updatedAt !== first.updatedAt || next.pages !== first.pages)
    throw Error('Inconsistent published snapshot across pages');
  pages.push(next);
}
const candles = pages.flatMap(page => page.candles);
const moscowDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit' });
const tradingDate = candle => {
  const parts = Object.fromEntries(moscowDate.formatToParts(new Date(candle.time * 1000)).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
};
const matching = candles.filter(candle => tradingDate(candle) === target);
if (matching.length !== 1) throw Error(`Expected one daily candle for ${target}, found ${matching.length}`);
const day = matching[0];
if (!day) throw Error('Historical date absent from published daily snapshot');
const query = new URL(iss);
for (const [key, value] of Object.entries({ from: target, till: target, interval: '24', 'iss.meta': 'off' }))
  query.searchParams.set(key, value);
const table = (await getJson(query.href)).candles;
if (!table?.columns || !Array.isArray(table.data)) throw Error('Invalid native ISS response');
const indices = Object.fromEntries(fields.map(field => [field, table.columns.indexOf(field)]));
if (Object.values(indices).some(index => index < 0)) throw Error('ISS OHLCV columns missing');
const begin = table.columns.indexOf('begin');
const native = table.data.find(row => row[begin]?.startsWith(target + ' '));
if (!native) throw Error('Native daily candle absent');
const differences = fields.filter(field => day[field] !== native[indices[field]]);
const report = { target, ticker: 'IRUS.P', source: 'MOEX IMOEXF RFUD native 1D',
  dataVersion: first.dataVersion, updatedAt: first.updatedAt, pages: first.pages,
  published: Object.fromEntries(fields.map(field => [field, day[field]])),
  official: Object.fromEntries(fields.map(field => [field, native[indices[field]]])),
  differences, status: differences.length ? 'mismatch' : 'confirmed' };
console.log(JSON.stringify(report, null, 2));
if (differences.length) process.exitCode = 1;
