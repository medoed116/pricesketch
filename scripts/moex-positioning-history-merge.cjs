'use strict';
const fs = require('node:fs');
const path = require('node:path');

const INSTRUMENTS = Object.freeze([
  { secId: 'IMOEXF', assetCode: 'IMOEX' },
  { secId: 'CNYRUBF', assetCode: 'CNY' },
  { secId: 'USDRUBF', assetCode: 'Si' }
]);
const isDate = value => typeof value === 'string' && /^\\d{4}-\\d{2}-\\d{2}$/.test(value);
const isInt = value => Number.isSafeInteger(value) && value >= 0;
const nullableInt = value => value === null || value === undefined || Number.isSafeInteger(value);

function toArchiveRecord(item, meta) {
  if (!item || !isDate(item.date) || item.secId !== meta.secId || item.assetCode !== meta.assetCode) {
    throw Error('Invalid daily record identity for ' + meta.secId);
  }
  for (const key of ['longFiz', 'shortFiz', 'longJur', 'shortJur', 'longTotal', 'shortTotal', 'grossSides', 'openInterest']) {
    if (!isInt(item[key])) throw Error(meta.secId + ' ' + item.date + ': invalid ' + key);
  }
  const long = item.longFiz + item.longJur;
  const short = item.shortFiz + item.shortJur;
  if (long !== short || item.longTotal !== long || item.shortTotal !== short ||
      item.grossSides !== long + short || item.openInterest !== long) {
    throw Error(meta.secId + ' ' + item.date + ': daily Long/Short totals do not reconcile');
  }
  return {
    date: item.date, secId: meta.secId, assetCode: meta.assetCode,
    longFiz: item.longFiz, shortFiz: item.shortFiz,
    personsLongFiz: null, personsShortFiz: null,
    oiChangeLongFiz: null, oiChangeShortFiz: null,
    longJur: item.longJur, shortJur: item.shortJur,
    personsLongJur: null, personsShortJur: null,
    oiChangeLongJur: null, oiChangeShortJur: null,
    cohortsComplete: true, missingCohorts: [],
    observedLongTotal: long, observedShortTotal: short,
    longTotal: long, shortTotal: short,
    grossSides: long + short, openInterest: long
  };
}

function mergeDailyIntoArchive(archiveDir, dailyHistoryPath, checkedAt = new Date().toISOString()) {
  const manifestPath = path.join(archiveDir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (manifest.version !== 2 || manifest.method !== 'moex-iss-forts-openpositions-range-v1' ||
      !manifest.instruments || typeof manifest.instruments !== 'object') {
    throw Error('Unsupported or invalid annual archive manifest');
  }
  const daily = JSON.parse(fs.readFileSync(dailyHistoryPath, 'utf8'));
  if (daily.version !== 1 || daily.method !== 'moex-open-position-daily-history-v1' || !Array.isArray(daily.records)) {
    throw Error('Unsupported or invalid daily history');
  }

  const byInstrument = new Map(INSTRUMENTS.map(meta => [meta.secId, new Map()]));
  for (const meta of INSTRUMENTS) {
    const info = manifest.instruments[meta.secId];
    if (!info || !Array.isArray(info.files)) throw Error('Manifest missing instrument ' + meta.secId);
    const records = byInstrument.get(meta.secId);
    for (const fileInfo of info.files) {
      const filePath = path.join(archiveDir, meta.secId, path.basename(fileInfo.path));
      const file = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      if (file.version !== 2 || file.secId !== meta.secId || !Array.isArray(file.records)) {
        throw Error('Invalid annual archive file ' + filePath);
      }
      for (const record of file.records) {
        if (!isDate(record.date) || record.secId !== meta.secId || records.has(record.date)) {
          throw Error('Invalid or duplicate annual record ' + meta.secId + ' ' + record.date);
        }
        records.set(record.date, record);
      }
    }
  }

  const added = [], unchanged = [], conflicts = [];
  for (const item of daily.records) {
    const meta = INSTRUMENTS.find(x => x.secId === item?.secId);
    if (!meta) throw Error('Unknown instrument in daily history');
    const incoming = toArchiveRecord(item, meta);
    const records = byInstrument.get(meta.secId);
    const existing = records.get(incoming.date);
    if (!existing) {
      records.set(incoming.date, incoming);
      added.push(meta.secId + ' ' + incoming.date);
      continue;
    }
    const keys = ['longFiz', 'shortFiz', 'longJur', 'shortJur', 'longTotal', 'shortTotal', 'grossSides', 'openInterest'];
    const mismatch = keys.filter(key => existing[key] !== incoming[key]);
    if (mismatch.length) {
      conflicts.push(meta.secId + ' ' + incoming.date + ': ' + mismatch.join(','));
      continue;
    }
    // Historical ISS fields are retained. Daily data only fills genuinely absent values.
    for (const key of ['personsLongFiz', 'personsShortFiz', 'oiChangeLongFiz', 'oiChangeShortFiz',
      'personsLongJur', 'personsShortJur', 'oiChangeLongJur', 'oiChangeShortJur']) {
      if (existing[key] === undefined) existing[key] = null;
    }
    unchanged.push(meta.secId + ' ' + incoming.date);
  }
  if (conflicts.length) throw Error('Daily/annual source conflicts: ' + conflicts.slice(0, 20).join('; '));

  let total = 0;
  for (const meta of INSTRUMENTS) {
    const records = [...byInstrument.get(meta.secId).values()].sort((a, b) => a.date.localeCompare(b.date));
    const grouped = new Map();
    for (const record of records) {
      const year = record.date.slice(0, 4);
      if (!grouped.has(year)) grouped.set(year, []);
      grouped.get(year).push(record);
    }
    const info = manifest.instruments[meta.secId];
    const files = [];
    for (const [year, items] of [...grouped].sort((a, b) => a[0].localeCompare(b[0]))) {
      const relative = meta.secId + '/' + year + '.json';
      const target = path.join(archiveDir, relative);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const body = JSON.stringify({
        version: 2, method: manifest.method, granularity: 'daily',
        secId: meta.secId, assetCode: meta.assetCode, year: Number(year), records: items
      }) + '\n';
      fs.writeFileSync(target, body);
      files.push({ path: relative, records: items.length, bytes: Buffer.byteLength(body) });
    }
    info.firstDate = records[0]?.date ?? null;
    info.lastDate = records.at(-1)?.date ?? null;
    info.tradingDates = records.length;
    info.incompleteCohortDates = records.filter(r => r.cohortsComplete !== true).map(r => r.date);
    info.files = files;
    info.dailyMergedAt = checkedAt;
    total += records.length;
  }
  manifest.recordCount = total;
  manifest.checkedAt = checkedAt;
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  return { recordCount: total, added, unchanged, manifest };
}

if (require.main === module) {
  const [archiveDir = 'moex-history-archive', dailyPath = 'moex-positioning-history.json'] = process.argv.slice(2);
  try {
    const result = mergeDailyIntoArchive(archiveDir, dailyPath);
    console.log(JSON.stringify({ recordCount: result.recordCount, added: result.added.length, matched: result.unchanged.length }, null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
module.exports = { INSTRUMENTS, toArchiveRecord, mergeDailyIntoArchive };
