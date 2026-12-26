import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { aggregateCandles } from '../src/data/aggregate';
import { verifyMarketGrouping, uncertainParentBuckets, verifyTradingPeriods } from './market-grouping-verification';
import { instruments, minuteGridVersion, usesMinuteGrid } from '../src/data/instruments';
import type { MarketPage } from '../src/data/market';
import type { MoexCandle } from '../src/data/moex';
import { candleStart } from '../src/data/aggregate';
import { findContracts, loadMoexHistory } from './market-moex';
import { getMoscowDate } from '../src/data/moscow-time';

const frames = [
  { source: '1m', frame: '5m', outputSeconds: 300 },
  { source: '1m', frame: '15m', outputSeconds: 900 },
  { source: '1m', frame: '30m', outputSeconds: 1800 },
  { source: '1h', frame: '3h', outputSeconds: 10800 },
  { source: '1h', frame: '4h', outputSeconds: 14400 },
] as const;
const ohlcv = ['open', 'high', 'low', 'close', 'volume'] as const;
let criticalDifferences = 0;
const coverageCsv = ['ticker,begin_msk,observed_minutes,missing_minutes,minute_times_msk,native_10m_present'];
const retryCsv = ['ticker,interval,begin_msk,original_native_present,retry_native_present,retry_ohlcv,diagnostic'];
const coverageSummary: string[] = [];
const csv = ['ticker,interval,begin_msk,status,differences,'
  + ohlcv.map(field => `from_1m_${field}`).join(',') + ',' + ohlcv.map(field => `iss_${field}`).join(',')];

async function readHistory(dir: string): Promise<MarketPage> {
  const readPage = async (index: number) => JSON.parse(await readFile(`${dir}/${index}.json`, 'utf8')) as MarketPage;
  const first = await readPage(0);
  assert.ok(Number.isSafeInteger(first.pages) && first.pages > 0, dir);
  assert.ok(Number.isFinite(Date.parse(first.updatedAt)), dir);

  const pages = [first, ...await Promise.all(Array.from({ length: first.pages - 1 }, (_, i) => readPage(i + 1)))];
  pages.forEach((page, index) => {
    const label = `${dir}/${index}.json`;
    assert.equal(page.dataVersion, first.dataVersion, label);
    assert.equal(page.updatedAt, first.updatedAt, label);
    assert.equal(page.pages, first.pages, label);
    assert.equal(page.lastMinute, first.lastMinute, label);
    assert.equal(page.minuteGridVersion, first.minuteGridVersion, label);
    const size = page.candles.length;
    assert.ok(size === 500 || (index === pages.length - 1 && size > 0 && size < 500), label);
  });
  return { ...first, candles: pages.reverse().flatMap(page => page.candles) };
}

function verifyCandles(candles: MoexCandle[], period: number, label: string): void {
  let previous = -Infinity;
  for (const candle of candles) {
    const { time, open, high, low, close, volume } = candle;
    assert.ok(Number.isSafeInteger(time) && (time + 3 * 3600) % period === 0 && time > previous, `${label} · время ${time}`);
    assert.ok([open, high, low, close, volume].every(Number.isFinite), `${label} · числа ${time}`);
    assert.ok(high >= Math.max(open, close) && low <= Math.min(open, close) && volume >= 0, `${label} · OHLCV ${time}`);
    previous = time;
  }
}

