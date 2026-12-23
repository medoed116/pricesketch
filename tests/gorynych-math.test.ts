import { describe, expect, test } from 'bun:test';
import { priceAt, indexAt, curvedBand, rectangularZone, validateABC, curveFactors, PRICE_FACTORS } from '../src/gorynych/math';
const bear = { a: { index: 0, price: 273.94 }, b: { index: 100, price: 234.57 }, c: { index: 150, price: 261.30 }, direction: 'bearish' as const };
const bull = { a: { index: 0, price: -273.94 }, b: { index: 100, price: -234.57 }, c: { index: 150, price: -261.30 }, direction: 'bullish' as const };
describe('Змей Горыныч: независимая математика', () => {
  test('Сбербанк: четыре контрольные цены', () => {
    [236.97, 230.36, 221.93, 206.89].forEach((p, i) => expect(priceAt(bear, PRICE_FACTORS[i])).toBeCloseTo(p, 2));
  });
  test('ВТБ: четыре контрольные цены (округление 54.42526 до 54.43)', () => {
    const m = { ...bear, a: { index: 0, price: 94.60 }, b: { index: 100, price: 74.53 }, c: { index: 150, price: 82.16 } };
    [69.76, 66.38, 62.09, 54.43].forEach((p, i) => expect(priceAt(m, PRICE_FACTORS[i])).toBeCloseTo(p, 2));
  });
  test('Время по торговым индексам, включая дробные значения', () => {
    [188.2, 211.8, 250, 311.8].forEach((p, i) => expect(indexAt(bear, [0.382, 0.618, 1, 1.618][i])).toBeCloseTo(p, 8));
  });
  test('Зеркальное построение и границы', () => {
    for (const k of PRICE_FACTORS) expect(priceAt(bull, k)).toBeCloseTo(-priceAt(bear, k), 9);
    const a = curvedBand(bear, 1), b = curvedBand(bull, 1);
    expect(a.lower).toBeLessThan(a.upper);
    expect(b.lower).toBeCloseTo(-a.upper, 9);
    expect(b.upper).toBeCloseTo(-a.lower, 9);
  });
  test('Общие края зон принадлежат только следующей зоне', () => {
    expect(rectangularZone(bear, 0.618)?.zone).toBe(2);
    expect(rectangularZone(bear, 1)?.zone).toBe(3);
    expect(rectangularZone(bear, 1.618)?.zone).toBe(3);
    expect(rectangularZone(bear, 1.619)).toBeNull();
  });
  test('Кривые ограничены областью реконструкции', () => {
    expect(curveFactors(1).green).toBeCloseTo(0.786, 9);
    expect(() => curveFactors(1.619)).toThrow();
    expect(() => curveFactors(Number.NaN)).toThrow();
  });
  test('Некорректные вершины отклоняются', () => {
    expect(() => validateABC({ ...bear, c: { ...bear.c, index: 100 } })).toThrow();
    expect(() => validateABC({ ...bear, c: { ...bear.c, price: Number.NaN } })).toThrow();
    expect(() => validateABC({ ...bear, c: { ...bear.c, price: 300 } })).toThrow();
    expect(() => priceAt(bear, Infinity)).toThrow();
  });
});
