'use strict';
// Эксперимент V3.1: оценка агрегированного ОИ, не цены ликвидации.
const fs = require('node:fs');
const { inspect } = require('./oi-m5-study.cjs');
const CODES = Object.freeze(['IMOEXF', 'CNYRUBF', 'USDRUBF']);
const RULES = Object.freeze({
  start: '2026-12-29', dates: 30, train: 12, horizon: 6, halfLife: 6,
  minBuffer: .002, maxBuffer: .02, rangeFactor: 2, bucket: .0005,
  distanceMatch: .8, repeats: 4000, seed: 0x52a7103f,
  minPairs: 200, minCoverage: .25, minDistinct: .20, minEffect: .02
});
const date = s => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s) &&
  Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
const time = s => Date.parse(s.replace(' ', 'T') + ':00+03:00');
const mean = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;
const epsilon = p => Math.abs(p) * 8 * Number.EPSILON;
const safeOI = x => Number.isSafeInteger(x) && x > 0;

function scenarioOffset(past) {
  if (past.length !== RULES.train) throw Error('Неполный прогрев V3.1');
  const ranges = past.map((b, i) => {
    const previous = i ? past[i - 1].price[3] : b.price[0];
    return Math.max(b.price[1] - b.price[2], Math.abs(b.price[1] - previous),
      Math.abs(b.price[2] - previous)) / previous;
  }).sort((a, b) => a - b);
  if (ranges.some(x => !Number.isFinite(x) || x < 0)) throw Error('Некорректный диапазон V3.1');
  const median = (ranges[5] + ranges[6]) / 2;
  return Math.max(RULES.minBuffer, Math.min(RULES.maxBuffer, median * RULES.rangeFactor));
}

function crosses(b, level, side) {
  return side === -1 ? b.price[2] <= level + epsilon(level) : b.price[1] >= level - epsilon(level);
}

// Для каждого окна одна геометрия уровней для обеих моделей.
// Масса OI не соответствует позиции конкретного участника.
function candidates(past, side) {
  if (side !== -1 && side !== 1) throw Error('Неверная сторона V3.1');
  const buffer = scenarioOffset(past);
  const ref = past.at(-1).price[3], step = ref * RULES.bucket;
  const base = past.at(-1).oi[3], totalVolume = past.reduce((s, b) => s + b.volume, 0);
  if (!Number.isFinite(step) || step <= 0 || !safeOI(base) || !safeOI(totalVolume)) throw Error('Некорректная шкала V3.1');
  const levels = new Map();
  for (let i = 0; i < past.length; i++) {
    const b = past[i];
    const before = i ? past[i - 1].oi[3] : b.oi[0];
    const index = Math.round(b.price[3] * (1 + side * buffer) / step);
    const level = index * step;
    if (!Number.isSafeInteger(index) || index <= 0 || !Number.isFinite(level)) throw Error('Некорректная опора V3.1');
    const distance = side * (level - ref);
    if (distance + epsilon(ref) < step) continue;
    let attenuation = 2 ** (-(past.length - 1 - i) / RULES.halfLife), contraction = 1;
    for (let j = i + 1; j < past.length; j++) {
      if (crosses(past[j], level, side)) { attenuation = 0; break; }
      contraction *= Math.min(1, past[j].oi[3] / past[j - 1].oi[3]);
    }
    if (!attenuation) continue;
    const row = levels.get(index) ?? { index, level, distance: distance / ref, oi: 0, volume: 0 };
    row.oi += Math.max(0, b.oi[3] - before) / base * attenuation * contraction;
    row.volume += b.volume / totalVolume * attenuation;
    levels.set(index, row);
  }
  return { ref, base, buffer, levels: [...levels.values()] };
}
function best(levels, field) {
  return levels.filter(x => x[field] > 0).sort((a, b) =>
    b[field] - a[field] || a.distance - b.distance || a.index - b.index)[0] ?? null;
}
function predict(past, side) {
  const { levels, ref, base, buffer } = candidates(past, side);
  const model = best(levels, 'oi');
  if (!model) return null;
  // Ближний объёмный контроль имеет не большее расстояние; совпадения не удаляем.
  const volume = best(levels.filter(x => x.distance + epsilon(model.distance) >= model.distance * RULES.distanceMatch &&
    x.distance <= model.distance + epsilon(model.distance)), 'volume');
  if (!volume) return null;
  const controls = [.8, 1.2].map(k => ref + side * model.distance * ref * k);
  if (controls.some(p => !Number.isFinite(p) || p <= 0)) return null;
  return { ref, base, buffer, model, volume, controls, side,
    availableAt: time(past.at(-1).start) + 300000 };
}