async function compareIss(ticker: string, frame: '10m' | '1h', minute: MoexCandle[], reference: MoexCandle[], snapshotAt: string): Promise<void> {
  const derived = aggregateCandles(minute, frame);
  const first = Math.max(derived[0].time, reference[0].time);
  const last = derived.at(-1)!.time;
  const byTime = new Map(derived.map(candle => [candle.time, candle]));
  const byIssTime = new Map(reference.map(candle => [candle.time, candle]));
  const times = [...new Set([...byTime.keys(), ...byIssTime.keys()])]
    .filter(time => time >= first && time <= last).sort((a, b) => a - b);
  assert.ok(times.length, `${ticker} ${frame} · нет общей истории для сверки`);
  const before = csv.length;
  let confirmed = 0;
  let provisional = 0;
  let missing = 0;
  const snapshotSeconds = Date.parse(snapshotAt) / 1000;
  assert.ok(Number.isFinite(snapshotSeconds), `${ticker} · некорректное время снимка`);
  const frameSeconds = frame === '10m' ? 600 : 3600;
  for (const time of times) {
    const candle = byTime.get(time);
    const iss = byIssTime.get(time);
    const fields = !candle ? ['нет из 1m'] : !iss ? ['нет у ISS'] : ohlcv.filter(field => candle[field] !== iss[field]);
    if (!fields.length) continue;
    const moscow = new Date((time + 3 * 3600) * 1000).toISOString().replace('Z', '+03:00');
    // Время закрытия определяем по началу интервала и timestamp снимка, а не по позиции в массиве.
    // Отсутствующую свечу нельзя объявлять совпавшей или автоматически незакрытой.
    const status = time + frameSeconds > snapshotSeconds ? 'open'
      : !candle || !iss ? 'missing_closed' : 'closed_mismatch';
    let resolved = false;
    let issUnavailable = false;
    if (status === 'missing_closed' && !iss && candle) {
      const instrument = instruments.find(item => item.ticker === ticker)!;
      const day = getMoscowDate(new Date(time * 1000));
      try {
        const contracts = await findContracts(instrument);
        const retry = await loadMoexHistory(instrument, contracts, frame, day, day);
        const fresh = retry.find(item => item.time === time);
        resolved = !!fresh && ohlcv.every(field => fresh[field] === candle[field]);
        retryCsv.push([ticker, frame, moscow, 'false', String(Boolean(fresh)),
          fresh ? JSON.stringify(fresh).replaceAll(',', ';') : '',
          resolved ? 'resolved_exact_match' : fresh ? 'retry_mismatch' : 'still_missing_after_3_attempts'].join(','));
        console.log(`${ticker} ${frame} ${moscow}: повторный ISS запрос: ${resolved ? 'точное совпадение' : fresh ? 'значения различаются' : 'отсутствует'}`);
      } catch (error) {
        issUnavailable = true;
        retryCsv.push([ticker, frame, moscow, 'false', 'unknown', '', JSON.stringify(String(error))].join(','));
        console.warn(`${ticker} ${frame} ${moscow}: повторный ISS запрос не удался: ${error}`);
      }
    }
    if (resolved) {
      csv.push([ticker, frame === '1h' ? '60m' : frame, moscow, 'resolved_on_retry', fields.join('|'),
        ...ohlcv.map(field => candle?.[field]), ...ohlcv.map(field => iss?.[field])].join(','));
      continue;
    }
    if (status === 'open') provisional++;
    else if (status === 'missing_closed' && issUnavailable) {
      // ISS unavailable is not proof that the derived candle is wrong. Preserve
      // uncertainty in the report; never mark it as verified or as a match.
      provisional++;
    }
    else if (status === 'missing_closed') missing++;
    else confirmed++;
    csv.push([ticker, frame === '1h' ? '60m' : frame, moscow, issUnavailable ? 'iss_unavailable_unverified' : status, fields.join('|'),
      ...ohlcv.map(field => candle?.[field]), ...ohlcv.map(field => iss?.[field])].join(','));
  }
  console.log(`${ticker} ${frame === '1h' ? '60m' : frame} ↔ ISS: ${times.length} интервалов, расхождений ${csv.length - before} (расхождений закрытых ${confirmed}, отсутствующих закрытых ${missing}, незакрытых ${provisional})`);
  criticalDifferences += confirmed + missing;
}

