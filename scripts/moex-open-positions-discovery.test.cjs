'use strict';
const assert = require('node:assert/strict');
const { sectionOf, attributes, titleOf, candidate, scanCandidates, hasRequiredApiFailures } = require('./moex-open-positions-discovery.cjs');

assert.deepEqual(sectionOf([{ charsetinfo: { name: 'utf-8' } }, { openpositions: [{ asset_code: 'TEST', tradedate: '2026-12-29' }] }], 'openpositions'), {
  openpositions: [{ asset_code: 'TEST', tradedate: '2026-12-29' }]
});
assert.deepEqual(sectionOf([{ charsetinfo: { name: 'utf-8' } }, { assets: [{ asset_code: 'IMOEX' }] }], 'assets'), {
  assets: [{ asset_code: 'IMOEX' }]
});
assert.equal(sectionOf([{ charsetinfo: { name: 'utf-8' } }, { openpositions: [] }], 'assets'), null);
assert.deepEqual(attributes('<script src="/a.js"></script><a href="/export.csv?x=1">x</a>', 'src'), ['/a.js']);
assert.equal(titleOf('<title>MOEX · Open Positions</title>'), 'MOEX · Open Positions');
assert.deepEqual(candidate('/export.csv?code=IMOEXF', 'https://www.moex.com/page'), {
  origin: 'https://www.moex.com', path: '/export.csv?code'
});
assert.equal(candidate('https://evil.example/export.csv', 'https://www.moex.com'), null);
assert.equal(candidate('http://www.moex.com/export.csv', 'https://www.moex.com'), null);
const found = scanCandidates(
  '"/ru/derivatives/open-positions/export.csv?code=IMOEXF" "https://evil.example/export.csv"',
  'https://www.moex.com/'
);
assert(found.some(x => x.path.includes('/ru/derivatives/open-positions/export.csv')));
assert(!found.some(x => x.origin.includes('evil.example')));

const healthyOnlineApi = [
  { status: 200, rowCount: 4, missingExpectedFields: [] },
  { status: 200, rowCount: 4, missingExpectedFields: [] },
  { status: 200, rowCount: 4, missingExpectedFields: [] }
];
const healthyInstrumentCatalog = { status: 200, assetCount: 235 };
assert.equal(hasRequiredApiFailures(healthyOnlineApi, healthyInstrumentCatalog), false);
assert.equal(hasRequiredApiFailures([
  ...healthyOnlineApi.slice(0, 2),
  { status: 200, rowCount: 4, missingExpectedFields: ['tradetime'] }
], healthyInstrumentCatalog), true);
assert.equal(hasRequiredApiFailures(healthyOnlineApi, { status: 200, assetCount: 0 }), true);
console.log('MOEX export discovery and API failure classification tests: OK');