function drop(value, base) {
  if (!safeOI(value) || !safeOI(base)) throw Error('Некорректный OI V3.1');
  return BigInt(value) * 100n <= BigInt(base) * 99n;
}
function evaluate(future, level, base, side) {
  const first = future.find(b => crosses(b, level, side));
  const hit = !!first && first.price[2] <= level + epsilon(level) && first.price[1] >= level - epsilon(level);
  return { hit, gapOnly: !!first && !hit, event: hit && drop(first.oi[3], base),
    lowEvent: hit && drop(first.oi[2], base), first: first?.start ?? null };
}

// Две возможности на окно. Нет прогноза — обе стороны сравнения воздерживаются.
function samples(s) {
  const runs = [];
  let current = [];
  for (const b of s.bins) {
    if (current.length && time(b.start) - time(current.at(-1).start) !== 300000) {
      runs.push(current); current = [];
    }
    current.push(b);
  }
  if (current.length) runs.push(current);
  const rows = [];
  let windows = 0;
  for (const bins of runs) {
    for (let i = 0; i + RULES.train + RULES.horizon <= bins.length; i += RULES.train + RULES.horizon) {
      windows++;
      const past = bins.slice(i, i + RULES.train);
      const future = bins.slice(i + RULES.train, i + RULES.train + RULES.horizon);
      for (const side of [-1, 1]) {
        const p = predict(past, side);
        if (!p) continue;
        const e = level => evaluate(future, level, p.base, side);
        rows.push({ side, availableAt: p.availableAt, same: p.model.index === p.volume.index,
          modelDistance: p.model.distance, volumeDistance: p.volume.distance, buffer: p.buffer,
          model: e(p.model.level), volume: e(p.volume.level), controls: p.controls.map(e) });
      }
    }
  }
  return { windows, opportunities: windows * 2, rows };
}

function summarize(rows, opportunities) {
  if (!Number.isSafeInteger(opportunities) || opportunities < rows.length) throw Error('Некорректный знаменатель V3.1');
  const pairs = rows.length;
  const event = (key, field) => rows.reduce((n, r) => n + Number(r[key][field]), 0);
  const control = field => rows.reduce((n, r) => n + r.controls.filter(x => x[field]).length / 2, 0);
  const modelEvents = event('model', 'event'), volumeEvents = event('volume', 'event');
  return { opportunities, pairs, coverage: opportunities ? pairs / opportunities : null,
    distinct: rows.filter(r => !r.same).length,
    modelEvents, volumeEvents, modelHits: event('model', 'hit'), volumeHits: event('volume', 'hit'),
    modelLowEvents: event('model', 'lowEvent'), volumeLowEvents: event('volume', 'lowEvent'),
    modelGaps: event('model', 'gapOnly'), volumeGaps: event('volume', 'gapOnly'),
    controlEvents: control('event'), controlHits: control('hit'),
    modelDistance: mean(rows.map(r => r.modelDistance)), volumeDistance: mean(rows.map(r => r.volumeDistance)),
    meanBuffer: mean(rows.map(r => r.buffer)),
    pairedModelRate: pairs ? modelEvents / pairs : null, pairedVolumeRate: pairs ? volumeEvents / pairs : null,
    effect: opportunities ? (modelEvents - volumeEvents) / opportunities : null };
}

