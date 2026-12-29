'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { getRange, normalizeCandles, fetchContract, collectAll } = require('./moex-candles-v3-3.cjs');

const now = new Date('2026-12-30T00:00:00.000Z');
const range = getRange(now);
assert.deepEqual(range, { from: '2025-12-05', till: '2026-12-30' });

const payload = {
  candles: {
    columns: ['begin', 'open', 'high', 'low', 'close', 'volume'],
    data: [
      ['2026-12-29 18:45:00', 2770, 2780, 2760, 2775, 1200],
      ['2026-12-28 18:45:00', 2760, 2770, 2750, 2770, 1100]
    ]
  }
};
const normalized = normalizeCandles('IMOEXF', payload, range);
assert.deepEqual(normalized.map(x => x.date), ['2026-12-28', '2026-12-29']);
assert.equal(normalized[1].close, 2775);
assert.throws(() => normalizeCandles('IMOEXF', { candles: { columns: [], data: [] } }, range), /missing candle column/);
assert.throws(() => normalizeCandles('IMOEXF', { candles: { columns: ['begin','open','high','low','close'], data: [['2026-12-29',0,1,0,1]] } }, range), /invalid candle/);
assert.throws(() => normalizeCandles('IMOEXF', { candles: { columns: ['begin','open','high','low','close'], data: [['2026-12-29',1,2,1,1],['2026-12-29',1,2,1,1]] } }, range), /duplicate daily candle/);

(async () => {
  const calls = [];
  const fetched = await fetchContract('IMOEXF', range, async (url, options) => {
    calls.push({ url, options });
    return { ok: true, json: async () => payload };
  });
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /iss\.moex\.com/);
  assert.match(calls[0].url, /interval=24/);
  assert.equal(fetched.secId, 'IMOEXF');
  assert.equal(fetched.candles.length, 2);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ps-moex-candles-'));
  try {
    const result = await collectAll({
      outputDir: dir,
      now,
      fetchImpl: async url => {
        const code = ['IMOEXF', 'CNYRUBF', 'USDRUBF'].find(x => url.includes('/' + x + '/'));
        assert.ok(code);
        const base = code === 'IMOEXF' ? 2770 : code === 'CNYRUBF' ? 12.3 : 82;
        return {
          ok: true,
          json: async () => ({ candles: {
            columns: ['begin', 'open', 'high', 'low', 'close', 'volume'],
            data: [['2026-12-29 18:45:00', base, base + 1, base - 1, base, 100]]
          } })
        };
      }
    });
    assert.deepEqual(Object.keys(result.results).sort(), ['CNYRUBF', 'IMOEXF', 'USDRUBF']);
    for (const code of ['IMOEXF', 'CNYRUBF', 'USDRUBF']) {
      const saved = JSON.parse(fs.readFileSync(path.join(dir, code + '.json'), 'utf8'));
      assert.equal(saved.secId, code);
      assert.equal(saved.candles[0].date, '2026-12-29');
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  console.log('MOEX V3.3 candles collector tests passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
