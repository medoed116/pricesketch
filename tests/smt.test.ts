import { expect, test } from 'bun:test';
import { smtDivergence } from '../src/trading-intelligence/smc/smt';
import type { SmtOptions } from '../src/trading-intelligence/smc/smt';
import type { SmcInput } from '../src/trading-intelligence/smc/contracts';

const options: SmtOptions = {
  pivot: { left: 1, right: 1, equalPolicy: 'reject', scale: 'swing' },
  correlation: 'positive', toleranceSeconds: 0, maxSpanSeconds: 40,
};
const inverse: SmtOptions = { ...options, correlation: 'inverse' };

// Цены экстремумов на нечётных барах. Противоположная граница постоянна.
function series(symbol: string, levels: number[], offset = 0, tickSize = 1): SmcInput {
  const bars = Array.from({ length: 2 * levels.length + 1 }, (_, i) => {
    const time = offset + i * 10, level = i % 2 ? levels[(i - 1) / 2] : 100;
    return { time, closeTime: time + 10, availableAt: time + 10, closed: true,
      open: 100, close: 100, low: Math.min(99, level), high: Math.max(101, level), volume: 1 };
  });
  return { symbol, timeframe: '10s', version: 'v1', asOf: 1000, bars, tickSize };
}
const a = series('A', [90, 89, 89]);
const b = series('B', [80, 81, 79]);
const highs = series('B', [110, 109, 111]);
const signals = (x: SmcInput, y: SmcInput, o = options) =>
  smtDivergence(x, y, o).events.map(e => [e.direction, e.leader]);

test('прямая связь, смена лидера и равный low', () => {
  expect(signals(a, b)).toEqual([['bullish', 'a'], ['bullish', 'b']]);
  expect(signals(series('A', [120, 121, 120]), highs)).toEqual([['bearish', 'a'], ['bearish', 'b']]);
});

test('обратная связь, направление задано относительно A', () => {
  expect(signals(a, highs, inverse)).toEqual([['bullish', 'a'], ['bullish', 'b']]);
  expect(signals(highs, a, inverse)).toEqual([['bearish', 'b'], ['bearish', 'a']]);
  expect(signals(a, highs)).toEqual([]);
});

test('оба обновили, оба равны, плато и отсутствие прогрева', () => {
  expect(signals(a, { ...a, symbol: 'B' })).toEqual([]);
  const flat = series('A', [90, 90]);
  flat.bars[2].low = 90;
  expect(smtDivergence(flat, b, options).pairs).toEqual([]);
  expect(smtDivergence({ ...a, bars: [] }, b, options).pending).toBe(3);
});

test('собственные тики, граница с десятичной погрешностью и движение меньше тика', () => {
  const x = series('A', [90, 89.9], 0, .1), y = series('B', [80, 79.75], 0, .5);
  expect(signals(x, y)).toEqual([['bullish', 'a']]);
  expect(signals({ ...x, tickSize: .2 }, { ...y, tickSize: .25 })).toEqual([['bullish', 'b']]);
  expect(signals({ ...x, tickSize: .2 }, y)).toEqual([]);
});

test('смещение UTC на границе, время подтверждения и срок базы', () => {
  const y = series('B', [85, 85], 3);
  const o = { ...options, toleranceSeconds: 3, maxSpanSeconds: 20 };
  expect(smtDivergence(a, y, o).events[0].current).toMatchObject({ anchorTime: 33, confirmedAt: 53, availableAt: 53 });
  expect(smtDivergence(a, y, { ...o, toleranceSeconds: 2 }).pairs).toEqual([]);
  expect(smtDivergence(a, y, { ...o, maxSpanSeconds: 19 })).toMatchObject({ stale: 1, events: [] });
});

test('FIFO при равенстве и более близком позднем кандидате, без повторного использования', () => {
  for (const offset of [10, 13]) {
    const x = series('A', [90, 89], offset);
    const o = { ...options, toleranceSeconds: offset };
    const full = smtDivergence(x, b, o);
    expect(full.pairs.map(p => [p.a.time, p.b.time])).toEqual([[10 + offset, 10], [30 + offset, 30]]);
    expect(full.pending).toBe(1);
    expect(smtDivergence(x, { ...b, bars: b.bars.slice(0, 3) }, o).pairs).toEqual(full.pairs.slice(0, 1));
  }
});

test('разрыв ряда и пропуск встречного экстремума сбрасывают базу', () => {
  const broken = { ...b, bars: b.bars.filter((_, i) => i !== 2) };
  expect(smtDivergence(a, broken, options)).toMatchObject({ gaps: { b: 1 }, events: [] });
  const missing = series('B', [80, 100, 80]);
  expect(smtDivergence(a, missing, options)).toMatchObject({ unmatched: 1, events: [] });
  const gap = series('B', [80, 81, 79, 78]);
  const x = series('A', [90, 89, 89, 89]);
  expect(signals(x, { ...gap, bars: gap.bars.filter((_, i) => i !== 3) })).toEqual([['bullish', 'b']]);
});

test('открытая свеча останавливает префикс, задержка раннего бара переносит доступность', () => {
  const y = series('B', [80, 81, 79]);
  y.bars[4].closed = false;
  expect(smtDivergence(a, y, options)).toMatchObject({ closedBars: { b: 4 }, events: [] });
  y.bars[4].closed = true;
  y.bars[1].availableAt = 91;
  expect(signals({ ...a, asOf: 90 }, y)).toEqual([]);
  const result = smtDivergence(a, { ...y, asOf: 91 }, options);
  expect(result.events.map(e => [e.current.confirmedAt, e.availableAt])).toEqual([[50, 91], [70, 91]]);
});

