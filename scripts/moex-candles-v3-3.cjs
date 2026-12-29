'use strict';

const fs = require('node:fs');
const path = require('node:path');

const CONTRACTS = Object.freeze(['IMOEXF', 'CNYRUBF', 'USDRUBF']);
const BASE = 'https://iss.moex.com/iss/engines/futures/markets/forts/securities/';
const LOOKBACK_DAYS = 390;
const TIMEOUT_MS = 30000;

function isoDay(date) {
  return date.toISOString().slice(0, 10);
}

function getRange(now = new Date(), lookbackDays = LOOKBACK_DAYS) {
  if (!Number.isSafeInteger(lookbackDays) || lookbackDays < 30 || lookbackDays > 730) {
    throw Error('Invalid candle lookback range');
  }
  const till = isoDay(now);
  const fromDate = new Date(now.getTime());
  fromDate.setUTCDate(fromDate.getUTCDate() - lookbackDays);
  return { from: isoDay(fromDate), till };
}

function normalizeCandles(code, payload, range) {
  const table = payload?.candles;
  if (!Array.isArray(table?.columns) || !Array.isArray(table?.data)) {
    throw Error(code + ': malformed MOEX ISS candles response');
  }
  const ix = Object.fromEntries(table.columns.map((key, index) => [key, index]));
  for (const key of ['begin', 'open', 'high', 'low', 'close']) {
    if (!Number.isInteger(ix[key])) throw Error(code + ': missing candle column ' + key);
  }
  const candles = table.data.map(row => {
    if (!Array.isArray(row)) throw Error(code + ': malformed candle row');
    const stamp = String(row[ix.begin] ?? '');
    const date = stamp.slice(0, 10);
    const candle = {
      date,
      open: Number(row[ix.open]),
      high: Number(row[ix.high]),
      low: Number(row[ix.low]),
      close: Number(row[ix.close]),
      volume: Number.isInteger(ix.volume) ? Number(row[ix.volume] ?? 0) : 0
    };
    if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(date) ||
        !Number.isFinite(Date.parse(date + 'T00:00:00Z')) ||
        date < range.from || date > range.till ||
        !['open', 'high', 'low', 'close'].every(key => Number.isFinite(candle[key]) && candle[key] > 0) ||
        candle.high < Math.max(candle.open, candle.close, candle.low) ||
        candle.low > Math.min(candle.open, candle.close, candle.high) ||
        !Number.isFinite(candle.volume) || candle.volume < 0) {
      throw Error(code + ': invalid candle for ' + date);
    }
    return candle;
  }).sort((a, b) => a.date.localeCompare(b.date));

  if (!candles.length) throw Error(code + ': MOEX ISS returned no candles');
  for (let i = 1; i < candles.length; i++) {
    if (candles[i - 1].date === candles[i].date) {
      throw Error(code + ': duplicate daily candle ' + candles[i].date);
    }
  }
  return candles;
}

async function fetchContract(code, range, fetchImpl = fetch) {
  if (!CONTRACTS.includes(code)) throw Error('Unsupported MOEX futures contract: ' + code);
  const url = BASE + encodeURIComponent(code) +
    '/candles.json?iss.meta=off&interval=24&from=' +
    encodeURIComponent(range.from) + '&till=' + encodeURIComponent(range.till);
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await fetchImpl(url, {
        cache: 'no-store',
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { accept: 'application/json', 'user-agent': 'PriceSketch-MOEX-candles/1.0' }
      });
      if (!response.ok) throw Error('HTTP ' + response.status);
      const payload = await response.json();
      return {
        version: 1,
        secId: code,
        source: 'MOEX ISS daily futures candles',
        fetchedAt: new Date().toISOString(),
        from: range.from,
        till: range.till,
        candles: normalizeCandles(code, payload, range)
      };
    } catch (error) {
      lastError = error;
      if (attempt < 3) await new Promise(resolve => setTimeout(resolve, attempt * 750));
    }
  }
  const cause = lastError?.cause;
  throw Error(code + ': ' + [lastError?.message, cause?.code, cause?.message].filter(Boolean).join(' | ').slice(0, 500));
}

async function collectAll({ outputDir, now = new Date(), fetchImpl = fetch }) {
  if (!outputDir) throw Error('Output directory is required');
  const range = getRange(now);
  const results = {};
  fs.mkdirSync(outputDir, { recursive: true });
  for (const code of CONTRACTS) {
    const snapshot = await fetchContract(code, range, fetchImpl);
    const target = path.join(outputDir, code + '.json');
    const temporary = target + '.tmp';
    fs.writeFileSync(temporary, JSON.stringify(snapshot, null, 2) + '\\n');
    fs.renameSync(temporary, target);
    results[code] = { candles: snapshot.candles.length, lastDate: snapshot.candles.at(-1).date };
  }
  return { range, results };
}

if (require.main === module) {
  const outputDir = process.argv[2] || 'moex-positioning-history/candles';
  collectAll({ outputDir })
    .then(result => console.log(JSON.stringify(result, null, 2)))
    .catch(error => { console.error(error.message); process.exitCode = 1; });
}

module.exports = { CONTRACTS, LOOKBACK_DAYS, getRange, normalizeCandles, fetchContract, collectAll };