const report = JSON.parse(await readFile('dist/data/data-report.json', 'utf8')) as {
  incomplete: { ticker: string }[];
};
for (const instrument of instruments) {
  if (report.incomplete.some(item => item.ticker === instrument.ticker)) {
    console.warn(`${instrument.ticker}: неполный снимок, сверка полного набора интервалов недоступна`);
    continue;
  }
  const root = `dist/data/market/${instrument.ticker}`;
  const [minute, ten, hour, day, week, month] = await Promise.all(['1m', '10m', '1h', 'D', 'W', 'M'].map(frame => readHistory(`${root}/${frame}`)));
  const lastMinute = minute.candles.at(-1)!.time;
  assert.equal(minute.lastMinute, lastMinute, `${instrument.ticker} · последняя минута`);

  for (const [frame, page] of Object.entries({ '10m': ten, '1h': hour, D: day, W: week, M: month })) {
    const label = instrument.ticker + ' · ' + frame;
    assert.equal(page.updatedAt, minute.updatedAt, label);
    assert.equal(page.dataVersion, minute.dataVersion, label);
    assert.equal(page.lastMinute, lastMinute, label);
  }
  verifyCandles(minute.candles, 60, instrument.ticker + ' 1m');
  verifyCandles(ten.candles, 600, instrument.ticker + ' 10m');
  verifyCandles(hour.candles, 3600, instrument.ticker + ' 1h');
  verifyCandles(day.candles, 1, instrument.ticker + ' D');
  verifyTradingPeriods(day.candles, week.candles, month.candles, instrument.ticker);
  console.log(instrument.ticker + ' · проверены торговые даты D и агрегация W/M');

  for (const { source, frame, outputSeconds } of frames) {
    const label = `${instrument.ticker} ${frame}`;
    const input = source === '1m' ? minute : hour;
    const output = await readHistory(`${root}/${frame}`);
    assert.equal(output.updatedAt, input.updatedAt, label);
    assert.equal(output.lastMinute, lastMinute, label);
    if (usesMinuteGrid(frame)) assert.equal(output.minuteGridVersion, minuteGridVersion, label);
    assert.equal(output.dataVersion, input.dataVersion, label);
    verifyCandles(output.candles, outputSeconds, label);
    const permitted = frame === '3h' || frame === '4h'
      ? uncertainParentBuckets(hour.candles, minute.candles, ten.candles, frame)
      : new Set<number>();
    const omitted = verifyMarketGrouping(input.candles, output.candles, frame, label, permitted);
    if (omitted) console.warn(`${label}: исключено неподтверждённых интервалов: ${omitted}`);
    console.log(`${label}: сверено ${output.candles.length} свечей с ${input.candles.length} свечами ${source}`);
  }

  const nativeTen = new Set(ten.candles.map(candle => candle.time));
  const observedByBucket = new Map<number, number[]>();
  for (const candle of minute.candles) {
    const bucket = candleStart(candle.time, '10m');
    const slots = observedByBucket.get(bucket) ?? [];
    slots.push(candle.time);
    observedByBucket.set(bucket, slots);
  }
  let full = 0;
  let partial = 0;
  let missingNative = 0;
  for (const [bucket, slots] of observedByBucket) {
    const unique = new Set(slots);
    const absent = Array.from({length: 10}, (_, i) => bucket + i * 60).filter(time => !unique.has(time));
    if (absent.length) partial++; else full++;
    if (!nativeTen.has(bucket)) missingNative++;
    const msk = new Date((bucket + 10800) * 1000).toISOString().replace('Z', '+03:00');
    coverageCsv.push([instrument.ticker, msk, unique.size, absent.length,
      [...unique].sort((a,b)=>a-b).map(time => new Date((time + 10800)*1000).toISOString().slice(11,16)).join('|'),
      nativeTen.has(bucket)].join(','));
  }
  coverageSummary.push(`${instrument.ticker}: полных 10m=${full}, неполных=${partial}, нет нативных=${missingNative}`);
  await compareIss(instrument.ticker, '10m', minute.candles, ten.candles, minute.updatedAt);
  await compareIss(instrument.ticker, '1h', minute.candles, hour.candles, minute.updatedAt);
}

await mkdir('reports', { recursive: true });
await writeFile('reports/moex-iss-differences.csv', csv.join('\n') + '\n');
await writeFile('reports/moex-minute-coverage.csv', coverageCsv.join('\n') + '\n');
await writeFile('reports/moex-native-10m-retry.csv', retryCsv.join('\n') + '\n');
console.log('Покрытие минут по всем инструментам:\n' + coverageSummary.join('\n'));
console.log('Диагностика: reports/moex-minute-coverage.csv и reports/moex-native-10m-retry.csv');
console.log(`Всего расхождений с ISS: ${csv.length - 1}; критических завершённых: ${criticalDifferences}; неподтверждённые из-за недоступности ISS остаются в CSV. Список: reports/moex-iss-differences.csv`);
assert.equal(criticalDifferences, 0, `Расхождения/пропуски завершённых интервалов: ${criticalDifferences}; подробности в CSV`);
