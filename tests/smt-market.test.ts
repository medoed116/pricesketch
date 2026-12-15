import { expect, test } from 'bun:test';
import { createSmtMarketLoader, synchronizeSmt } from '../src/data/smt-market';
import type { SmtMarketRequest } from '../src/data/smt-market';
import type { MarketPage } from '../src/data/market';
import { smtDivergence } from '../src/trading-intelligence/smc/smt';

const request: SmtMarketRequest = {
  a: { ticker: 'IRUS.P', tickSize: 0.5 }, b: { ticker: 'IRUS', tickSize: 0.01 },
  frame: '1m', depth: 100, minCommonBars: 5, maxAgeSeconds: 1800,
};
const start = Date.parse('2026-12-15T10:00:00Z') / 1000;
const stamp = start + 15 * 60;
const iso = (time: number) => new Date(time * 1000).toISOString();
function snapshot(leg = request.a, count = 6, offset = 0) {
  const page: MarketPage = {
    dataVersion: 3, pages: 1, updatedAt: iso(stamp),
    candles: Array.from({ length: count }, (_, i) => ({
      time: start + offset + 60 * i, open: 100, close: 100, high: 101, volume: 0,
      low: i === 1 ? 90 : i === 3 ? (leg.ticker === 'IRUS' ? 91 : 89.5) : 99,
    })),
  };
  return { ticker: leg.ticker, frame: request.frame, page, receivedAt: stamp + 1 };
}
const left = () => snapshot();
const right = () => snapshot(request.b);
const sync = (a = left(), b = right(), asOf = stamp + 10, config = request) =>
  synchronizeSmt(config, a, b, 3, asOf);
const refusal = (reason: string) => ({ status: 'unknown', reason });
const options = { pivot: { left: 1, right: 1, scale: 'swing', equalPolicy: 'reject' },
  correlation: 'positive', toleranceSeconds: 0, maxSpanSeconds: 600 } as const;

test('получение второй страницы ограничивает доступность SMT, подтверждение остаётся биржевым', () => {
  const b = right();
  b.receivedAt = stamp + 9.5;
  expect(sync(left(), b, stamp + 9)).toEqual(refusal('snapshot'));
  const r = sync(left(), b);
  if (r.status !== 'ready') throw Error(r.reason);
  expect([r.a.tickSize, r.b.tickSize, r.updatedAt]).toEqual([0.5, 0.01, stamp]);
  expect(r.a.bars).toHaveLength(5);
  expect(smtDivergence({ ...r.a, asOf: stamp + 9 }, r.b, options).events).toEqual([]);
  expect(smtDivergence(r.a, r.b, options).events).toMatchObject([
    { availableAt: b.receivedAt, current: { confirmedAt: start + 300 } },
  ]);
});

test('разные начала сессии, внутренний пропуск и односторонний хвост остаются видны ядру', () => {
  const a = snapshot(request.a, 12), b = snapshot(request.b, 10, 60);
  a.page.candles.splice(3, 1);
  const r = sync(a, b);
  if (r.status !== 'ready') throw Error(r.reason);
  expect([r.commonBars, r.a.bars.length, r.b.bars.length]).toEqual([8, 10, 9]);
  expect(r.a.bars[2].closeTime).toBe(start + 180);
  expect(r.b.bars[2].time).toBe(start + 180);
  expect(smtDivergence(r.a, r.b, options).gaps).toEqual({ a: 1, b: 0 });
});

test('нет общего непрерывного прогрева, включая касание границ', () => {
  expect(sync(left(), snapshot(request.b, 6, 300))).toEqual(refusal('coverage'));
  const b = snapshot(request.b, 8);
  b.page.candles.splice(3, 1);
  expect(sync(snapshot(request.a, 8), b)).toEqual(refusal('coverage'));
  expect(sync(left(), right(), stamp + 10, { ...request, depth: 5 })).toEqual(refusal('coverage'));
});

test('сдвиг, дубли и несовместимая минутная сетка', () => {
  expect(sync(left(), snapshot(request.b, 6, 1))).toEqual(refusal('grid'));
  const a = left();
  a.page.candles[1].time = start;
  expect(sync(a)).toEqual(refusal('grid'));
  expect(sync({ ...left(), frame: '5m' }, right(), stamp + 10, { ...request, frame: '5m' })).toEqual(refusal('version'));
  expect(sync({ ...left(), frame: '10m' })).toEqual(refusal('selection'));
});

test('сессионное сокращение 23:45–23:50 и невозможный интервал 23:50', () => {
  function evening(leg: SmtMarketRequest['a'], minutes: number) {
    const s = snapshot(leg);
    s.frame = minutes === 15 ? '15m' : '5m';
    const end = start + 10 * 3600 + 50 * 60;
    s.page.minuteGridVersion = 2;
    s.page.candles.forEach((c, i) => c.time = end - (5 - i) * minutes * 60 - (minutes === 15 ? 300 : 0));
    s.page.updatedAt = iso(end + 1);
    s.page.lastMinute = end;
    s.receivedAt = end + 2;
    return s;
  }
  for (const minutes of [5, 15]) {
    const a = evening(request.a, minutes);
    const r = sync(a, evening(request.b, minutes), a.receivedAt, { ...request, frame: a.frame });
    if (minutes === 5) expect(r).toEqual(refusal('grid'));
    else expect(r).toMatchObject({ status: 'ready', lastCommonClose: a.receivedAt - 2 });
  }
});