function merge(archive, ledger, code) {
  const merged = new Map();
  for (const db of [ledger, archive]) {
    if (db?.version !== 1 || !db.history || typeof db.history !== 'object' || Array.isArray(db.history))
      throw Error('Несовместимый архив V3.1');
    const days = db.history[code] ?? [];
    if (!Array.isArray(days) || days.length > 60) throw Error('Некорректная история V3.1: ' + code);
    const seen = new Set();
    for (const s of days) {
      if (!s || !date(s.session) || s.code !== code || seen.has(s.session)) throw Error('Некорректная идентичность V3.1: ' + code);
      seen.add(s.session); merged.set(s.session, s);
    }
  }
  return [...merged.values()].sort((a, b) => a.session.localeCompare(b.session));
}

function chain(days, code) {
  const usable = [], excluded = {};
  let blocked = null;
  for (const s of days) {
    if (s.session < RULES.start) continue;
    const reason = inspect(s, code) || (s.status !== 'verified' ? 'status:' + (s.status ?? 'unknown') : null);
    if (reason) { excluded[reason] = (excluded[reason] ?? 0) + 1; continue; }
    const prev = usable.at(-1);
    if (prev ? s.prevDate !== prev.session : s.prevDate >= RULES.start) {
      blocked = { at: s.session, prevDate: s.prevDate, expected: prev?.session ?? 'before-start' }; break;
    }
    usable.push(s);
    if (usable.length === RULES.dates) break;
  }
  return { usable, excluded, blocked };
}

// Круговая блочная выборка; единица повторной выборки — торговая дата,
// а не сторона, контракт или окно. Открытые данные здесь никогда не участвуют.
function blockInterval(values, length, repeats = RULES.repeats, seed = RULES.seed) {
  if (!Array.isArray(values) || !values.length || values.some(x => !Number.isFinite(x) || Math.abs(x) > 1) ||
      !Number.isSafeInteger(length) || length < 1 || values.length % length ||
      !Number.isSafeInteger(repeats) || repeats < 1 || repeats > 100000) throw Error('Некорректная блочная выборка');
  let state = seed >>> 0;
  const estimates = [];
  for (let r = 0; r < repeats; r++) {
    let total = 0;
    for (let j = 0; j < values.length; j += length) {
      state = (Math.imul(1664525, state) + 1013904223) >>> 0;
      const start = Math.floor(state / 4294967296 * values.length);
      for (let k = 0; k < length; k++) total += values[(start + k) % values.length];
    }
    estimates.push(total / values.length);
  }
  estimates.sort((a, b) => a - b);
  const quantile = p => estimates[Math.floor((estimates.length - 1) * p)];
  return { length, repeats, seed: seed >>> 0, lower: quantile(.025), upper: quantile(.975) };
}

function dataFor(archive, ledger = { version: 1, history: {} }) {
  return Object.fromEntries(CODES.map(code => [code, chain(merge(archive, ledger, code), code)]));
}

