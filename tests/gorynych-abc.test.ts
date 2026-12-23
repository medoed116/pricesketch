import { describe, expect, test } from 'bun:test';
import { confirmedABC, availableABC } from '../src/gorynych/abc';
import type { ConfirmedExtremum } from '../src/gorynych/abc';
const p = (id: string, kind: 'high' | 'low', index: number, price: number, confirmationIndex = index + 3): ConfirmedExtremum =>
  ({ id, kind, index, price, confirmationIndex, availableAt: confirmationIndex * 60, status: 'confirmed' });
describe('Змей Горыныч: причинный поиск ABC', () => {
  test('Медвежья модель становится доступной только после подтверждения C', () => {
    const abc = confirmedABC([p('A', 'high', 10, 120), p('B', 'low', 20, 80), p('C', 'high', 30, 110)]);
    expect(abc).toHaveLength(1);
    expect(abc[0].confirmedIndex).toBe(33);
    expect(abc[0].firstDecisionIndex).toBe(34);
    expect(availableABC(abc, 33, 5000)).toHaveLength(0);
    expect(availableABC(abc, 34, 1979)).toHaveLength(0);
    expect(availableABC(abc, 34, 1980)).toHaveLength(1);
  });
  test('Бычья модель зеркальна', () => {
    const abc = confirmedABC([p('A', 'low', 1, 80), p('B', 'high', 2, 120), p('C', 'low', 3, 90)]);
    expect(abc[0].anchors.direction).toBe('bullish');
  });
  test('Не допускает одинаковые индексы, нарушенную геометрию и одинаковые типы', () => {
    expect(confirmedABC([p('A', 'high', 1, 120), p('B', 'low', 2, 80), p('C', 'high', 2, 110)])).toHaveLength(0);
    expect(confirmedABC([p('A', 'high', 1, 120), p('B', 'low', 2, 80), p('C', 'high', 3, 130)])).toHaveLength(0);
    expect(confirmedABC([p('A', 'high', 1, 120), p('B', 'high', 2, 130), p('C', 'high', 3, 110)])).toHaveLength(0);
  });
  test('Префиксный replay не раскрывает будущую C', () => {
    const all = [p('A', 'high', 10, 120), p('B', 'low', 20, 80), p('C', 'high', 30, 110)];
    for (let i = 0; i < 3; i++) expect(confirmedABC(all.slice(0, i))).toHaveLength(0);
    expect(confirmedABC(all)).toHaveLength(1);
  });
  test('Перестановка входа не меняет идентификатор и результат', () => {
    const all = [p('A', 'high', 10, 120), p('B', 'low', 20, 80), p('C', 'high', 30, 110)];
    expect(confirmedABC(all.slice().reverse())).toEqual(confirmedABC(all));
  });
  test('Позднее подтверждение B отодвигает первое решение', () => {
    const abc = confirmedABC([p('A', 'high', 10, 120), p('B', 'low', 20, 80, 40), p('C', 'high', 30, 110)]);
    expect(abc[0].firstDecisionIndex).toBe(41);
  });
  test('Входные экстремумы остаются неизменными', () => {
    const all = Object.freeze([p('A', 'high', 10, 120), p('B', 'low', 20, 80), p('C', 'high', 30, 110)]);
    confirmedABC(all);
    expect(all.map(x => x.id)).toEqual(['A', 'B', 'C']);
  });
});
