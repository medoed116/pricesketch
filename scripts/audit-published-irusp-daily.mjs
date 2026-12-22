// Read-only audit of the deployed PriceSketch daily snapshot against native MOEX ISS.
// No production writes. Fails closed on missing, stale or contradictory evidence.
const root = 'https://medoed116.github.io/pricesketch/data/market';
const iss = 'https://iss.moex.com/iss/engines/futures/markets/forts/boards/RFUD/securities/IMOEXF/candles.json';
const targets = ['2026-12-07', '2026-12-14', '2026-12-21'];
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
const query = new URL(iss);
for (const [key, value] of Object.entries({ from: targets[0], till: targets.at(-1), interval: '24', 'iss.meta': 'off' }))
  query.searchParams.set(key, value);
const table = (await getJson(query.href)).candles;
if (!table?.columns || !Array.isArray(table.data)) throw Error('Invalid native ISS response');
const indices = Object.fromEntries(fields.map(field => [field, table.columns.indexOf(field)]));
if (Object.values(indices).some(index => index < 0)) throw Error('ISS OHLCV columns missing');
const begin = table.columns.indexOf('begin');
const comparisons = targets.map(target => {
  const matching = candles.filter(candle => tradingDate(candle) === target);
  if (matching.length !== 1) throw Error(`Expected one daily candle for ${target}, found ${matching.length}`);
  const day = matching[0];
  const matchingNative = table.data.filter(row => row[begin]?.startsWith(target + ' '));
  if (matchingNative.length !== 1) throw Error(`Expected one native candle for ${target}, found ${matchingNative.length}`);
  const native = matchingNative[0];
  const differences = fields.filter(field => day[field] !== native[indices[field]]);
  return { date: target,
    published: Object.fromEntries(fields.map(field => [field, day[field]])),
    official: Object.fromEntries(fields.map(field => [field, native[indices[field]]])),
    differences };
});
const report = { ticker: 'IRUS.P', source: 'MOEX IMOEXF RFUD native 1D',
  dataVersion: first.dataVersion, updatedAt: first.updatedAt, pages: first.pages,
  comparisons, status: comparisons.some(item => item.differences.length) ? 'mismatch' : 'confirmed' };
console.log(JSON.stringify(report, null, 2));
if (report.status !== 'confirmed') process.exitCode = 1;