function report(archive, ledger) {
  const data = dataFor(archive, ledger), coverage = {};
  for (const code of CODES) {
    const c = data[code], items = c.usable.map(s => ({ session: s.session, stats: samples(s) }));
    coverage[code] = { verified: c.usable.length, days: c.usable.map(s => s.session), excluded: c.excluded,
      chainBreak: c.blocked, opportunities: items.reduce((n, r) => n + r.stats.opportunities, 0),
      pairs: items.reduce((n, r) => n + r.stats.rows.length, 0), daysWithoutWindows: items.filter(r => !r.stats.windows).map(r => r.session) };
    c.items = items;
  }
  const result = { version: 1, method: 'oi-m5-v3.1-prospective', protocol: RULES,
    checkedAt: archive.checkedAt ?? null, sourceErrors: archive.errors ?? [],
    coverage, status: 'waiting', decision: null };
  if (CODES.some(code => data[code].blocked)) {
    result.status = 'blocked-chain'; return result;
  }
  // Согласование дат производится по общей позиции в цепочке, не через
  // пересечение, которое могло бы незаметно исключить неблагоприятный день.
  const common = Math.min(...CODES.map(code => data[code].usable.length));
  for (let i = 0; i < common; i++) {
    if (new Set(CODES.map(code => data[code].usable[i].session)).size !== 1) {
      result.status = 'blocked-calendar'; return result;
    }
  }
  if (common !== RULES.dates) return result;
  if (CODES.some(code => coverage[code].daysWithoutWindows.length)) {
    result.status = 'insufficient-windows'; return result;
  }
  const daily = [];
  for (let i = 0; i < RULES.dates; i++) {
    const contracts = Object.fromEntries(CODES.map(code => {
      const { stats } = data[code].items[i];
      return [code, summarize(stats.rows, stats.opportunities)];
    }));
    daily.push({ date: data[CODES[0]].usable[i].session, contracts,
      effect: mean(CODES.map(code => contracts[code].effect)) });
  }
  const values = daily.map(r => r.effect), perContract = {};
  for (const code of CODES) {
    const items = data[code].items.map(x => x.stats);
    const summary = summarize(items.flatMap(x => x.rows), items.reduce((s, x) => s + x.opportunities, 0));
    perContract[code] = { ...summary, equalDateEffect: mean(daily.map(r => r.contracts[code].effect)) };
  }
  const pairs = CODES.reduce((n, code) => n + perContract[code].pairs, 0);
  const distinct = CODES.reduce((n, code) => n + perContract[code].distinct, 0);
  const effect = mean(values), intervals = [5, 10].map(n => blockInterval(values, n));
  const omitted = Array.from({ length: 6 }, (_, i) => mean(values.filter((_, j) => Math.floor(j / 5) !== i)));
  const reasons = [];
  if (pairs < RULES.minPairs) reasons.push('too-few-pairs');
  if (CODES.some(code => perContract[code].coverage < RULES.minCoverage)) reasons.push('low-coverage');
  if (!pairs || distinct / pairs < RULES.minDistinct) reasons.push('low-distinct-share');
  const adequate = reasons.length === 0;
  if (effect < RULES.minEffect) reasons.push('effect-below-threshold');
  if (intervals.some(x => x.lower <= 0)) reasons.push('interval-includes-nonpositive');
  if (omitted.some(x => x <= 0)) reasons.push('leave-block-out-nonpositive');
  if (CODES.some(code => perContract[code].equalDateEffect < 0)) reasons.push('negative-contract-effect');
  result.status = !adequate ? 'insufficient-pairs' : reasons.length ? 'not-supported' : 'independent-validation-required';
  result.decision = { evidence: result.status, reasons, effect, intervals, leaveBlockOut: omitted,
    pairs, distinct, distinctShare: pairs ? distinct / pairs : null, perContract, daily };
  return result;
}

if (require.main === module) {
  const load = p => JSON.parse(fs.readFileSync(p, 'utf8'));
  const [archive = 'oi-state/archive.json', ledger = 'oi-state/history.json', output = 'oi-v3.json'] = process.argv.slice(2);
  const result = report(load(archive), fs.existsSync(ledger) ? load(ledger) : undefined);
  fs.writeFileSync(output, JSON.stringify(result, null, 2));
  const lines = ['### V3.1 · проспективный протокол', 'Статус: ' + result.status,
    'Контракт | Сверено из 30 | Возможности | Пары', '---|---:|---:|---:'];
  for (const [code, r] of Object.entries(result.coverage))
    lines.push([code, r.verified, r.opportunities, r.pairs].join(' | '));
  lines.push('До полного периода эффект не публикуется. Оценка ОИ не является картой реальных ликвидаций.');
  if (result.decision) lines.push('Эффект на торговую дату: ' + (100 * result.decision.effect).toFixed(2) + ' п.п.');
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
  console.log(lines.join('\n'));
}
module.exports = { RULES, CODES, scenarioOffset, candidates, predict, evaluate, samples, summarize, chain, blockInterval, report };
