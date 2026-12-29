'use strict';
const assert = require('node:assert/strict');
const { attributes, titleOf, candidate, scanCandidates } = require('./moex-open-positions-discovery.cjs');

assert.deepEqual(attributes('<script src="/a.js"></script><a href="/export.csv?x=1">x</a>', 'src'), ['/a.js']);
assert.equal(titleOf('<title>MOEX · Open Positions</title>'), 'MOEX · Open Positions');
assert.deepEqual(candidate('/export.csv?code=IMOEXF', 'https://www.moex.com/page'), {
  origin: 'https://www.moex.com', path: '/export.csv?code'
});
assert.equal(candidate('https://evil.example/export.csv', 'https://www.moex.com'), null);
assert.equal(candidate('http://www.moex.com/export.csv', 'https://www.moex.com'), null);
const found = scanCandidates(
  '"/ru/derivatives/open-positions/export.csv?code=IMOEXF" "https://iss.moex.com/iss/engines/futures.json"',
  'https://www.moex.com/'
);
assert(found.some(x => x.path.includes('/ru/derivatives/open-positions/export.csv')));
assert(!found.some(x => x.origin.includes('iss.moex.com')));
console.log('MOEX export discovery unit tests: OK');
