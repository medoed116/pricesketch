import { mkdir, rm, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { timeframes, minuteGridVersion, usesMinuteGrid } from '../src/data/instruments';
import { aggregateCandles, aggregateConfirmedHigherCandles, recoverHourlyCandles } from '../src/data/aggregate';
import { verifiedFibonacciCandles, disputedTenMinuteWindows } from './fibonacci-integrity';
import type { MoexCandle } from '../src/data/moex';
import type { Timeframe } from '../src/data/instruments';
import type { MarketPage } from '../src/data/market';

const previousBase = 'https://medoed116.github.io/pricesketch/data/market/';

type Get = (path: string) => Promise<unknown>;

async function published(path: string): Promise<unknown> {
  const response = await fetch(previousBase + path, { cache: 'no-store', signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`Предыдущий снимок недоступен: HTTP ${response.status}`);
  return response.json();
}

function page(value: unknown): MarketPage {
  const data = value as MarketPage;
  if (!data || !Number.isSafeInteger(data.pages) || data.pages < 1 || data.pages > 1000
    || !Number.isFinite(Date.parse(data.updatedAt)) || !Array.isArray(data.candles) || !data.candles.length) {
    throw new Error('Предыдущий снимок повреждён');
  }
  return data;
}

/** При смене схемы пересобираем производные интервалы, а не подменяем dataVersion. */
function migrateHistory(source: Map<Timeframe, MoexCandle[]>, oldVersion: number, newVersion: number): Map<Timeframe, MoexCandle[]> {
  if (oldVersion === newVersion) return source;
  // Версии до 5 не содержат гарантий достоверности восстановленных H1.
  if (oldVersion !== 5 || newVersion !== 6) {
    throw new Error(`Миграция снимка ${oldVersion} → ${newVersion} не поддерживается без подтверждения исходных данных`);
  }
  const minute = source.get('1m')!;
  const ten = source.get('10m')!;
  const nativeHour = source.get('1h')!;
  const day = source.get('D')!;
  const recovery = recoverHourlyCandles(nativeHour, minute, ten);
  const result = new Map(source);
  for (const frame of ['5m', '15m', '30m'] as const) result.set(frame, aggregateCandles(minute, frame));
  result.set('1h', recovery.candles);
  for (const frame of ['3h', '4h'] as const) {
    result.set(frame, aggregateConfirmedHigherCandles(recovery.candles, recovery.uncertainHours, frame));
  }
  result.set('W', aggregateCandles(day, 'W'));
  result.set('M', aggregateCandles(day, 'M'));
  return result;
}

export async function preservePrevious(ticker: string, output: string, dataVersion: number, get: Get = published): Promise<string> {
  const staging = join(output, `.previous-${ticker}`);
  await rm(staging, { recursive: true, force: true });
  let success = '';
  try {
    const source = new Map<Timeframe, MoexCandle[]>();
    let oldVersion: number | undefined;
    let closed: boolean | undefined;
    let lastMinute: number | undefined;
    const newFrames = new Set<string>(['2m','3m','8m','13m','21m','34m','55m','89m','144m','233m','377m','610m','987m']);
    for (const frame of timeframes) {
      const base = `${encodeURIComponent(ticker)}/${frame}`;
      let first: MarketPage;
      try { first = page(await get(`${base}/0.json`)); }
      catch (error) {
        // Only an absent new interval is eligible for reconstruction. Corrupt or
        // inconsistent published pages must never be silently ignored.
        if (newFrames.has(frame) && error instanceof Error && /(?:HTTP\s*404|HTTP\s*410|not found)/i.test(error.message)) continue;
        throw error;
      }
      if (!success) {
        success = first.updatedAt;
        oldVersion = first.dataVersion;
        closed = first.closed;
        lastMinute = first.lastMinute;
      }
      if (first.updatedAt !== success || first.dataVersion !== oldVersion) {
        throw new Error('Предыдущие интервалы относятся к разным снимкам или версиям');
      }
      const pages = [first];
      for (let i = 1; i < first.pages; i++) pages.push(page(await get(`${base}/${i}.json`)));
      const tail = page(await get(`${base}/tail.json`));
      if ([...pages, tail].some(item => item.updatedAt !== success || item.dataVersion !== oldVersion
        || item.pages !== first.pages || item.lastMinute !== lastMinute)) {
        throw new Error('Предыдущий снимок изменился во время копирования');
      }
      const candles = pages.reverse().flatMap(item => item.candles);
      if (!candles.length || candles.some((candle, i) => !Number.isSafeInteger(candle.time)
        || (i > 0 && candle.time <= candles[i - 1].time)
        || ![candle.open, candle.high, candle.low, candle.close, candle.volume].every(Number.isFinite)
        || candle.high < Math.max(candle.open, candle.close)
        || candle.low > Math.min(candle.open, candle.close) || candle.volume < 0)) {
        throw new Error(`Повреждён исходный ряд ${ticker} ${frame}`);
      }
      if (JSON.stringify(tail.candles) !== JSON.stringify(candles.slice(-tail.candles.length))) {
        throw new Error(`Хвост не совпадает с историей ${ticker} ${frame}`);
      }
      source.set(frame, candles);
    }
    if (!Number.isSafeInteger(oldVersion) || !Number.isSafeInteger(lastMinute)
      || source.get('1m')!.at(-1)!.time !== lastMinute) {
      throw new Error('Неверная версия или последняя минута резервного снимка');
    }
    const migrated = migrateHistory(source, oldVersion!, dataVersion);
    const minute = migrated.get('1m')!;
    const nativeTen = migrated.get('10m')!;
    const disputes = disputedTenMinuteWindows(minute, nativeTen);
    for (const frame of timeframes) {
      if (!migrated.has(frame)) migrated.set(frame, verifiedFibonacciCandles(minute, nativeTen, frame, disputes));
      const candles = migrated.get(frame)!;
      if (!candles.length) throw new Error(`Пустой интервал после миграции: ${ticker} ${frame}`);
      const dir = join(staging, frame);
      await mkdir(dir, { recursive: true });
      const pages = Math.ceil(candles.length / 500);
      const meta = { dataVersion, updatedAt: success, pages, closed, lastMinute,
        minuteGridVersion: usesMinuteGrid(frame) ? minuteGridVersion : undefined };
      for (let i = 0; i < pages; i++) {
        const end = candles.length - i * 500;
        await writeFile(join(dir, `${i}.json`), JSON.stringify({
          ...meta, candles: candles.slice(Math.max(0, end - 500), end),
        }));
      }
      await writeFile(join(dir, 'tail.json'), JSON.stringify({ ...meta, candles: candles.slice(-16) }));
    }
    try {
      const tape = await get(`${encodeURIComponent(ticker)}/footprint.json`);
      await writeFile(join(staging, 'footprint.json'), JSON.stringify(tape));
    } catch {
      // Лента сделок не обязательна для показа истории свечей.
    }
    // Never destroy a usable snapshot before the replacement is installed.
    const destination = join(output, ticker);
    const backup = join(output, `.backup-${ticker}`);
    await rm(backup, { recursive: true, force: true });
    let hadPrevious = false;
    try {
      await rename(destination, backup);
      hadPrevious = true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    try {
      await rename(staging, destination);
    } catch (error) {
      if (hadPrevious) await rename(backup, destination);
      throw error;
    }
    if (hadPrevious) await rm(backup, { recursive: true, force: true });
    return success;
  } catch (error) {
    await rm(staging, { recursive: true, force: true });
    throw error;
  }
}

export async function copyPreviousDiagnostic(): Promise<void> {
  const response = await fetch('https://medoed116.github.io/pricesketch/data/sber-1h.json', { cache: 'no-store', signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`Прежняя карточка SBER недоступна: HTTP ${response.status}`);
  const text = await response.text();
  const data = JSON.parse(text);
  if (!Array.isArray(data.candles) || !data.candles.length) throw new Error('Прежняя карточка SBER пуста');
  await mkdir('dist/data', { recursive: true });
  await writeFile('dist/data/sber-1h.json', text);
}
