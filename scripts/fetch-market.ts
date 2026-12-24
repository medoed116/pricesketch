import manifest from '../public/data/market/manifest.json';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { aggregateCandles, aggregateConfirmedHigherCandles, recoverHourlyCandles } from '../src/data/aggregate';
import { disputedTenMinuteWindows, verifiedFibonacciCandles } from './fibonacci-integrity';
import { instruments, minuteFrames, minuteGridVersion, timeframes, usesMinuteGrid } from '../src/data/instruments';
import type { Instrument, Timeframe } from '../src/data/instruments';
import { getMoscowDate } from '../src/data/moscow-time';
import { getMarketClosed } from '../src/data/moex';
import type { MoexCandle } from '../src/data/moex';
import { RepeatedCandlePageError } from '../src/data/moex';
import { publishTape } from './market-trades';
import { filterCandles } from './candle-quality';
import type { SkippedCandle } from './candle-quality';
import { recoverMarket } from './market-recovery';
import { preservePrevious } from './market-fallback';
import { findContracts, loadMoexHistory, shiftDate } from './market-moex';

const output = 'dist/data/market';
const pageSize = 500;
const now = new Date();
const till = getMoscowDate(now);
const updatedAt = now.toISOString();
const diagnostic = await readFile('dist/data/diagnostic-report.json', 'utf8')
  .then(text => JSON.parse(text) as { skipped: SkippedCandle[]; stale: boolean })
  .catch(() => ({ skipped: [] as SkippedCandle[], stale: true }));
const skipped: SkippedCandle[] = [...diagnostic.skipped];
const stale: { ticker: string; lastSuccess: string; reason: string }[] = [];
const incomplete: { ticker: string; intervals: string[]; reason: string; status: 'incomplete' | 'unavailable' | 'fatal' }[] = [];
const recovered: { ticker: string; interval: string; sourceFailure?: string; candlesAdded: number; uncertainHours?: number }[] = [];
type History = Partial<Record<Timeframe, MoexCandle[]>>;
type BaseTimeframe = '1m' | '10m' | '1h' | 'D';

const lookback: Record<BaseTimeframe, number> = { '1m': 38, '10m': 38, '1h': 240, D: 1830 };

async function collect(instrument: Instrument): Promise<{ history: History; closed?: boolean; security?: string; failures: string[] }> {
  const data: History = {};
  const failures: string[] = [];
  let closed: Promise<boolean | undefined> | undefined;
  const read = async (frame: BaseTimeframe, load: () => Promise<MoexCandle[]>) => {
    try {
      const candles = await load();
      const ordered = new Map(candles.map(candle => [candle.time, candle]));
      data[frame] = [...ordered.values()].sort((a, b) => a.time - b.time);
      console.log(`${instrument.ticker} ${frame}: ${ordered.size} свечей`);
    } catch (error) {
      if (error instanceof RepeatedCandlePageError) {
        failures.push(`${frame}: ${error.message}`);
        console.warn(`${instrument.ticker} ${frame}: частичная страница (${error.partialCandles.length} свечей) отброшена`);
        return;
      }
      failures.push(`${frame}: ${error instanceof Error ? error.message : String(error)}`);
      console.warn(`${instrument.ticker} ${frame}: ${error}`);
    }
  };

  const contracts = await findContracts(instrument);
  if (instrument.ticker === 'SBER') {
    closed = getMarketClosed(instrument.contract).catch(error => {
      console.warn(`${instrument.ticker}: статус торгов недоступен (${error})`);
      return undefined;
    });
  }
  for (const frame of ['1m', '10m', '1h', 'D'] as const) {
    const interval = frame === 'D' ? '1D' : frame;
    await read(frame, async () => {
      const invalid = (time: unknown, reason: string) => skipped.push({
        ticker: instrument.ticker, interval, time: typeof time === 'string' || typeof time === 'number' ? time : null, reason,
      });
      const accept = (candle: MoexCandle) => filterCandles([candle], instrument.ticker, interval, skipped).length > 0;
      return loadMoexHistory(instrument, contracts, interval, shiftDate(till, -lookback[frame]), till, invalid, accept);
    });
  }

  let uncertainHours = new Set<number>();
  if (data['1m']) {
    const disputes = disputedTenMinuteWindows(data['1m'], data['10m'] ?? []);
    if (disputes.size) console.warn(`${instrument.ticker}: ${disputes.size} интервалов 10m расходятся с минутными OHLCV`);
    for (const frame of minuteFrames) {
      data[frame] = ['5m', '15m', '30m'].includes(frame)
        ? aggregateCandles(data['1m'], frame)
        : verifiedFibonacciCandles(data['1m'], data['10m'] ?? [], frame, disputes, true);
    }
    const recovery = recoverHourlyCandles(data['1h'] ?? [], data['1m'], data['10m'] ?? []);
    const beforeCount = data['1h']?.length ?? 0;
    data['1h'] = recovery.candles;
    uncertainHours = recovery.uncertainHours;
    if (recovery.added > 0 || recovery.uncertainHours.size > 0) {
      recovered.push({ ticker: instrument.ticker, interval: '1h', candlesAdded: recovery.added,
        uncertainHours: recovery.uncertainHours.size });
    }
    if (beforeCount === 0 && recovery.added === 0 && failures.some(failure => failure.startsWith('1h:')))
      console.warn(`${instrument.ticker} 1h: минутные данные не подтвердили ни одной полной часовой свечи`);
  }
  if (data['1h']) {
    data['3h'] = aggregateConfirmedHigherCandles(data['1h'], uncertainHours, '3h');
    data['4h'] = aggregateConfirmedHigherCandles(data['1h'], uncertainHours, '4h');
  }
  if (data.D) {
    data.W = aggregateCandles(data.D, 'W');
    data.M = aggregateCandles(data.D, 'M');
  }
  const security = instrument.series
    ? contracts.find(contract => contract.first <= till && contract.last >= till)?.code
    : instrument.contract;
  return { history: data, closed: await closed, security, failures };
}

