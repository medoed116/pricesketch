'use strict';
// Research only: observed OI concentrations, not liquidation prices, signals or PnL.
const fs = require('node:fs');
const codes = ['IMOEXF', 'CNYRUBF', 'USDRUBF'];
const TRAIN = 12, HORIZON = 6, BUFFER = .005, BUCKET = .001;
const integer = n => Number.isSafeInteger(n) && n > 0;
const date = s => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s) &&
  Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
const ms = s => Date.parse(s.replace(' ', 'T') + ':00+03:00');
function validOHLC(a, check) {
  return Array.isArray(a) && a.length === 4 && a.every(check) &&
    a[1] === Math.max(...a) && a[2] === Math.min(...a);
}
function inspect(s, code) {
  if (!s || s.code !== code || !date(s.session) || !date(s.prevDate) ||
      s.prevDate >= s.session || !integer(s.base) || !Array.isArray(s.bins) ||
      !s.bins.length || s.bins.length > 2016) return 'metadata';
  let prev = -Infinity, count = 0, volume = 0;
  for (const b of s.bins) {
    if (typeof b?.start !== 'string' || !/^\d{4}-\d\d-\d\d ([01]\d|2[0-3]):[0-5][05]$/.test(b.start) ||
        !date(b.start.slice(0, 10)) || b.start.slice(0, 10) < s.prevDate ||
        b.start.slice(0, 10) > s.session || !(ms(b.start) > prev) ||
        !validOHLC(b.oi, integer) || !validOHLC(b.price, n => Number.isFinite(n) && n > 0) ||
        !integer(b.count) || !integer(b.volume) || b.volume < b.count) return 'bar';
    prev = ms(b.start); count += b.count; volume += b.volume;
  }
  return count === s.count && volume === s.volume && integer(count) && integer(volume) ? null : 'totals';
}
// Each sample stays inside a consecutive M5 run and only sees its 12 input
// bars. Price at the last observed close is a proxy, not an entry price.
// Constant scenario offsets are deliberately NOT broker margin estimates.
function select(past, side, mode) {
  const ref = past.at(-1).price[3], step = ref * BUCKET;
  const levels = new Map();
  for (let i = 0; i < past.length; i++) {
    const b = past[i], weight = mode === 'oi' ? Math.max(0, b.oi[3] - b.oi[0]) : b.volume;
    if (!weight) continue;
    const p = b.price[3] * (1 + side * BUFFER);
    const idx = Math.round(p / step), level = idx * step;
    if (side * (level - ref) < step * .999999) continue;
    let remaining = weight * 2 ** (-(past.length - 1 - i) / 6);
    for (let j = i + 1; j < past.length; j++) {
      const next = past[j];
      // A level subsequently reached or crossed is no longer active.
      if (side < 0 ? next.price[2] <= level : next.price[1] >= level) {
        remaining = 0; break;
      }
      // Proportional contraction is a hypothesis, not tracking individual accounts.
      if (mode === 'oi') remaining *= Math.min(1, next.oi[3] / past[j - 1].oi[3]);
    }
    if (remaining > 0) levels.set(idx, (levels.get(idx) || 0) + remaining);
  }
  return [...levels].sort((a, b) => b[1] - a[1] ||
    Math.abs(a[0] * step - ref) - Math.abs(b[0] * step - ref) || a[0] - b[0])
    .map(([idx, weight]) => ({ p: idx * step, weight }))[0] ?? null;
}
function outcome(future, p, base) {
  const eps = Math.abs(p) * 8 * Number.EPSILON;
  const hit = future.find(b => b.price[2] <= p + eps && b.price[1] >= p - eps);
  return { hit: !!hit, contraction: !!hit && hit.oi[2] <= base * .99 };
}
function samples(s) {
  const rows = [];
  let runs = [], run = [];
  for (const b of s.bins) {
    if (run.length && ms(b.start) - ms(run.at(-1).start) !== 300000) {
      runs.push(run); run = [];
    }
    run.push(b);
  }
  if (run.length) runs.push(run);
  let windows = 0;
  for (const bins of runs) {
    for (let i = 0; i + TRAIN + HORIZON <= bins.length; i += TRAIN + HORIZON) {
      windows++;
      const past = bins.slice(i, i + TRAIN), future = bins.slice(i + TRAIN, i + TRAIN + HORIZON);
      const ref = past.at(-1).price[3], base = past.at(-1).oi[3];
      for (const side of [-1, 1]) {
        const model = select(past, side, 'oi'), volume = select(past, side, 'volume');
        if (!model || !volume) continue;
        const delta = model.p - ref;
        const controls = [.8, 1.2].map(k => ref + delta * k);
        if (controls.some(p => p <= 0)) continue;
        rows.push({ side, at: past.at(-1).start, model: outcome(future, model.p, base),
          volume: outcome(future, volume.p, base), controls: controls.map(p => outcome(future, p, base)),
          modelDistance: Math.abs(delta) / ref, volumeDistance: Math.abs(volume.p - ref) / ref });
      }
    }
  }
  return { rows, windows, gaps: runs.length - 1 };
}
function summarize(rows) {
  const n = rows.length;
  const rate = (key, field) => n ? rows.reduce((sum, r) => sum + (key === 'controls'
    ? r.controls.filter(x => x[field]).length / r.controls.length : Number(r[key][field])), 0) / n : null;
  return { n, modelHit: rate('model', 'hit'), modelContraction: rate('model', 'contraction'),
    controlHit: rate('controls', 'hit'), controlContraction: rate('controls', 'contraction'),
    volumeHit: rate('volume', 'hit'), volumeContraction: rate('volume', 'contraction'),
    modelDistance: n ? rows.reduce((a, r) => a + r.modelDistance, 0) / n : null,
    volumeDistance: n ? rows.reduce((a, r) => a + r.volumeDistance, 0) / n : null };
}
function report(archive, ledger = { version: 1, history: {} }) {
  for (const db of [archive, ledger]) {
    if (db?.version !== 1 || !db.history || typeof db.history !== 'object' || Array.isArray(db.history))
      throw Error('Invalid archive schema');
  }
  const perContract = {}, observations = [];
  for (const code of codes) {
    const merged = new Map();
    for (const db of [ledger, archive]) {
      const list = db.history[code] ?? [];
      if (!Array.isArray(list) || list.length > 60) throw Error('Invalid history: ' + code);
      const seen = new Set();
      for (const s of list) {
        if (!s || !date(s.session) || s.code !== code || seen.has(s.session)) throw Error('Invalid identity: ' + code);
        seen.add(s.session); merged.set(s.session, s);
      }
    }
    const ordered = [...merged.values()].sort((a, b) => a.session.localeCompare(b.session));
    // The collector keeps up to 60 completed trade dates PLUS the active tape.
    // Keep the latter in diagnostics, without discarding a historical date.
    const entries = ordered.slice(-(ordered.at(-1)?.status === 'verified' ? 60 : 61));
    const counts = { observed: entries.length, verified: 0, excluded: {}, windows: 0, gaps: 0, days: [] };
    const rows = [];
    for (const s of entries) {
      const reason = inspect(s, code) || (s.status !== 'verified' ? 'status:' + (s.status ?? 'unknown') : null);
      counts.days.push({ session: s.session, status: s.status ?? null, exclusion: reason,
        count: integer(s.count) ? s.count : null, bars: Array.isArray(s.bins) ? s.bins.length : null });
      if (reason) { counts.excluded[reason] = (counts.excluded[reason] ?? 0) + 1; continue; }
      counts.verified++;
      const result = samples(s);
      counts.windows += result.windows; counts.gaps += result.gaps;
      rows.push(...result.rows.map(r => ({ ...r, date: s.session, code })));
    }
    perContract[code] = { ...counts, below: summarize(rows.filter(r => r.side === -1)),
      above: summarize(rows.filter(r => r.side === 1)), ...summarize(rows) };
    observations.push(...rows);
  }
  return { version: 1, method: 'oi-m5-concentration-v0', checkedAt: archive.checkedAt ?? null,
    sourceErrors: archive.errors ?? [], parameters: { train: TRAIN, horizon: HORIZON, buffer: BUFFER,
      bucket: BUCKET, halfLifeBars: 6, contraction: .01 }, perContract, totals: summarize(observations),
    dates: [...new Set(observations.map(r => r.date))].sort(),
    byDate: Object.fromEntries([...new Set(observations.map(r => r.date))].sort()
      .map(d => [d, summarize(observations.filter(r => r.date === d))])),
    caveats: ['descriptive only; no liquidation or position-side observations',
      'OI and price extrema in a bar have unknown order; no causal claim',
      'paired rows and instruments are correlated; no significance claim',
      'volume baseline may differ in distance; compare reported distances',
      'no-trade intervals break samples rather than being interpolated'] };
}
if (require.main === module) {
  const load = p => JSON.parse(fs.readFileSync(p, 'utf8'));
  const [archivePath = 'oi-state/archive.json', ledgerPath = 'oi-state/history.json',
    outputPath = 'oi-state/study.json'] = process.argv.slice(2);
  const result = report(load(archivePath), fs.existsSync(ledgerPath) ? load(ledgerPath) : undefined);
  fs.writeFileSync(outputPath, JSON.stringify(result, null, 2));
  const lines = ['### M5: исследовательский эксперимент v0',
    'Контракт | Сверенные даты | Исключено | Окна | Парные наблюдения',
    '---|---:|---:|---:|---:'];
  for (const [code, r] of Object.entries(result.perContract))
    lines.push([code, r.verified, r.observed - r.verified, r.windows, r.n].join(' | '));
  lines.push('Наблюдения не равны ликвидациям. Пустая выборка не означает отсутствие событий.');
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
  console.log(lines.join('\n'));
}
module.exports = { inspect, select, outcome, samples, summarize, report };
