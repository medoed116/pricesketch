import { expect, test } from 'bun:test';
import { getCandles, RepeatedCandlePageError } from '../src/data/moex';
import { loadCompleteDateRanges, loadMoexHistory } from '../scripts/market-moex';
import { instruments } from '../src/data/instruments';
import { moscowTimeToUnixSeconds } from '../src/data/moscow-time';

test('Повтор страницы ISS сохраняет уже полученные настоящие свечи в диагностируемой ошибке', async () => {
  const originalFetch = globalThis.fetch;
  const data = [
    ['2026-12-18 09:00:00', 100, 102, 99, 101, 10],
    ['2026-12-18 10:00:00', 101, 103, 100, 102, 12],
  ];
  globalThis.fetch = async () => new Response(JSON.stringify({ candles: {
    columns: ['begin', 'open', 'high', 'low', 'close', 'volume'], data,
  } }), { status: 200, headers: { 'content-type': 'application/json' } });
  try {
    let error: unknown;
    try { await getCandles('MMH7', '1h', '2026-12-18', '2026-12-18', 'forts'); }
    catch (caught) { error = caught; }
    expect(error).toBeInstanceOf(RepeatedCandlePageError);
    expect((error as RepeatedCandlePageError).partialCandles).toHaveLength(2);
    expect((error as RepeatedCandlePageError).partialCandles.map(candle => candle.close)).toEqual([101, 102]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Частичная пагинация отбрасывается, а непересекающиеся полные диапазоны сохраняются', async () => {
  const partial = { time: 1, open: 1, high: 999, low: 1, close: 999, volume: 999 };
  const first = { time: Date.parse('2026-12-01T09:00:00Z') / 1000, open: 1, high: 2, low: 1, close: 2, volume: 1 };
  const second = { ...first, time: Date.parse('2026-12-03T09:00:00Z') / 1000, close: 3 };
  const ranges: string[] = [];
  const result = await loadCompleteDateRanges(async (from, till) => {
    ranges.push(`${from}:${till}`);
    if (from === '2026-12-01' && till === '2026-12-03') throw new RepeatedCandlePageError([partial]);
    return from === '2026-12-01' ? [first] : [second];
  }, '2026-12-01', '2026-12-03');
  expect(result).toEqual([first, second]);
  expect(result).not.toContain(partial);
  expect(ranges).toEqual(['2026-12-01:2026-12-03', '2026-12-01:2026-12-02', '2026-12-03:2026-12-03']);
});

test('Повтор ISS в минимальном диапазоне не превращает нулевое восстановление в успех', async () => {
  const partial = { time: 1, open: 1, high: 100, low: 1, close: 100, volume: 50 };
  await expect(loadCompleteDateRanges(async () => { throw new RepeatedCandlePageError([partial]); },
    '2026-12-01', '2026-12-01')).rejects.toBeInstanceOf(RepeatedCandlePageError);
});

test('10m OHLCV загружается из native ISS и передаётся без агрегации минут', async () => {
  const originalFetch = globalThis.fetch;
  const rows = Array.from({ length: 6 }, (_, i) => [
    `2026-12-18 10:${String((i % 6) * 10).padStart(2, '0')}:00`,
    100 + i, 110 + i, 90 + i, 105 + i, 1000 + i,
  ]);
  let interval: string | null = null;
  globalThis.fetch = async input => {
    const url = new URL(String(input));
    interval = url.searchParams.get('interval');
    return new Response(JSON.stringify({ candles: {
      columns: ['begin', 'open', 'high', 'low', 'close', 'volume'],
      data: url.searchParams.get('start') === '0' ? rows : [],
    } }), { status: 200 });
  };
  try {
    const ticker = instruments.find(item => item.ticker === 'SBER')!;
    const candles = await loadMoexHistory(ticker, [], '10m', '2026-12-18', '2026-12-18');
    expect(interval).toBe('10');
    expect(candles).toEqual(rows.map(([time, open, high, low, close, volume]) => ({
      time: moscowTimeToUnixSeconds(String(time)), open, high, low, close, volume,
    })));
  } finally {
    globalThis.fetch = originalFetch;
  }
});
