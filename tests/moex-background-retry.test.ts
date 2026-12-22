import { expect, test } from 'bun:test';
import { fetchTable, getCandles, parseRetryAfter } from '../src/data/moex';
import { createMarketRetryPolicy } from '../scripts/moex-background-retry';

const url = new URL('https://iss.moex.com/iss/fixture.json');
const columns = ['begin', 'open', 'high', 'low', 'close', 'volume'];
const row = (minute: string) => ['2026-12-18 10:' + minute + ':00', 100, 105, 95, 101, 20];
const json = (data: unknown[][] = []) => new Response(JSON.stringify({ candles: { columns, data } }), { status: 200 });

test('Retry-After: секунды, HTTP-дата, истёкшая дата и длинное ожидание', () => {
  const now = Date.parse('Tue, 22 Dec 2026 10:00:00 GMT');
  expect(parseRetryAfter('2', now)).toBe(2000);
  expect(parseRetryAfter('Tue, 22 Dec 2026 10:00:03 GMT', now)).toBe(3000);
  expect(parseRetryAfter('Tue, 22 Dec 2026 09:59:00 GMT', now)).toBe(0);
  expect(parseRetryAfter('1.5', now)).toBeUndefined();
  expect(parseRetryAfter(null, now)).toBeUndefined();
  const p = createMarketRetryPolicy(() => 0.5);
  expect([p.timeoutMs(1), p.timeoutMs(2), p.timeoutMs(3)]).toEqual([10000, 10000, 15000]);
  expect([p.delayMs(1), p.delayMs(2), p.delayMs(1, 2000), p.delayMs(1, 6000)]).toEqual([750, 1500, 2000, null]);
});

test('HTTP 503/429: повторяется именно неудачная страница, свечи не теряются', async () => {
  const original = globalThis.fetch;
  const offsets: string[] = [], waits: number[] = [], recovered: number[] = [];
  let failed = 0;
  globalThis.fetch = (async input => {
    const offset = new URL(String(input)).searchParams.get('start')!;
    offsets.push(offset);
    if (offset === '0') return json([row('00')]);
    if (offset === '1' && failed++ < 2) return new Response('', { status: failed === 1 ? 503 : 429, headers: { 'Retry-After': '2' } });
    return offset === '1' ? json([row('01')]) : json();
  }) as typeof fetch;
  try {
    const result = await getCandles('SBER', '1m', '2026-12-18', '2026-12-18', 'shares',
      undefined, undefined, createMarketRetryPolicy(() => 0, async delay => { waits.push(delay); }, undefined,
        info => recovered.push(info.attempt)));
    expect(offsets).toEqual(['0', '1', '1', '1', '2']);
    expect(waits).toEqual([2000, 2000]);
    expect(recovered).toEqual([3]);
    expect(result).toHaveLength(2);
    expect(result[1].time - result[0].time).toBe(60);
  } finally { globalThis.fetch = original; }
});

test('постоянная ошибка останавливается после трёх попыток', async () => {
  const original = globalThis.fetch;
  let calls = 0;
  const waits: number[] = [];
  globalThis.fetch = (async () => { calls++; return new Response('', { status: 503 }); }) as typeof fetch;
  try {
    await expect(fetchTable(url, 'candles', createMarketRetryPolicy(() => 0, async n => { waits.push(n); }))).rejects.toThrow('HTTP 503');
    expect(calls).toBe(3);
    expect(waits).toEqual([500, 1000]);
  } finally { globalThis.fetch = original; }
});

test('HTTP 400, повреждённая таблица и длинный Retry-After не повторяются', async () => {
  const original = globalThis.fetch;
  const results = [() => new Response('', { status: 400 }), () => new Response('{}', { status: 200 }),
    () => new Response('', { status: 429, headers: { 'Retry-After': '60' } })];
  try {
    for (const result of results) {
      let calls = 0;
      globalThis.fetch = (async () => { calls++; return result(); }) as typeof fetch;
      await expect(fetchTable(url, 'candles', createMarketRetryPolicy(() => 0, async () => { throw new Error('не должно ждать'); }))).rejects.toThrow();
      expect(calls).toBe(1);
    }
  } finally { globalThis.fetch = original; }
});

test('прерванный запрос повторяется, а прежняя политика клиента без ожидания сохранена', async () => {
  const original = globalThis.fetch;
  let calls = 0;
  const waits: number[] = [];
  globalThis.fetch = (async (_input, init) => {
    if (++calls === 1) return new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true });
    });
    return json();
  }) as typeof fetch;
  try {
    await fetchTable(url, 'candles', { ...createMarketRetryPolicy(() => 0, async n => { waits.push(n); }), timeoutMs: () => 5 });
    expect(calls).toBe(2);
    expect(waits).toEqual([500]);
    calls = 0;
    globalThis.fetch = (async () => ++calls < 3 ? new Response('', { status: 503 }) : json()) as typeof fetch;
    await fetchTable(url, 'candles');
    expect(calls).toBe(3);
  } finally { globalThis.fetch = original; }
});
