'use strict';
// Operational snapshot for the V3.1 research page. This is a scenario map,
// not a liquidation-price model and not part of the frozen prospective test.
const { RULES, candidates } = require('./oi-m5-v3.cjs');
const { inspect } = require('./oi-m5-study.cjs');
const CODES = Object.freeze(['IMOEXF', 'CNYRUBF', 'USDRUBF']);
const BAR_MS = 300000;
const MAX_SNAPSHOT_AGE_MS = 150 * 60 * 1000;
const MAX_LAST_TRADE_AGE_MS = 30 * 60 * 1000;
const MAX_FUTURE_SKEW_MS = 60 * 1000;
const date = s => typeof s === 'string' && /^\\d{4}-\\d\\d-\\d\\d$/.test(s) &&
  Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
const stamp = s => typeof s === 'string' && /^\\d{4}-\\d\\d-\\d\\d \\d\\d:\\d\\d(?::\\d\\d)?$/.test(s)
  ? Date.parse(s.replace(' ', 'T') + (s.length === 16 ? ':00' : '') + '+03:00') : NaN;
const integer = n => Number.isSafeInteger(n) && n > 0;
function validOHLC(a, check) {
  return Array.isArray(a) && a.length === 4 && a.every(check) &&
    a[1] === Math.max(...a) && a[2] === Math.min(...a);
}
function unavailable(reason, checkedAt = null) {
  return { version: 1, method: 'oi-m5-v3.1-live-scenario', status: 'unavailable',
    reason, checkedAt, instruments: {} };
}
function buildLiveMap(archive, now = Date.now()) {
  if (!archive || archive.version !== 1 || !archive.history ||
      typeof archive.history !== 'object' || Array.isArray(archive.history) ||
      !Number.isFinite(Date.parse(archive.checkedAt ?? ''))) return unavailable('invalid-archive');
  const checked = Date.parse(archive.checkedAt);
  if (checked > now + MAX_FUTURE_SKEW_MS) return unavailable('future-snapshot', archive.checkedAt);
  if (now - checked > MAX_SNAPSHOT_AGE_MS) return unavailable('stale-snapshot', archive.checkedAt);
  if (Array.isArray(archive.errors) && archive.errors.length) return unavailable('source-errors', archive.checkedAt);
  const instruments = {};
  for (const code of CODES) {
    const days = archive.history[code];
    const s = Array.isArray(days) ? days.at(-1) : null;
    if (!s || s.code !== code || !date(s.session) || s.status !== 'open' ||
        !Array.isArray(s.bins) || !s.bins.length || !integer(s.count) ||
        !integer(s.volume) || !integer(s.base)) return unavailable('missing-or-unverified-' + code, archive.checkedAt);
    const invalid = inspect(s, code);
    if (invalid) return unavailable('invalid-archive-' + code + '-' + invalid, archive.checkedAt);
    const lastTrade = stamp(s.last);
    if (!Number.isFinite(lastTrade) || lastTrade > checked + MAX_FUTURE_SKEW_MS ||
        checked - lastTrade > MAX_LAST_TRADE_AGE_MS) return unavailable('stale-trades-' + code, archive.checkedAt);
    let previous = -Infinity, count = 0, volume = 0;
    for (const b of s.bins) {
      const t = stamp(b?.start);
      if (!Number.isFinite(t) || t <= previous || new Date(t).getUTCMinutes() % 5 !== 0 ||
          !validOHLC(b.oi, integer) ||
          !validOHLC(b.price, n => Number.isFinite(n) && n > 0) ||
          !integer(b.count) || !integer(b.volume) || b.volume < b.count) {
        return unavailable('invalid-bars-' + code, archive.checkedAt);
      }
      previous = t; count += b.count; volume += b.volume;
    }
    if (count !== s.count || volume !== s.volume) return unavailable('totals-mismatch-' + code, archive.checkedAt);
    // A bar is complete only when its full five-minute interval ended before
    // the collector snapshot. Never infer or fill a missing interval.
    const complete = s.bins.filter(b => stamp(b.start) + BAR_MS <= checked && stamp(b.start) + BAR_MS <= now);
    let run = [];
    for (const b of complete) {
      if (run.length && stamp(b.start) - stamp(run.at(-1).start) !== BAR_MS) run = [];
      run.push(b);
    }
    if (run.length < RULES.train) return unavailable('insufficient-contiguous-closed-bars-' + code, archive.checkedAt);
    const past = run.slice(-RULES.train);
    const ref = past.at(-1).price[3];
    const sides = {};
    for (const side of [-1, 1]) {
      const result = candidates(past, side);
      const eligible = result.levels.filter(x => x.oi > 0)
        .sort((a, b) => b.oi - a.oi || a.distance - b.distance || a.index - b.index)
        .slice(0, 3);
      const peak = eligible[0]?.oi ?? 0;
      sides[side < 0 ? 'below' : 'above'] = eligible.map(x => ({
        price: x.level, distancePct: x.distance * 100,
        relativeWeight: peak ? x.oi / peak * 100 : 0
      }));
    }
    instruments[code] = {
      session: s.session, referencePrice: ref, lastClosedBar: past.at(-1).start,
      lastTrade: s.last, bars: past.length, scenarioOffsetPct: candidates(past, 1).buffer * 100,
      zones: sides, quality: 'provisional-unreconciled'
    };
  }
  return { version: 1, method: 'oi-m5-v3.1-live-scenario', status: 'provisional',
    checkedAt: archive.checkedAt, ageMs: now - checked,
    maxSnapshotAgeMs: MAX_SNAPSHOT_AGE_MS, maxLastTradeAgeMs: MAX_LAST_TRADE_AGE_MS,
    disclaimer: 'Сценарные зоны концентрации агрегированного ОИ; не фактические цены ликвидаций.',
    instruments };
}
if (require.main === module) {
  const fs = require('node:fs');
  const [input = 'oi-state/archive.json', output = 'oi-live.json'] = process.argv.slice(2);
  const archive = JSON.parse(fs.readFileSync(input, 'utf8'));
  const report = buildLiveMap(archive);
  fs.writeFileSync(output, JSON.stringify(report, null, 2));
  console.log('MOEX V3.1 live snapshot:', report.status, report.reason ?? Object.keys(report.instruments).join(', '));
  if (report.status === 'unavailable') process.exitCode = 2;
}
module.exports = { CODES, BAR_MS, MAX_SNAPSHOT_AGE_MS, MAX_LAST_TRADE_AGE_MS, buildLiveMap };
