import { expect, test } from 'bun:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { filterCandles } from '../scripts/candle-quality';
import type { SkippedCandle } from '../scripts/candle-quality';
import { preservePrevious } from '../scripts/market-fallback';
import { combineCandles, firstChangedCandle } from '../src/data/market';
import { getCandles } from '../src/data/moex';
import { timeframes } from '../src/data/instruments';

const time = Date.parse('2026-12-04T13:00:00+03:00') / 1000;
const valid = { time, open: 100, high: 105, low: 95, close: 101, volume: 20 };

test('Tail объединяется с историей по времени, свежая свеча заменяет старую без дубликата', () => {
  const old = [valid, { ...valid, time: time + 60, close: 102 }];
  const tail = [{ ...valid, time: time + 60, close: 104 }, { ...valid, time: time + 120, close: 105 }];
  const combined = combineCandles(old, tail);
  expect(combined.map(candle => candle.time)).toEqual([time, time + 60, time + 120]);
  expect(combined[1].close).toBe(104);
  expect(firstChangedCandle(old, combined, 1)).toBe(1);
});

test('Некорректные свечи пропускаются с причиной, валидные сохраняются', () => {
  const report: SkippedCandle[] = [];
  const input = [valid, { ...valid, time: time + 60, high: 90 },
    { ...valid, time: time + 120, open: 0 },
    { ...valid, time: Date.parse('2026-12-04T03:00:00+03:00') / 1000 }];
  expect(filterCandles(input, 'IRUS.P', '1m', report)).toEqual([valid]);
  expect(report.map(item => item.reason)).toEqual([
    'Нарушены границы OHLC', 'Некорректная или нулевая цена', 'Время вне доступного окна торгов МСК',
  ]);
  expect(report.every(item => item.ticker === 'IRUS.P' && item.interval === '1m')).toBe(true);
});

function historicalFixture(version = 5) {
  const start = Date.parse('2026-12-04T09:00:00+03:00') / 1000;
  const minutes = Array.from({ length: 60 }, (_, i) => ({ ...valid, time: start + i * 60, open: 100 + i,
    high: 105 + i, low: 95 + i, close: 101 + i, volume: 1 }));
  const ten = Array.from({ length: 6 }, (_, i) => ({ ...valid, time: start + i * 600 }));
  const hour = [{ ...valid, time: start }];
  const byFrame: Record<string, typeof minutes> = {};
  for (const frame of timeframes) byFrame[frame] = frame === '1m' ? minutes
    : frame === '10m' ? ten : frame === '1h' ? hour : [{ ...valid, time: start }];
  return (path: string) => {
    if (path.endsWith('footprint.json')) throw new Error('Лента недоступна');
    const frame = path.split('/')[1];
    const candles = byFrame[frame];
    return { updatedAt: '2026-12-04T09:00:00.000Z', pages: 1, dataVersion: version,
      lastMinute: minutes.at(-1)!.time, candles: path.endsWith('tail.json') ? candles.slice(-16) : candles };
  };
}

test('Fallback 5→6 пересчитывает 30m и метаданные без фиктивных OHLCV', async () => {
  const output = await mkdtemp(join(tmpdir(), 'pricesketch-fallback-'));
  try {
    const lastSuccess = await preservePrevious('IRUS.P', output, 6, async path => historicalFixture()(path));
    expect(lastSuccess).toBe('2026-12-04T09:00:00.000Z');
    const page = JSON.parse(await readFile(join(output, 'IRUS.P/30m/0.json'), 'utf8'));
    const tail = JSON.parse(await readFile(join(output, 'IRUS.P/30m/tail.json'), 'utf8'));
    expect(page.dataVersion).toBe(6);
    expect(page.minuteGridVersion).toBe(2);
    expect(page.candles).toHaveLength(2);
    expect(page.candles[0].volume).toBe(30);
    expect(page.candles[1].close).toBe(160);
    expect(tail.candles).toEqual(page.candles);
    for (const frame of timeframes) {
      const saved = JSON.parse(await readFile(join(output, `IRUS.P/${frame}/0.json`), 'utf8'));
      expect(saved.dataVersion).toBe(6);
      expect(saved.candles.length).toBeGreaterThan(0);
    }
  } finally {
    await rm(output, { recursive: true, force: true });
  }
});

test('При HTTP 503 резервный снимок не повреждается', async () => {
  const output = await mkdtemp(join(tmpdir(), 'pricesketch-fallback-'));
  try {
    await preservePrevious('IRUS.P', output, 6, async path => historicalFixture()(path));
    await expect(preservePrevious('IRUS.P', output, 6, async path => {
      if (path.includes('/15m/')) throw new Error('HTTP 503');
      return historicalFixture()(path);
    })).rejects.toThrow('HTTP 503');
    const saved = JSON.parse(await readFile(join(output, 'IRUS.P/30m/0.json'), 'utf8'));
    expect(saved.dataVersion).toBe(6);
    expect(saved.candles).toHaveLength(2);
  } finally {
    await rm(output, { recursive: true, force: true });
  }
});

test('Неизвестная миграция не выдаётся за успешную', async () => {
  const output = await mkdtemp(join(tmpdir(), 'pricesketch-fallback-'));
  try {
    await expect(preservePrevious('IRUS.P', output, 6, async path => historicalFixture(4)(path)))
      .rejects.toThrow('не поддерживается');
  } finally {
    await rm(output, { recursive: true, force: true });
  }
});

test('Плохой повтор минуты не заменяет ранее полученную валидную свечу', async () => {
  const originalFetch = globalThis.fetch;
  const columns = ['begin', 'open', 'high', 'low', 'close', 'volume'];
  const begin = '2026-12-04 13:00:00';
  const report: SkippedCandle[] = [];
  globalThis.fetch = (async input => {
    const start = new URL(String(input)).searchParams.get('start');
    const data = start === '0' ? [[begin, 100, 105, 95, 101, 20], [begin, 100, 90, 95, 101, 20]] : [];
    return new Response(JSON.stringify({ candles: { columns, data } }), { status: 200 });
  }) as typeof fetch;
  try {
    const candles = await getCandles('SBER', '1m', '2026-12-04', '2026-12-04', 'shares', undefined,
      candle => filterCandles([candle], 'SBER', '1m', report).length > 0);
    expect(candles).toEqual([valid]);
    expect(report).toHaveLength(1);
    expect(report[0].reason).toBe('Нарушены границы OHLC');
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test('Итоговая минута индекса в 23:50 сохраняется', () => {
  const report: SkippedCandle[] = [];
  const close = { ...valid, time: Date.parse('2026-12-04T23:50:00+03:00') / 1000 };
  const afterClose = { ...valid, time: Date.parse('2026-12-04T23:51:00+03:00') / 1000 };
  expect(filterCandles([close, afterClose], 'IRUS', '1m', report)).toEqual([close]);
  expect(report).toHaveLength(1);
  expect(report[0].reason).toBe('Время вне доступного окна торгов МСК');
});
