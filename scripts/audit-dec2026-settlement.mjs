import { mkdir, writeFile } from 'node:fs/promises';

// Public historical values transcribed from chart screenshots; no account data.
const samples = {
  '2026-12-02': { open: 2394.35, high: 2412.70, low: 2384.15, close: 2402.40 },
  '2026-12-04': { open: 2393.25, high: 2395.35, low: 2355.90, close: 2362.85 },
  '2026-12-11': { open: 2349.50, high: 2355.00, low: 2316.75, close: 2322.35 },
  '2026-12-21': { open: 2277.00, high: 2281.25, low: 2232.00, close: 2238.80 },
};
const output = 'reports/moex-daily-2026-12';
await mkdir(output, { recursive: true });
const paths = [
  '/iss/history/engines/futures/markets/forts/boards/RFUD/securities/MMM7.json',
  '/iss/history/engines/futures/markets/forts/securities/MMM7.json',
];
const reports = [];
for (const [index, path] of paths.entries()) {
  const url = new URL(path, 'https://iss.moex.com');
  url.search = new URLSearchParams({from: '2026-12-02', till: '2026-12-21', 'iss.meta':'off'}).toString();
  try {
    let response;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        response = await fetch(url, {signal: AbortSignal.timeout(20_000)});
        if (!response.ok) throw new Error('HTTP ' + response.status);
        break;
      } catch (error) {
        if (attempt === 3) throw error;
        await new Promise(resolve => setTimeout(resolve, 1000 * attempt));
      }
    }
    const raw = await response.json();
    await writeFile(output + '/MMM7-settlement-source-' + index + '.json', JSON.stringify(raw, null, 2));
    const table = raw.history;
    if (!Array.isArray(table?.columns) || !Array.isArray(table?.data)) throw new Error('History table missing');
    const columns = table.columns.map(c => c.toUpperCase());
    if (!columns.includes('TRADEDATE') || !columns.includes('SECID')) throw new Error('Date/security columns missing');
    const sourceRows = table.data.map(row => Object.fromEntries(columns.map((name, i) => [name, row[i]])));
    const comparisons = [];
    for (const [date, tv] of Object.entries(samples)) {
      const matches = sourceRows.filter(row => row.TRADEDATE === date && row.SECID === 'MMM7' && (!row.BOARDID || row.BOARDID === 'RFUD'));
      if (matches.length !== 1) {
        comparisons.push({date, status: 'BLOCKED', reason: 'Expected one row; got ' + matches.length});
        continue;
      }
      const row = matches[0];
      const values = Object.fromEntries(Object.entries(row).filter(([key]) => /SETTLE|CLOSE|LAST|OPEN|HIGH|LOW|VOLUME|PRICE/i.test(key)));
      const settlement = Object.fromEntries(Object.entries(values).filter(([key, value]) => /SETTLE/i.test(key) && typeof value === 'number' && Number.isFinite(value) && value > 0));
      const matchingSettlementFields = Object.keys(settlement).filter(key => Math.abs(settlement[key] - tv.close) < 1e-8);
      comparisons.push({date, tv, values, matchingSettlementFields, status: Object.keys(settlement).length ? 'OBSERVED' : 'BLOCKED'});
    }
    console.log(JSON.stringify({path, columns, comparisons}));
    reports.push({path, columns, comparisons});
  } catch (error) {
    const item = {path, error: String(error)};
    reports.push(item);
    console.log(JSON.stringify(item));
  }
}
await writeFile(output + '/MMM7-settlement-comparison.json', JSON.stringify({samples, reports}, null, 2));
const covered = reports.some(report => report.comparisons?.length === 4 && report.comparisons.every(row => row.status === 'OBSERVED'));
console.log('Settlement archive coverage: ' + (covered ? 'COMPLETE' : 'BLOCKED'));
if (!covered) process.exitCode = 1;
