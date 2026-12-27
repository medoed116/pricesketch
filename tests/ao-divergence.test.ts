import { test, expect } from 'bun:test';
import { findDivergences } from '../src/chart/ao-divergence';

const candles = (values: number[], side: 'low' | 'high') => values.map((value, i) => ({
  time: i * 60, open: value, high: side === 'high' ? value : value + 1,
  low: side === 'low' ? value : value - 1, close: value, volume: 1,
}));
const ao = (values: number[]) => values.map((value, i) => ({ time: i * 60, value }));

test('AO: бычья и медвежья дивергенции', () => {
  const bull = findDivergences(candles([5, 2, 5, 1, 5], 'low'), ao([5, -3, 5, -2, 5]), 1);
  expect(bull).toEqual([{ kind: 'bullish', price: [{ time: 60, value: 2 }, { time: 180, value: 1 }],
    ao: [{ time: 60, value: -3 }, { time: 180, value: -2 }], confirmedAt: 240 }]);
  const bear = findDivergences(candles([1, 5, 1, 6, 1], 'high'), ao([0, 3, 0, 2, 0]), 1);
  expect(bear).toEqual([{ kind: 'bearish', price: [{ time: 60, value: 5 }, { time: 180, value: 6 }],
    ao: [{ time: 60, value: 3 }, { time: 180, value: 2 }], confirmedAt: 240 }]);
});

test('Дивергенция RSI: находит бычье расхождение цены и RSI', () => {
  const result = findDivergences(candles([5, 2, 5, 1, 5], 'low'), ao([50, 28, 50, 36, 50]), 1);
  expect(result).toEqual([{ kind: 'bullish', price: [{ time: 60, value: 2 }, { time: 180, value: 1 }],
    ao: [{ time: 60, value: 28 }, { time: 180, value: 36 }], confirmedAt: 240 }]);
});

test('Пропускает промежуточный ценовой пивот без подходящего расхождения', () => {
  const data = candles([9, 5, 9, 6, 9, 3, 9], 'low');
  const values = ao([9, 1, 8, 4, 8, 3, 9]);
  const signals = findDivergences(data, values, 1);
  expect(signals).toContainEqual({
    kind: 'bullish', price: [{ time: 60, value: 5 }, { time: 300, value: 3 }],
    ao: [{ time: 60, value: 1 }, { time: 300, value: 3 }], confirmedAt: 360,
  });
});

test('Бычья и медвежья линии не пересекают промежуточный осциллятор', () => {
  const prices = [9, 5, 9, 7, 9, 3, 9];
  const osc = [9, 2, 9, 0, 9, 4, 9];
  expect(findDivergences(candles(prices, 'low'), ao(osc), 1)
    .some(d => d.kind === 'bullish' && d.ao[0].time === 60 && d.ao[1].time === 300)).toBe(false);
  expect(findDivergences(candles(prices.map(v => 20-v), 'high'), ao(osc.map(v => 20-v)), 1)
    .some(d => d.kind === 'bearish' && d.ao[0].time === 60 && d.ao[1].time === 300)).toBe(false);
});

test('Ожидает подтверждения ближайшего пивота справа и сохраняет пару после подтверждения', () => {
  const data = candles([9, 5, 9, 9, 3, 9, 9, 9], 'low');
  const values = ao([9, 1, 9, 9, 8, 3, 9, 9]);
  expect(findDivergences(data.slice(0, 6), values.slice(0, 6), 1)).toEqual([]);
  const result = findDivergences(data.slice(0, 7), values.slice(0, 7), 1);
  expect(result).toContainEqual({
    kind: 'bullish', price: [{ time: 60, value: 5 }, { time: 240, value: 3 }],
    ao: [{ time: 60, value: 1 }, { time: 300, value: 3 }], confirmedAt: 360,
  });
  expect(findDivergences(data, values, 1)).toEqual(result);
});

test('Отсутствующие значения осциллятора внутри отрезка запрещают сигнал', () => {
  const data = candles([9, 5, 9, 8, 9, 3, 9], 'low');
  const values = ao([9, 1, 9, 8, 9, 3, 9]).filter(x => x.time !== 180);
  expect(findDivergences(data, values, 1).some(d => d.kind === 'bullish')).toBe(false);
});

