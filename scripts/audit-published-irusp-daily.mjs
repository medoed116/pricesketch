// Read-only end-to-end audit: deployed IRUS.P daily vs native MOEX,
// plus independently derived weekly/monthly OHLCV vs deployed W/M.
const root = 'https://medoed116.github.io/pricesketch/data/market';
const iss = 'https://iss.moex.com/iss/engines/futures/markets/forts/boards/RFUD/securities/IMOEXF/candles.json';
const dates = ['2026-12-07', '2026-12-14', '2026-12-21'];
const fields = ['open', 'high', 'low', 'close', 'volume'];
const stamp = Date.now();
const getJson = async url => {
  const response = await fetch(url, { signal: AbortSignal.timeout(30000), headers: { 'cache-control': 'no-cache' } });
  if (!response.ok) throw Error(`HTTP ${response.status}: ${url}`);
  return response.json();
};
const manifest = await getJson(`${root}/manifest.json?audit=${stamp}`);
if (!Number.isSafeInteger(manifest.dataVersion)) throw Error('Invalid published manifest');
const loadFrame = async frame => {
  const url = page => `${root}/IRUS.P/${frame}/${page}.json?audit=${stamp}`;
  const first = await getJson(url(0));
  if (first.dataVersion !== manifest.dataVersion || !Number.isInteger(first.pages) || first.pages < 1)
    throw Error(`${frame}: published version or pagination mismatch`);
  const pages = [first];
  for (let i = 1; i < first.pages; i++) {
    const next = await getJson(url(i));
    if (next.dataVersion !== first.dataVersion || next.updatedAt !== first.updatedAt || next.pages !== first.pages)
      throw Error(`${frame}: inconsistent snapshot across pages`);
    pages.push(next);
  }
  // Publisher writes page 0 as the newest 500 candles; reverse page order,
  // retaining chronological order within each page.
  const candles = pages.reverse().flatMap(page => page.candles);
  if (!candles.length || candles.some((c, i) => !Number.isSafeInteger(c.time) ||
    fields.some(k => !Number.isFinite(c[k])) || c.high < Math.max(c.open, c.close, c.low) ||
    c.low > Math.min(c.open, c.close, c.high) || c.volume < 0 ||
    (i > 0 && c.time <= candles[i - 1].time)))
    throw Error(`${frame}: invalid or unordered candles`);
  return { updatedAt: first.updatedAt, candles, pages: first.pages };
};
const dateFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit'
});
const dateOf = candle => {
  const parts = Object.fromEntries(dateFormat.formatToParts(new Date(candle.time * 1000))
    .map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
};
const keyOf = (date, frame) => {
  if (frame === 'M') return date.slice(0, 7);
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
};
const rollup = rows => ({
  open: rows[0].open, high: Math.max(...rows.map(c => c.high)),
  low: Math.min(...rows.map(c => c.low)), close: rows.at(-1).close,
  volume: rows.reduce((sum, c) => sum + c.volume, 0)
});
const compare = (actual, expected) => fields.filter(k => actual[k] !== expected[k]);
const [daily, weekly, monthly] = await Promise.all(['D', 'W', 'M'].map(loadFrame));
if (new Set([daily.updatedAt, weekly.updatedAt, monthly.updatedAt]).size !== 1)
  throw Error('D/W/M publication timestamps differ: mixed snapshots');
const query = new URL(iss);
for (const [key, value] of Object.entries({ from: dates[0], till: dates.at(-1), interval: '24', 'iss.meta': 'off' }))
  query.searchParams.set(key, value);
const table = (await getJson(query.href)).candles;
if (!Array.isArray(table?.columns) || !Array.isArray(table.data)) throw Error('Invalid native ISS table');
const index = Object.fromEntries(['begin', ...fields].map(k => [k, table.columns.indexOf(k)]));
if (Object.values(index).some(i => i < 0)) throw Error('Missing ISS columns');
const native = new Map(table.data.map(row => [String(row[index.begin]).slice(0, 10),
  Object.fromEntries(fields.map(k => [k, row[index[k]]]))]));
const results = [];
let failures = 0;
for (const date of dates) {
  const matching = daily.candles.filter(c => dateOf(c) === date);
  if (matching.length !== 1 || !native.has(date)) throw Error(`Missing/duplicate daily evidence: ${date}`);
  const differences = compare(matching[0], native.get(date));
  results.push({ frame: 'D', date, published: Object.fromEntries(fields.map(k => [k, matching[0][k]])),
    official: native.get(date), differences });
  if (differences.length) failures++;
}
// Validate W/M against *all* published daily observations in complete periods,
// not just the three selected daily audit dates.
for (const [frame, published] of [['W', weekly], ['M', monthly]]) {
  const buckets = new Map();
  for (const candle of daily.candles) {
    const key = keyOf(dateOf(candle), frame);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(candle);
  }
  const parent = new Map(published.candles.map(c => [keyOf(dateOf(c), frame), c]));
  for (const key of new Set(dates.map(date => keyOf(date, frame)))) {
    const rows = buckets.get(key);
    const observed = parent.get(key);
    if (!rows?.length || !observed) throw Error(`Missing ${frame} bucket ${key}`);
    const expected = rollup(rows);
    const differences = compare(observed, expected);
    results.push({ frame, date: key, sourceDailyBars: rows.length, differences });
    if (differences.length) failures++;
  }
}
const report = { ticker: 'IRUS.P', nativeSource: 'MOEX IMOEXF RFUD 1D', dates,
  manifestVersion: manifest.dataVersion, publishedUpdatedAt: daily.updatedAt,
  pageCounts: { D: daily.pages, W: weekly.pages, M: monthly.pages },
  comparisons: results, failures, status: failures ? 'mismatch' : 'confirmed' };
console.log(JSON.stringify(report, null, 2));
if (failures) process.exitCode = 1;