test('поздняя загрузка и closed не подтверждают открытую на момент сборки свечу', () => {
  const a = snapshot(request.a, 16), b = snapshot(request.b, 16);
  a.page.closed = true;
  a.page.lastMinute = stamp;
  expect(sync(a, b)).toMatchObject({ status: 'ready', commonBars: 15, lastCommonClose: stamp });
  const short = snapshot(request.a, 5);
  short.page.closed = true;
  expect(sync(short)).toEqual(refusal('coverage'));
  short.page.lastMinute = start + 300;
  expect(sync(short).status).toBe('ready');
});

test('смешение сборок, устаревшая история, будущая метка, версия, OHLC и выбор', () => {
  const b = right();
  b.page.updatedAt = iso(stamp - 1);
  expect(sync(left(), b)).toEqual(refusal('snapshot'));
  expect(sync(left(), right(), stamp + 1801)).toEqual(refusal('stale'));
  expect(sync(left(), right(), stamp + 1300)).toEqual(refusal('stale'));
  expect(sync({ ...left(), receivedAt: stamp - 1 })).toEqual(refusal('snapshot'));
  const a = left();
  a.page.dataVersion++;
  expect(sync(a)).toEqual(refusal('version'));
  a.page.dataVersion--;
  a.page.candles[0].high = 0;
  expect(sync(a)).toEqual(refusal('invalid'));
  for (const change of [{ b: request.a }, { depth: 501 }, { a: { ticker: 'X', tickSize: 1 } },
    { b: { ...request.b, tickSize: 0 } }]) {
    expect(sync(left(), right(), stamp + 10, { ...request, ...change } as SmtMarketRequest)).toEqual(refusal('selection'));
  }
});

function fixture() {
  const calls: (number | 'tail')[] = [];
  const state = { version: 3, time: stamp + 5, updated: stamp };
  const api = {
    version: async () => state.version, now: () => state.time,
    page: async (leg: { ticker: string }, _frame: string, index: number | 'tail') => {
      calls.push(index);
      const { page } = snapshot(leg.ticker === request.a.ticker ? request.a : request.b);
      return { ...page, updatedAt: iso(state.updated), dataVersion: state.version };
    },
  };
  return { api, state, calls };
}

test('общий запрос, проверка tail без повторного получения истории, новая сборка и версия', async () => {
  const { api, state, calls } = fixture();
  const loader = createSmtMarketLoader(api);
  const first = loader.load(request);
  expect(loader.load(request)).toBe(first);
  const r = await first;
  if (r.status !== 'ready') throw Error(r.reason);
  state.time++;
  expect(await loader.load(request)).toMatchObject({ status: 'ready', a: { receivedAt: stamp + 5 } });
  expect(calls).toEqual([0, 0, 'tail', 'tail']);
  state.updated++;
  const next = await loader.load(request);
  if (next.status !== 'ready') throw Error(next.reason);
  expect(next.a.version).not.toBe(r.a.version);
  expect(calls.slice(-4)).toEqual(['tail', 'tail', 0, 0]);
  state.version++;
  expect(await loader.load(request)).toMatchObject({ status: 'ready' });
  expect(calls.slice(-2)).toEqual([0, 0]);
});

test('смена манифеста в полёте и ошибка сети не возвращают пару', async () => {
  const { api, state } = fixture();
  api.version = async () => state.version++;
  expect(await createSmtMarketLoader(api).load(request)).toEqual(refusal('version'));
  api.version = async () => { throw Error(); };
  expect(await createSmtMarketLoader(api).load(request)).toEqual(refusal('unavailable'));
});

test('поздний ответ после смены контекста не вытесняет новый кэш, явная отмена', async () => {
  const { api, calls } = fixture();
  const gate = Promise.withResolvers<void>();
  const page = api.page;
  api.page = async (...args) => {
    const pending = page(...args);
    if (calls.length <= 2) await gate.promise;
    return pending;
  };
  const loader = createSmtMarketLoader(api);
  const old = loader.load(request);
  await Promise.resolve();
  const swapped = { ...request, a: request.b, b: request.a };
  expect(await loader.load(swapped)).toMatchObject({ status: 'ready', a: { symbol: 'IRUS' } });
  gate.resolve();
  expect(await old).toEqual(refusal('cancelled'));
  await loader.load(swapped);
  expect(calls.slice(-2)).toEqual(['tail', 'tail']);
  const pending = loader.load(request);
  loader.cancel();
  expect(await pending).toEqual(refusal('cancelled'));
});
