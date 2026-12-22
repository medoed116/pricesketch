import { expect, test } from 'bun:test';
import type { MoexCandle } from '../src/data/moex';
import { compareMinuteRows, dayStart, makeMinuteCandidate, planMinuteIncrement, readMinuteBaseline } from '../scripts/market-incremental';

const candle = (day: string, min = 0, close = 101): MoexCandle => ({
  time: dayStart(day) + 10 * 3600 + min * 60, open: 100, high: 110, low: 90, close, volume: 10,
});

test('перекрытие начинается от последней фактической свечи, а не даты запуска', () => {
  const plan = planMinuteIncrement({ candles: [candle('2026-12-19')], updatedAt: '2026-12-19T17:00:00Z', pages: 1 }, Date.parse('2026-12-22T14:00:00Z'));
  expect(plan.from).toBe('2026-11-14');
  expect(plan.overlapFrom).toBe('2026-12-17');
  expect(plan.till).toBe('2026-12-22');
  expect(plan.stableBefore).toBe(dayStart('2026-12-22'));
});

test('стареющий снимок или будущая метка запрещают эксперимент', () => {
  const now = Date.parse('2026-12-22T14:00:00Z');
  for (const updatedAt of ['2026-12-01T00:00:00Z', '2026-12-23T00:00:00Z']) {
    expect(() => planMinuteIncrement({ candles: [candle('2026-12-19')], updatedAt, pages: 1 }, now)).toThrow();
  }
});

test('перекрытие заменяет изменённую свечу и удаляет отсутствующую; старый край обрезается', () => {
  const old = [candle('2026-11-13'), candle('2026-11-14'), candle('2026-12-19'), candle('2026-12-19', 1)];
  const fresh = [candle('2026-12-19', 0, 105), candle('2026-12-22')];
  expect(makeMinuteCandidate(old, fresh, '2026-11-14', '2026-12-17', '2026-12-22')).toEqual([old[1], ...fresh]);
});

test('пустой ряд, нет общего якоря, свеча вне окна и дубли отклоняются', () => {
  const old = [candle('2026-12-19')];
  const args = ['2026-11-14', '2026-12-17', '2026-12-22'] as const;
  for (const fresh of [[], [candle('2026-12-22')], [candle('2026-12-16'), ...old], [old[0], old[0]]]) {
    expect(() => makeMinuteCandidate(old, fresh, ...args)).toThrow();
  }
});

test('сверка различает missing, extra, changed и не засчитывает текущую дату', () => {
  const a = candle('2026-12-18'), changed = candle('2026-12-19'), extra = candle('2026-12-20'), missing = candle('2026-12-21');
  const result = compareMinuteRows([a, changed, extra, candle('2026-12-22')], [a, { ...changed, volume: 11 }, missing], dayStart('2026-12-22'));
  expect([result.matched, result.missing, result.extra, result.changed, result.equal]).toEqual([1, 1, 1, 1, false]);
});

function fixture() {
  const newest = Array.from({ length: 500 }, (_, i) => candle('2026-12-21', i));
  const older = [candle('2026-12-20')];
  const meta = { dataVersion: 6, pages: 2, updatedAt: '2026-12-21T18:00:00Z', lastMinute: newest.at(-1)!.time };
  return { newest, older, get: async (path: string) => ({ ...meta, candles: path.endsWith('/0.json') ? newest : path.endsWith('/1.json') ? older : newest.slice(-16) }) };
}
test('восстановление опубликованного снимка в хронологическом порядке, включая хвост', async () => {
  const f = fixture();
  expect((await readMinuteBaseline('SBER', 6, f.get)).candles).toEqual([...f.older, ...f.newest]);
});

test('смена версии, метки снимка или хвоста не выдаёт смешанную историю', async () => {
  const f = fixture();
  for (const patch of [
    { path: '/1.json', change: { dataVersion: 5 } },
    { path: '/1.json', change: { updatedAt: '2026-12-21T18:10:00Z' } },
    { path: '/tail.json', change: { candles: f.newest.slice(-15) } },
    { path: '/0.json', change: { candles: f.newest.slice(1) } },
  ]) {
    await expect(readMinuteBaseline('SBER', 6, async path => ({ ...await f.get(path), ...(path.endsWith(patch.path) ? patch.change : {}) }))).rejects.toThrow();
  }
});
