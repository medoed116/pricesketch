import { describe, expect, test } from 'bun:test';
import { evaluateExitBar, firstExit } from '../src/gorynych/execution';
const x = { side: 'long' as const, entry: 100, stop: 95, target: 110, tickSize: 0.5 };
const bar = (index: number, open: number, high: number, low: number, close = open) =>
  ({ index, open, high, low, close, closed: true as const });
describe('Горыныч: консервативное исполнение без вымышленных входов', () => {
  test('Одновременный стоп и цель — стоп первым, событие неоднозначно', () => {
    expect(evaluateExitBar(x, bar(2, 100, 112, 94))).toMatchObject({ reason: 'stop', price: 95, ambiguous: true });
  });
  test('Проверенный младший интервал может определить порядок', () => {
    const e = evaluateExitBar(x, bar(2, 100, 112, 94), [
      bar(20, 100, 111, 99), bar(21, 109, 110, 94, 100),
    ]);
    expect(e).toMatchObject({ reason: 'target', ambiguous: false, resolvedByLowerTimeframe: true });
  });
  test('Недостаточное покрытие младших свечей не доказывает последовательность', () => {
    const e = evaluateExitBar(x, bar(2, 100, 112, 94), [bar(20, 100, 104, 99)]);
    expect(e).toMatchObject({ reason: 'stop', ambiguous: true });
  });
  test('Гэп исполняется по открытию, не по недоступному стопу', () => {
    expect(evaluateExitBar(x, bar(3, 90, 96, 89))).toMatchObject({ reason: 'stop', price: 90, gap: true });
  });
  test('Не использует свечу входа и не читает будущую цену', () => {
    const e = firstExit(x, [bar(2, 100, 120, 90), bar(3, 100, 104, 96), bar(4, 100, 111, 99)], 2);
    expect(e).toMatchObject({ reason: 'target', barIndex: 4 });
  });
  test('Проверяет направление и минимальный шаг цены', () => {
    expect(() => evaluateExitBar({ ...x, stop: 101 }, bar(2, 100, 110, 95))).toThrow();
    expect(() => evaluateExitBar({ ...x, target: 110.1 }, bar(2, 100, 110, 95))).toThrow();
  });
  test('Короткая позиция симметрична', () => {
    const s = { side: 'short' as const, entry: 100, stop: 105, target: 90, tickSize: 1 };
    expect(evaluateExitBar(s, bar(2, 100, 106, 89))).toMatchObject({ reason: 'stop', ambiguous: true });
  });
});
