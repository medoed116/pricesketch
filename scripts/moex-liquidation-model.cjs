'use strict';

// MOEX cohort positioning -> estimated entry-price inventory -> margin-distance scenarios.
// This is a model, not observed client liquidation data. Negative OI changes reduce
// the oldest reconstructed lots first; the opening inventory before the sample is unknown.
const INSTRUMENTS = Object.freeze(['IMOEXF', 'CNYRUBF', 'USDRUBF']);
const COHORTS = Object.freeze([
  { id: 'fiz', label: 'Физлица', long: 'oiChangeLongFiz', short: 'oiChangeShortFiz' },
  { id: 'jur', label: 'Юрлица', long: 'oiChangeLongJur', short: 'oiChangeShortJur' }
]);
const finitePositive = n => Number.isFinite(n) && n > 0;
function validateRecord(r, code) {
  if (!r || r.secId !== code || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) throw Error('Invalid positioning record identity');
  for (const k of ['longFiz','shortFiz','longJur','shortJur','longTotal','shortTotal','openInterest']) {
    if (!Number.isSafeInteger(r[k]) || r[k] < 0) throw Error('Invalid positioning field ' + k);
  }
  if (r.longFiz + r.longJur !== r.longTotal || r.shortFiz + r.shortJur !== r.shortTotal ||
      r.longTotal !== r.shortTotal || r.openInterest !== r.longTotal) throw Error('Positioning totals do not reconcile');
  for (const c of COHORTS) for (const k of [c.long,c.short]) {
    if (r[k] !== null && r[k] !== undefined && !Number.isSafeInteger(r[k])) throw Error('Invalid OI change ' + k);
  }
}
function normalizeCandles(candles) {
  if (!Array.isArray(candles) || candles.length === 0) throw Error('Daily price candles are unavailable');
  const map = new Map();
  for (const c of candles) {
    if (!c || !Number.isFinite(c.time) || !finitePositive(c.close) ||
        !finitePositive(c.high) || !finitePositive(c.low) || c.high < c.low) continue;
    const date = new Date(c.time * 1000).toISOString().slice(0,10);
    map.set(date, c);
  }
  return map;
}
function addLot(lots, price, quantity, date, baseline = false) {
  if (quantity <= 0) return;
  const last = lots[lots.length - 1];
  if (last && last.price === price && last.date === date && last.baseline === baseline) last.quantity += quantity;
  else lots.push({ price, quantity, date, baseline });
}
function reduceLots(lots, quantity) {
  let remaining = quantity;
  while (remaining > 0 && lots.length) {
    const lot = lots[0], take = Math.min(lot.quantity, remaining);
    lot.quantity -= take; remaining -= take;
    if (lot.quantity === 0) lots.shift();
  }
  return remaining;
}
function reconstruct(records, candles, code, lookbackDays = 252) {
  if (!INSTRUMENTS.includes(code)) throw Error('Unsupported instrument ' + code);
  const prices = normalizeCandles(candles);
  const ordered = records.filter(r => r.secId === code).slice().sort((a,b)=>a.date.localeCompare(b.date));
  ordered.forEach(r => validateRecord(r, code));
  const cutoff = ordered.length > lookbackDays ? ordered[ordered.length-lookbackDays].date : ordered[0]?.date;
  const lots = {};
  for (const c of COHORTS) lots[c.id] = { long: [], short: [] };
  const diagnostics = { records: 0, pricedRecords: 0, missingPriceDates: [], missingChangeDates: [], baselineDate: null };
  for (const r of ordered.filter(x => x.date >= cutoff)) {
    diagnostics.records++;
    const candle = prices.get(r.date);
    if (!candle) { diagnostics.missingPriceDates.push(r.date); continue; }
    diagnostics.pricedRecords++;
    if (diagnostics.baselineDate === null) {
      diagnostics.baselineDate = r.date;
      for (const cohort of COHORTS) {
        const state = lots[cohort.id];
        const recordKeys = cohort.id === 'fiz' ? { long: 'longFiz', short: 'shortFiz' } : { long: 'longJur', short: 'shortJur' };
        for (const side of ['long','short']) addLot(state[side], candle.close, r[recordKeys[side]], r.date, true);
      }
      continue;
    }
    let missing = false;
    for (const c of COHORTS) {
      const state = lots[c.id];
      for (const [side, key] of [['long',c.long],['short',c.short]]) {
        const delta = r[key];
        if (!Number.isSafeInteger(delta)) { missing = true; continue; }
        if (delta > 0) addLot(state[side], candle.close, delta, r.date);
        else if (delta < 0) reduceLots(state[side], -delta);
      }
    }
    if (missing) diagnostics.missingChangeDates.push(r.date);
  }
  return { lots, diagnostics, from: cutoff ?? null, through: ordered.at(-1)?.date ?? null };
}
function buildMap({ records, candles, code, referencePrice, initialMargin, stepPrice, minStep, lookbackDays = 252 }) {
  const margin = typeof initialMargin === 'number' ? { long: initialMargin, short: initialMargin } : initialMargin;
  if (!finitePositive(referencePrice) || !finitePositive(margin?.long) || !finitePositive(margin?.short) ||
      !finitePositive(stepPrice) || !finitePositive(minStep)) throw Error('Missing or invalid current price/margin contract parameters');
  const reconstructed = reconstruct(records, candles, code, lookbackDays);
  const pointValue = stepPrice / minStep;
  const marginMove = { long: margin.long / pointValue, short: margin.short / pointValue };
  const zones = { below: [], above: [] };
  let totalWeight = 0;
  for (const c of COHORTS) for (const side of ['long','short']) {
    for (const lot of reconstructed.lots[c.id][side]) {
      const marginRub = margin[side];
      const distance = side === 'long' ? -marginMove.long : marginMove.short;
      const level = lot.price + distance;
      if (!(level > 0) || Math.abs(level-referencePrice) < minStep/2) continue;
      const key = side === 'long' ? 'below' : 'above';
      const weight = lot.quantity;
      zones[key].push({ price: level, entryPrice: lot.price, quantity: weight,
        cohort: c.id, cohortLabel: c.label, side, entryDate: lot.date, marginRub, baseline: lot.baseline === true });
      totalWeight += weight;
    }
  }
  for (const key of ['below','above']) {
    const merged = new Map();
    for (const z of zones[key]) {
      const bucket = Math.round(z.price / minStep);
      const key = bucket + ':' + z.cohort;
      const prev = merged.get(key);
      if (prev) { prev.quantity += z.quantity; prev.entries++; }
      else merged.set(key, { ...z, entries: 1, bucket });
    }
    zones[key] = [...merged.values()].map(z => ({ ...z, price: z.bucket*minStep,
      weightPct: totalWeight ? z.quantity/totalWeight*100 : 0,
      distancePct: (z.price-referencePrice)/referencePrice*100 }))
      .sort((a,b)=>a.price-b.price);
  }
  return { code, referencePrice, initialMargin: margin, pointValue, marginMove,
    zones, diagnostics: reconstructed.diagnostics, from: reconstructed.from, through: reconstructed.through,
    method: 'moex-cohort-oi-change-entry-price-margin-distance-v1',
    caveats: ['Entry prices are approximated by daily candle close for net-added cohort positions.',
      'The initial inventory before the sample is not reconstructed.',
      'Negative OI changes are allocated FIFO within each cohort and side.',
      'Exchange initial margin is not a broker/client liquidation threshold; client and portfolio margin may differ.',
      'The model does not observe individual account equity, leverage, collateral or broker liquidation actions.'] };
}
module.exports = { INSTRUMENTS, COHORTS, validateRecord, normalizeCandles, reconstruct, buildMap };