test('все префиксы двух рядов и asOf, повтор, версия и ID', () => {
  const x = series('A', [90, 89, 89, 88]);
  const y = series('B', [80, 81, 79, 79], 2);
  x.bars[3].availableAt = 66;
  for (const input of [x, y]) for (const bar of input.bars) bar.high = 200 - bar.low;
  const o = { ...options, toleranceSeconds: 2 };
  const full = smtDivergence(x, y, o);
  expect(full.events.length).toBe(6);
  expect(new Set(full.events.map(e => e.id)).size).toBe(6);
  expect(smtDivergence(x, y, structuredClone(o))).toEqual(full);
  expect(smtDivergence(x, { ...y, version: 'v2' }, o).events[0].id).not.toBe(full.events[0].id);
  for (let i = 0; i <= x.bars.length; i++) for (let j = 0; j <= y.bars.length; j++) {
    const part = smtDivergence({ ...x, bars: x.bars.slice(0, i) }, { ...y, bars: y.bars.slice(0, j) }, o);
    expect(part.events).toEqual(full.events.filter(e => e.current.a.confirmedAt <= i * 10 && e.current.b.confirmedAt <= j * 10 + 2));
  }
  for (let asOf = 0; asOf <= 92; asOf++) {
    expect(smtDivergence(x, { ...y, asOf }, o).events).toEqual(full.events.filter(e => e.availableAt <= asOf));
  }
});

test('некорректные параметры и источники', () => {
  for (const patch of [{ toleranceSeconds: -1 }, { toleranceSeconds: NaN }, { maxSpanSeconds: 0 },
    { maxSpanSeconds: Infinity }, { correlation: 'auto' }, { pivot: { ...options.pivot, right: 0 } }]) {
    expect(() => smtDivergence(a, b, { ...options, ...patch } as SmtOptions)).toThrow(RangeError);
  }
  for (const patch of [{ symbol: 'A' }, { timeframe: '1m' }, { tickSize: 0 }, { bars: [...b.bars].reverse() }])
    expect(() => smtDivergence(a, { ...b, ...patch }, options)).toThrow(RangeError);
});

const wide = { ...options, toleranceSeconds: 200 };

test('большой допуск не соединяет разнесённые или только касающиеся истории', () => {
  const x = series('A', [90, 89]);
  for (const offset of [100, 50]) {
    const y = series('B', [80, 81], offset);
    for (const [first, second] of [[x, y], [y, x]]) {
      expect(smtDivergence(first, second, wide)).toMatchObject({ events: [], pairs: [], unmatched: 2 });
    }
  }
});

test('частичное покрытие: ранний pivot отброшен, встречный остаётся для FIFO', () => {
  const x = series('A', [92, 90, 89]);
  const y = series('B', [80, 81], 30);
  const result = smtDivergence(x, y, wide);
  // Первое подтверждение A в 30 совпадает с началом B. Следующие участки пересекаются.
  expect(result.unmatched).toBe(1);
  expect(result.pairs.map(p => [p.a.time, p.b.time])).toEqual([[30, 40], [50, 60]]);
  expect(result.events).toMatchObject([{ direction: 'bullish', leader: 'a', availableAt: 80 }]);
  expect(signals(y, x, wide)).toEqual([['bullish', 'b']]);
  expect(smtDivergence({ ...x, bars: x.bars.slice(0, 5) }, y, wide).events).toEqual([]);
});

test('разрыв разделяет сегменты даже при общей ранней истории и поздней доставке', () => {
  const x = series('A', [90, 89]);
  x.bars[1].availableAt = 180;
  const y = series('B', [80, 81], 100);
  const withGap = { ...y, bars: [...series('B', [100]).bars, ...y.bars] };
  expect(smtDivergence(x, withGap, wide)).toMatchObject({ gaps: { b: 1 }, pairs: [], events: [] });
  const resumed = { ...x, bars: [...x.bars, ...series('A', [91, 90], 103).bars] };
  const result = smtDivergence(resumed, withGap, wide);
  expect(result.pairs.map(p => p.a.time)).toEqual([113, 133]);
  expect(result.events.map(e => e.availableAt)).toEqual([180]);
});

test('асинхронное частичное покрытие: все префиксы, задержка и неизменность событий', () => {
  const x = series('A', [92, 90, 89, 89, 88]);
  const y = series('B', [80, 81, 79, 79], 33);
  y.bars[2].availableAt = 105;
  const full = smtDivergence(x, y, wide);
  expect(full.events.map(e => e.availableAt)).toEqual([105, 105, 123]);
  for (let i = 0; i <= x.bars.length; i++) for (let j = 0; j <= y.bars.length; j++) {
    const part = smtDivergence({ ...x, bars: x.bars.slice(0, i) }, { ...y, bars: y.bars.slice(0, j) }, wide);
    const expected = full.pairs.filter(p => p.a.confirmedAt <= 10 * i && p.b.confirmedAt <= 33 + 10 * j);
    expect(part.pairs).toEqual(expected);
    expect(part.events).toEqual(full.events.filter(e => expected.includes(e.current)));
  }
  for (let asOf = 0; asOf <= 123; asOf++) {
    const part = smtDivergence({ ...x, asOf }, y, wide);
    expect(part.pairs).toEqual(full.pairs.filter(p => p.availableAt <= asOf));
    expect(part.events).toEqual(full.events.filter(e => e.availableAt <= asOf));
  }
});
