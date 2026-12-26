import { expect, test } from 'bun:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { filterCandles } from '../scripts/candle-quality';
import type { SkippedCandle } from '../scripts/candle-quality';
import { preservePrevious } from '../scripts/market-fallback';
import { combineCandles, firstChangedCandle, loadDataVersion, loadMarketPage } from '../src/data/market';
import { getCandles } from '../src/data/moex';
import { instruments, timeframes } from '../src/data/instruments';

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


test('legacy 11-frame fallback refuses short history without replacing existing snapshot', async () => {
  const output = await mkdtemp(join(tmpdir(), 'pricesketch-legacy-fallback-'));
  const { mkdir, writeFile } = await import('node:fs/promises');
  try {
    await mkdir(join(output, 'IRUS.P', '1m'), { recursive: true });
    await writeFile(join(output, 'IRUS.P', '1m', '0.json'), 'original-snapshot');
    const legacy = new Set(['1m','5m','10m','15m','30m','1h','3h','4h','D','W','M']);
    await expect(preservePrevious('IRUS.P', output, 6, async path => {
      const frame = path.split('/')[1];
      if (!legacy.has(frame)) throw new Error('HTTP 404');
      return historicalFixture()(path);
    })).rejects.toThrow('Пустой интервал');
    expect(await readFile(join(output, 'IRUS.P', '1m', '0.json'), 'utf8')).toBe('original-snapshot');
  } finally {
    await rm(output, { recursive: true, force: true });
  }
});

test('legacy 11-frame fallback reconstructs new Fibonacci intervals from sufficient history', async () => {
  const output = await mkdtemp(join(tmpdir(), 'pricesketch-legacy-long-'));
  try {
    const legacy = new Set(['1m','5m','10m','15m','30m','1h','3h','4h','D','W','M']);
    const t = Date.parse('2026-12-04T07:00:00+03:00') / 1000;
    const minutes = Array.from({ length: 3000 }, (_, i) => ({
      time: t + i * 60, open: 100, high: 100, low: 100, close: 100, volume: 1,
    }));
    const ten = Array.from({ length: 300 }, (_, i) => ({
      time: t + i * 600, open: 100, high: 100, low: 100, close: 100, volume: 10,
    }));
    const fixture = (path: string) => {
      const parts = path.split('/');
      const frame = parts[1];
      if (!legacy.has(frame)) throw new Error('HTTP 404');
      if (path.endsWith('footprint.json')) throw new Error('Not available');
      const source = frame === '1m' ? minutes : frame === '10m' ? ten : [valid];
      const pages = Math.ceil(source.length / 500);
      const pageIndex = path.endsWith('tail.json') ? -1 : Number(parts[2].replace('.json', ''));
      const candles = pageIndex === -1 ? source.slice(-16)
        : source.slice(Math.max(0, source.length - (pageIndex + 1) * 500), source.length - pageIndex * 500);
      return { updatedAt: '2026-12-04T09:00:00.000Z', pages, dataVersion: 6,
        lastMinute: minutes.at(-1)!.time, candles };
    };
    await preservePrevious('IRUS.P', output, 6, async path => fixture(path));
    for (const frame of ['2m','3m','8m','13m','21m','34m','55m','89m','144m','233m','377m','610m','987m']) {
      const saved = JSON.parse(await readFile(join(output, 'IRUS.P', frame, '0.json'), 'utf8'));
      expect(saved.candles.length).toBeGreaterThan(0);
      expect(saved.minuteGridVersion).toBe(2);
    }
  } finally {
    await rm(output, { recursive: true, force: true });
  }
});


test('corrupt new Fibonacci backup is not treated as missing', async () => {
  const output = await mkdtemp(join(tmpdir(), 'pricesketch-corrupt-fibonacci-'));
  try {
    await expect(preservePrevious('IRUS.P', output, 6, async path => {
      if (path.includes('/2m/0.json')) return { corrupted: true };
      return historicalFixture()(path);
    })).rejects.toThrow('Предыдущий снимок повреждён');
    expect(await Bun.file(join(output, 'IRUS.P', '1m', '0.json')).exists()).toBe(false);
  } finally {
    await rm(output, { recursive: true, force: true });
  }
});

test('слияние упорядоченных страниц совпадает с эталоном на пересечениях и пропусках', () => {
  const bars = (times: number[], close: number) => Object.freeze(times.map(time => Object.freeze({ ...valid, time, close })));
  for (const left of [[], [1, 2, 4, 5], [3, 8], [9, 10]]) {
    for (const right of [[], [0, 2, 3], [1, 2, 4, 5], [2, 6, 7], [11]]) {
      const a = bars(left, 100), b = bars(right, 102);
      const expected = [...new Map([...a, ...b].map(bar => [bar.time, bar])).values()].sort((x, y) => x.time - y.time);
      expect(combineCandles(a, b)).toEqual(expected);
    }
  }
});

test('общий запрос версии переживает отмену одного окна, следующий запрос читает новую версию', async () => {
  const original = globalThis.fetch;
  let requests = 0;
  globalThis.fetch = (async () => Response.json({ dataVersion: ++requests })) as typeof fetch;
  try {
    const controller = new AbortController();
    const first = loadDataVersion(controller.signal).catch(error => error.name);
    const second = loadDataVersion();
    controller.abort();
    expect(await first).toBe('AbortError');
    expect(await second).toBe(1);
    expect(await loadDataVersion()).toBe(2);
  } finally { globalThis.fetch = original; }
});

test('клиент отклоняет повреждённый OHLCV и не принимает строку за статус торгов', async () => {
  const original = globalThis.fetch;
  try {
    for (const patch of [{ candles: [{ ...valid, low: 110 }] }, { candles: [{ ...valid, volume: -1 }] }, { closed: 'false' }]) {
      globalThis.fetch = (async () => Response.json({ dataVersion: 6, updatedAt: '2027-01-08T10:00:00Z',
        pages: 1, candles: [valid], ...patch })) as typeof fetch;
      await expect(loadMarketPage(instruments[0], '1m', 0, undefined, 'no-cache', 6)).rejects.toThrow(/некорректный/);
    }
  } finally { globalThis.fetch = original; }
});
