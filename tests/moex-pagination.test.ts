import { expect, test } from 'bun:test';
import { getCandles, RepeatedCandlePageError } from '../src/data/moex';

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