// Срезы из опубликованной сборки PriceSketch 27.12.2026, run 52132470695.
// Только минимумы, максимумы и рассчитанные AO/RSI; последняя свеча исключена.
import history from './fixtures/divergence-2026-12-27.json';
type Contract = keyof typeof history;
function replay(contract: Contract, kind: 'AO' | 'RSI') {
  const rows = history[contract];
  const data = rows.map(([time, low, high]) => ({ time, low, high, open: low, close: low, volume: 0 }));
  const values = rows.map(([time, , , aoValue, rsiValue]) => ({ time, value: kind === 'AO' ? aoValue : rsiValue }));
  return { data, values };
}
const stamp = (s: string) => Date.parse(s+'Z') / 1000;
test('USDRUB.P 1h: обе пропущенные дивергенции на минимуме 81,77', () => {
  for (const kind of ['AO', 'RSI'] as const) {
    const { data, values } = replay('USDRUB.P/1h', kind);
    const found = findDivergences(data, values).find(d => d.kind === 'bullish' && d.price[1].time === stamp('2026-12-25T10:00:00'));
    expect(found?.price[1].value).toBe(81.77);
    expect(found?.price[0].value).toBe(kind === 'AO' ? 82.2 : 82.29);
  }
});
test('USDRUB.P 34m и IRUS 5m: пересекающие RSI линии отфильтрованы', () => {
  for (const [contract, time] of [['USDRUB.P/34m', '2026-12-27T08:50:00'], ['IRUS/5m', '2026-12-27T13:25:00']] as const) {
    const { data, values } = replay(contract, 'RSI');
    expect(findDivergences(data, values).some(d => d.kind === 'bullish' && d.price[1].time === stamp(time))).toBe(false);
  }
});
test('Архив: подтверждённые пары при последовательной загрузке не заменяются, отрезки чистые', () => {
  for (const contract of Object.keys(history) as Contract[]) for (const kind of ['AO', 'RSI'] as const) {
    const { data, values } = replay(contract, kind);
    const seen = new Map<string, string>();
    for (let n = 1; n <= data.length; n++) {
      const signals = findDivergences(data.slice(0, n), values.slice(0, n));
      const ids = new Set<string>();
      for (const d of signals) {
        const key = d.kind + ':' + d.price[1].time, id = d.kind + ':' + d.ao.map(p => p.time).join(':');
        expect(ids.has(id)).toBe(false); ids.add(id);
        expect(seen.get(key) ?? JSON.stringify(d)).toBe(JSON.stringify(d));
        seen.set(key, JSON.stringify(d));
        expect(d.confirmedAt).toBeLessThanOrEqual(data[n-1].time);
        const a = data.findIndex(c => c.time === d.ao[0].time), b = data.findIndex(c => c.time === d.ao[1].time);
        for (let i = a+1; i < b; i++) {
          const line = values[a].value + (values[b].value-values[a].value)*(i-a)/(b-a);
          const distance = (values[i].value-line)*(d.kind === 'bullish' ? 1 : -1);
          expect(distance).toBeGreaterThanOrEqual(-1e-10);
        }
      }
    }
  }
});

test('При разрыве торговых сессий линия проверяется по индексам свечей', () => {
  const data = candles([9, 5, 7, 8, 9, 3, 9], 'low').map((c, i) => ({ ...c, time: i < 3 ? c.time : c.time + 86400 }));
  const osc = [9, 1, 9, 4, 9, 5, 9].map((value, i) => ({ time: data[i].time, value }));
  expect(findDivergences(data, osc, 1).some(d => d.kind === 'bullish'
    && d.price[0].time === data[1].time && d.price[1].time === data[5].time)).toBe(true);
});

test('Сдвиг окна: сигнал не появляется задним числом и не меняет точки', () => {
  let seed = 73;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  for (let run = 0; run < 100; run++) {
    const data = candles(Array.from({ length: 220 }, () => random() * 15), 'low');
    const values = ao(data.map(() => random() * 20));
    const seen = new Map<string, string>();
    for (let end = 1; end <= data.length; end++) {
      for (const d of findDivergences(data.slice(0, end), values.slice(0, end), 3, 40)) {
        const key = d.kind + ':' + d.price[1].time, snapshot = JSON.stringify(d);
        if (seen.has(key)) expect(snapshot).toBe(seen.get(key));
        else expect(d.confirmedAt).toBe(data[end - 1].time);
        seen.set(key, snapshot);
      }
    }
  }
});
