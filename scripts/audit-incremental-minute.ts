import { mkdir, writeFile } from 'node:fs/promises';
import manifest from '../public/data/market/manifest.json';
import { instruments, minuteFrames, type Instrument } from '../src/data/instruments';
import { aggregateCandles } from '../src/data/aggregate';
import type { MoexCandle } from '../src/data/moex';
import { filterCandles, type SkippedCandle } from './candle-quality';
import { findContracts, loadMoexHistory } from './market-moex';
import { compareMinuteRows, dayStart, makeMinuteCandidate, planMinuteIncrement, readMinuteBaseline, validateMinuteRows } from './market-incremental';

// Только диагностика; ни одного файла в dist, никакой публикации и изменения dataVersion.
const tickers = ['SBER', 'IRUS.P', 'MMM7', 'GD1'] as const;
const pub = 'https://medoed116.github.io/pricesketch/data/market/';
const observedAt = new Date();
const reports: Record<string, unknown>[] = [];

async function measure<T>(fn: () => Promise<T>) {
  const start = performance.now();
  const original = globalThis.fetch;
  let requests = 0;
  globalThis.fetch = ((...args: Parameters<typeof fetch>) => { requests++; return original(...args); }) as typeof fetch;
  try {
    const value = await fn();
    return { value, ms: Math.round(performance.now() - start), requests };
  } finally { globalThis.fetch = original; }
}

async function published(path: string) {
  const response = await fetch(pub + path, { cache: 'no-store', signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error('Pages HTTP ' + response.status);
  return response.json();
}

async function audit(instrument: Instrument) {
  const baseline = await measure(() => readMinuteBaseline(instrument.ticker, manifest.dataVersion, published));
  const now = Date.now();
  const plan = planMinuteIncrement(baseline.value, now);
  const contracts = await findContracts(instrument);
  async function load(phase: 'partial' | 'full', from: string, till: string) {
    const skipped: SkippedCandle[] = [];
    const invalid = (time: unknown, reason: string) => skipped.push({
      ticker: instrument.ticker, interval: '1m', time: typeof time === 'string' || typeof time === 'number' ? time : null, reason,
    });
    const accept = (candle: MoexCandle) => filterCandles([candle], instrument.ticker, '1m', skipped).length > 0;
    const rows = await loadMoexHistory(instrument, contracts, '1m', from, till, invalid, accept);
    // Не утверждаем равенство, если хотя бы один источник вернул непригодные записи.
    if (skipped.length) {
      throw new Error(`ISS ${phase} (${from} — ${till}): отвергнуто свечей: ${skipped.length}; примеры: ${JSON.stringify(skipped.slice(0, 8))}`);
    }
    validateMinuteRows(rows, instrument.ticker + ' ISS');
    return rows;
  }
  const partial = await measure(() => load('partial', plan.overlapFrom, plan.till));
  const candidate = makeMinuteCandidate(baseline.value.candles, partial.value, plan.from, plan.overlapFrom, plan.till);
  const full = await measure(() => load('full', plan.from, plan.till));
  if (full.value.some(c => c.time < dayStart(plan.from) || c.time >= dayStart(plan.till) + 86400)) {
    throw new Error('Полный запрос вернул свечу вне запрошенных календарных дат');
  }
  const stable = compareMinuteRows(candidate, full.value, plan.stableBefore);
  const prefix = compareMinuteRows(candidate, full.value, dayStart(plan.overlapFrom));
  const overlap = compareMinuteRows(candidate, full.value, plan.stableBefore, dayStart(plan.overlapFrom));
  const buffered = compareMinuteRows(candidate, full.value, plan.bufferedBefore, plan.stableBefore);
  const recent = compareMinuteRows(candidate, full.value, Infinity, Math.max(plan.stableBefore, plan.bufferedBefore));
  const derived = Object.fromEntries(minuteFrames.map(frame => [frame,
    compareMinuteRows(aggregateCandles(candidate, frame), aggregateCandles(full.value, frame), plan.stableBefore)]));
  const sufficient = prefix.reference > 0 && overlap.reference > 0;
  const stablePass = sufficient && stable.equal && Object.values(derived).every(result => result.equal);
  return {
    ticker: instrument.ticker, status: !sufficient ? 'BLOCKED' : stablePass ? 'MATCH' : 'MISMATCH',
    reason: !sufficient ? 'Недостаточно завершённых свечей в старом участке или перекрытии' : undefined,
    baseline: { updatedAt: baseline.value.updatedAt, pages: baseline.value.pages, rows: baseline.value.candles.length, ms: baseline.ms, requests: baseline.requests },
    plan, partial: { rows: partial.value.length, ms: partial.ms, requests: partial.requests },
    full: { rows: full.value.length, ms: full.ms, requests: full.requests },
    candidate: { rows: candidate.length, coldMs: baseline.ms + partial.ms, coldRequests: baseline.requests + partial.requests },
    stable, prefix, overlap, buffered, recent, derived,
  };
}
for (const ticker of tickers) {
  try {
    const item = await audit(instruments.find(i => i.ticker === ticker)!);
    reports.push(item);
    console.log(JSON.stringify(item));
  } catch (error) {
    const item = { ticker, status: 'BLOCKED', reason: error instanceof Error ? error.message : String(error) };
    reports.push(item);
    console.log(JSON.stringify(item));
  }
}
const output = { observedAt: observedAt.toISOString(), mode: 'read-only', gate: 'strict match prior Moscow calendar days', reports };
await mkdir('reports', { recursive: true });
await writeFile('reports/incremental-minute-audit.json', JSON.stringify(output, null, 2));
console.log('Incremental audit: ' + reports.map(r => r.ticker + '=' + r.status).join(', '));
if (reports.some(r => r.status !== 'MATCH')) process.exitCode = 1;