async function publish(instrument: Instrument): Promise<boolean> {
  let security: string | undefined;
  let history: History;
  let closed: boolean | undefined;
  let failures: string[] = [];
  try {
    ({ history, closed, security, failures } = await collect(instrument));
  } catch (error) {
    console.warn(`${instrument.ticker}: ${error}`);
    history = {};
    failures.push(error instanceof Error ? error.message : String(error));
  }

  const available = timeframes.filter(frame => history[frame]?.length);
  if (failures.length || available.length !== timeframes.length) {
    const reason = failures.join('; ') || 'Недоступны интервалы: ' + timeframes.filter(frame => !available.includes(frame)).join(', ');
    const recovery = await recoverMarket(instrument.ticker, available.length,
      () => preservePrevious(instrument.ticker, output, manifest.dataVersion));
    if (recovery.status === 'stale') {
      stale.push({ ticker: instrument.ticker, lastSuccess: recovery.lastSuccess, reason });
      return true;
    }
    incomplete.push({ ticker: instrument.ticker, status: recovery.status,
      intervals: timeframes.filter(frame => !available.includes(frame)), reason });
    if (recovery.status === 'fatal') return false;
    if (recovery.status === 'unavailable') return true;
    // Never replace a complete prior snapshot with a partial collection.
    return false;
  }

  const lastMinute = history['1m']?.at(-1)?.time;
  for (const frame of available) {
    const candles = history[frame]!;
    const dir = `${output}/${instrument.ticker}/${frame}`;
    const pages = Math.ceil(candles.length / pageSize);
    const snapshot = { dataVersion: manifest.dataVersion, updatedAt, pages, closed, lastMinute,
      minuteGridVersion: usesMinuteGrid(frame) ? minuteGridVersion : undefined };
    await mkdir(dir, { recursive: true });
    for (let page = 0; page < pages; page++) {
      const end = candles.length - page * pageSize;
      const start = Math.max(0, end - pageSize);
      await writeFile(`${dir}/${page}.json`, JSON.stringify({ ...snapshot, candles: candles.slice(start, end) }));
    }
    await writeFile(`${dir}/tail.json`, JSON.stringify({ ...snapshot, candles: candles.slice(-16) }));
  }
  if (security && available.length && instrument.ticker !== 'IRUS') await publishTape(instrument, security, updatedAt, output + '/' + instrument.ticker);
  console.log(`${instrument.ticker}: опубликованы интервалы ${available.join(', ')}`);
  if (instrument.ticker === 'SBER') {
    console.log(`${instrument.ticker}: статус MOEX — ${closed === undefined ? 'неизвестен' : closed ? 'закрыто' : 'открыто'}`);
  }
  return available.length > 0;
}

// Сохраняем прежний максимум шесть одновременно обрабатываемых инструментов.
const results: boolean[] = [];
let nextInstrument = 0;
await Promise.all(Array.from({ length: Math.min(6, instruments.length) }, async () => {
  while (nextInstrument < instruments.length) {
    const index = nextInstrument++;
    results[index] = await publish(instruments[index]);
  }
}));
await mkdir('dist/data', { recursive: true });
await writeFile('dist/data/data-report.json', JSON.stringify({ builtAt: updatedAt, skipped, stale, incomplete, recovered,
  diagnosticStale: diagnostic.stale }, null, 2));
if (results.some(result => !result)) throw new Error('Для одного или нескольких тикеров нет доступных свечей. Сохраняем текущую публикацию.');
