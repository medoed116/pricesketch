'use strict';

const fs = require('node:fs');

const INSTRUMENTS = Object.freeze([
  { secId: 'IMOEXF', assetCode: 'IMOEX', label: 'Индекс МосБиржи' },
  { secId: 'CNYRUBF', assetCode: 'CNY', label: 'Юань / рубль' },
  { secId: 'USDRUBF', assetCode: 'Si', label: 'Доллар / рубль' }
]);
const BASE = 'https://web.moex.com/moex-web-iss-api/api/v2/open-position-online/F/';
const TIMEOUT_MS = 15000;
const MAX_BYTES = 256 * 1024;

function section(payload, key) {
  if (Array.isArray(payload)) return payload.find(x => x && !Array.isArray(x) && typeof x === 'object' && x[key] !== undefined) ?? null;
  return payload && typeof payload === 'object' && payload[key] !== undefined ? payload : null;
}
function integer(value) { return Number.isSafeInteger(value) && value >= 0; }

function normalizeInstrument(meta, payload) {
  const block = section(payload, 'openpositions');
  const rows = block?.openpositions;
  if (!Array.isArray(rows) || rows.length !== 4) throw new Error(meta.secId + ': ожидаются четыре строки MOEX');
  const stamps = new Set(rows.map(r => String(r.tradedate || '') + ' ' + String(r.tradetime || '')));
  if (stamps.size !== 1 || !/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test([...stamps][0])) {
    throw new Error(meta.secId + ': несовпадающие или некорректные временные метки');
  }
  const row = rows.find(r => r.title === 'Кол-во контрактов, шт.' && r.type === 'F');
  if (!row || row.asset !== meta.assetCode) throw new Error(meta.secId + ': не найдена строка контрактов нужного актива');
  const values = ['long_fiz', 'short_fiz', 'long_jur', 'short_jur', 'total'];
  for (const key of values) if (!integer(row[key])) throw new Error(meta.secId + ': некорректное поле ' + key);
  const long = row.long_fiz + row.long_jur;
  const short = row.short_fiz + row.short_jur;
  if (long !== short || row.total !== long + short) throw new Error(meta.secId + ': нарушен баланс агрегированных позиций');
  return {
    secId: meta.secId, assetCode: meta.assetCode, label: meta.label,
    tradedAt: [...stamps][0], longFiz: row.long_fiz, shortFiz: row.short_fiz,
    longJur: row.long_jur, shortJur: row.short_jur, total: long, grossSides: row.total,
    longTotal: long, shortTotal: short
  };
}

async function fetchInstrument(meta, fetchImpl = fetch) {
  const url = BASE + encodeURIComponent(meta.assetCode) + '?lang=ru';
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await fetchImpl(new URL(url), {
        redirect: 'follow',
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { accept: 'application/json', 'user-agent': 'PriceSketch-MOEX-positioning/1.0' }
      });
      if (!response.ok) {
        const error = new Error(meta.secId + ': HTTP ' + response.status);
        if ([429, 500, 502, 503, 504].includes(response.status)) throw error;
        throw error;
      }
      const finalUrl = new URL(response.url || url);
      if (finalUrl.protocol !== 'https:' || !finalUrl.hostname.endsWith('moex.com')) {
        throw new Error(meta.secId + ': rejected redirect origin ' + finalUrl.origin);
      }
      const reader = response.body?.getReader();
      if (!reader) throw new Error(meta.secId + ': empty response body');
      const chunks = [];
      let size = 0;
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        size += part.value.byteLength;
        if (size > MAX_BYTES) {
          await reader.cancel();
          throw new Error(meta.secId + ': response exceeds ' + MAX_BYTES + ' bytes');
        }
        chunks.push(Buffer.from(part.value));
      }
      const text = Buffer.concat(chunks).toString('utf8');
      let payload;
      try { payload = JSON.parse(text); } catch { throw new Error(meta.secId + ': invalid JSON response'); }
      return normalizeInstrument(meta, payload);
    } catch (error) {
      lastError = error;
      if (attempt < 3) await new Promise(resolve => setTimeout(resolve, 500 * attempt));
    }
  }
  throw new Error(meta.secId + ': request failed after 3 attempts: ' +
    String(lastError?.cause?.message || lastError?.message || lastError).slice(0, 400));
}

async function buildSnapshot(fetchImpl = fetch, now = new Date()) {
  const instruments = {};
  for (const meta of INSTRUMENTS) instruments[meta.secId] = await fetchInstrument(meta, fetchImpl);
  const stamps = new Set(Object.values(instruments).map(x => x.tradedAt));
  if (stamps.size !== 1) throw new Error('MOEX вернула разные временные метки по инструментам');
  return {
    version: 1, method: 'moex-open-position-online-v1',
    checkedAt: now.toISOString(), source: 'MOEX official open-position online API',
    sourceUpdate: [...stamps][0] + ' MSK',
    refreshIntervalMinutes: 5,
    disclaimer: 'Наблюдаемые агрегированные позиции; не индивидуальные маржинальные требования и не цены ликвидации.',
    instruments
  };
}

if (require.main === module) {
  const output = process.argv[2] || 'moex-positioning-v3-2.json';
  buildSnapshot().then(result => {
    fs.writeFileSync(output, JSON.stringify(result, null, 2) + '\n');
    console.log('MOEX positioning snapshot:', result.sourceUpdate, Object.keys(result.instruments).join(', '));
  }).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
module.exports = { INSTRUMENTS, section, normalizeInstrument, buildSnapshot };
