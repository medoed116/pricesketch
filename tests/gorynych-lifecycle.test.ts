import { describe, expect, test } from 'bun:test';
import { confirmedABC } from '../src/gorynych/abc';
import { zoneSnapshot } from '../src/gorynych/lifecycle';
const pivots = [
  { id: 'A', kind: 'high' as const, index: 0, price: 120, confirmationIndex: 3, availableAt: 180, status: 'confirmed' as const },
  { id: 'B', kind: 'low' as const, index: 10, price: 80, confirmationIndex: 13, availableAt: 780, status: 'confirmed' as const },
  { id: 'C', kind: 'high' as const, index: 20, price: 110, confirmationIndex: 23, availableAt: 1380, status: 'confirmed' as const },
];
const abc = confirmedABC(pivots)[0];
const bar = (index: number, low: number, high: number, availableAt = index * 60) =>
  ({ index, low, high, availableAt, closed: true as const });
describe('Змей Горыныч: касания закрытых свечей', () => {
  test('Касание до подтверждения C не становится историческим сигналом', () => {
    expect(zoneSnapshot(abc, [bar(24, 60, 110)], 23, 10000).state).toBe('waiting');
  });
  test('Первое подтверждённое касание фиксируется только после доступности бара', () => {
    const bars = [bar(24, 60, 110)];
    expect(zoneSnapshot(abc, bars, 24, 1400).firstTouch).toBeNull();
    const snap = zoneSnapshot(abc, bars, 24, 1440);
    expect(snap.state).toBe('in-zone');
    expect(snap.firstTouch?.barIndex).toBe(24);
    expect(snap.firstTouch?.zone).toBe(1);
  });
  test('Повторное касание не заменяет первое', () => {
    const snap = zoneSnapshot(abc, [bar(24, 60, 110), bar(25, 60, 110)], 25, 2000);
    expect(snap.firstTouch?.barIndex).toBe(24);
  });
  test('Нет касания при непересечении диапазонов', () => {
    expect(zoneSnapshot(abc, [bar(24, 200, 220)], 24, 2000).state).toBe('waiting');
  });
  test('Истечение без касания и без выдуманных баров', () => {
    expect(zoneSnapshot(abc, [], 37, 3000).state).toBe('expired');
  });
  test('Будущая свеча не раскрывается историческому префиксу', () => {
    expect(zoneSnapshot(abc, [bar(24, 200, 220), bar(25, 60, 110)], 24, 3000).firstTouch).toBeNull();
  });
  test('После выхода цены из зоны сохраняется первое касание', () => {
    const snap = zoneSnapshot(abc, [bar(24, 60, 110), bar(25, 200, 220)], 25, 3000);
    expect(snap.state).toBe('touched');
    expect(snap.firstTouch?.barIndex).toBe(24);
  });
  test('Временная граница и ценовое пересечение необходимы одновременно', () => {
    const snap = zoneSnapshot(abc, [bar(23, 60, 110), bar(24, 200, 220)], 24, 3000);
    expect(snap.state).toBe('waiting');
    expect(snap.firstTouch).toBeNull();
  });
  test('Неверный OHLC и порядок отвергаются', () => {
    expect(() => zoneSnapshot(abc, [bar(25, 90, 80)], 25, 3000)).toThrow();
    expect(() => zoneSnapshot(abc, [bar(25, 60, 110), bar(24, 60, 110)], 25, 3000)).toThrow();
  });
});
