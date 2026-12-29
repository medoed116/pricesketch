'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { mergeDailyIntoArchive, toArchiveRecord } = require('./moex-positioning-history-merge.cjs');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'moex-merge-'));
try {
  const archive = path.join(root, 'archive');
  fs.mkdirSync(path.join(archive, 'IMOEXF'), { recursive: true });
  const historical = {
    version: 2, method: 'moex-iss-forts-openpositions-range-v1', granularity: 'daily',
    secId: 'IMOEXF', assetCode: 'IMOEX', year: 2026,
    records: [{
      date: '2026-12-28', secId: 'IMOEXF', assetCode: 'IMOEX',
      longFiz: 90, shortFiz: 60, personsLongFiz: 10, personsShortFiz: 8,
      oiChangeLongFiz: 2, oiChangeShortFiz: -1,
      longJur: 10, shortJur: 40, personsLongJur: 2, personsShortJur: 3,
      oiChangeLongJur: -2, oiChangeShortJur: 1,
      cohortsComplete: true, missingCohorts: [],
      observedLongTotal: 100, observedShortTotal: 100,
      longTotal: 100, shortTotal: 100, grossSides: 200, openInterest: 100
    }]
  };
  fs.writeFileSync(path.join(archive, 'IMOEXF', '2026.json'), JSON.stringify(historical));
  fs.writeFileSync(path.join(archive, 'manifest.json'), JSON.stringify({
    version: 2, method: 'moex-iss-forts-openpositions-range-v1',
    instruments: { IMOEXF: { firstDate: '2026-12-28', lastDate: '2026-12-28', tradingDates: 1, files: [{ path: 'IMOEXF/2026.json', records: 1 }] } }
  }));
  const records = [
    { date: '2026-12-28', secId: 'IMOEXF', assetCode: 'IMOEX', longFiz: 90, shortFiz: 60, longJur: 10, shortJur: 40, longTotal: 100, shortTotal: 100, grossSides: 200, openInterest: 100 },
    { date: '2026-12-29', secId: 'IMOEXF', assetCode: 'IMOEX', longFiz: 95, shortFiz: 55, longJur: 5, shortJur: 45, longTotal: 100, shortTotal: 100, grossSides: 200, openInterest: 100 }
  ];
  const daily = path.join(root, 'daily.json');
  fs.writeFileSync(daily, JSON.stringify({ version: 1, method: 'moex-open-position-daily-history-v1', records }));
  const result = mergeDailyIntoArchive(archive, daily, '2026-12-30T00:00:00.000Z');
  assert.equal(result.recordCount, 2);
  assert.equal(result.added.length, 1);
  const file = JSON.parse(fs.readFileSync(path.join(archive, 'IMOEXF', '2026.json'), 'utf8'));
  assert.equal(file.records.length, 2);
  const retained = file.records.find(r => r.date === '2026-12-28');
  assert.equal(retained.personsLongFiz, 10, 'richer ISS fields must not be overwritten');
  const added = file.records.find(r => r.date === '2026-12-29');
  assert.equal(added.personsLongFiz, null);
  assert.equal(added.oiChangeLongJur, null);
  assert.equal(added.cohortsComplete, true);
  const manifest = JSON.parse(fs.readFileSync(path.join(archive, 'manifest.json'), 'utf8'));
  assert.equal(manifest.recordCount, 2);
  assert.equal(manifest.instruments.IMOEXF.tradingDates, 2);
  assert.equal(manifest.instruments.IMOEXF.files[0].records, 2);

  const second = mergeDailyIntoArchive(archive, daily, '2026-12-30T01:00:00.000Z');
  assert.equal(second.recordCount, 2, 'repeat merge must not duplicate records');
  assert.equal(second.added.length, 0);
  assert.equal(JSON.parse(fs.readFileSync(path.join(archive, 'IMOEXF', '2026.json'), 'utf8')).records.length, 2);

  const conflicting = path.join(root, 'conflict.json');
  fs.writeFileSync(conflicting, JSON.stringify({ version: 1, method: 'moex-open-position-daily-history-v1', records: [{ ...records[0], longFiz: 91 }] }));
  assert.throws(() => mergeDailyIntoArchive(archive, conflicting), /source conflicts/);
  assert.throws(() => toArchiveRecord({ ...records[0], openInterest: 99 }, { secId: 'IMOEXF', assetCode: 'IMOEX' }), /do not reconcile/);
  console.log('MOEX daily-to-annual merge tests passed');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
