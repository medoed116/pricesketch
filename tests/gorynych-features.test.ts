import { describe, expect, test } from 'bun:test';
import { extractABCFeatures } from '../src/gorynych/features';
import type { ConfirmedABC } from '../src/gorynych/abc';
const p: ConfirmedABC = { id:'abc', anchors:{ direction:'bearish',
  a:{index:2,price:120}, b:{index:12,price:100}, c:{index:17,price:112} },
  confirmedIndex:19, firstDecisionIndex:20, availableAt:1000 };
describe('Горыныч: признаки ABC без самовольных фильтров', () => {
  test('Три формулы исходного промпта', () => {
    const x=extractABCFeatures(p,5);
    expect(x.retracement).toBeCloseTo(0.6);
    expect(x.timeRatio).toBeCloseTo(0.5);
    expect(x.impulseStrength).toBeCloseTo(4);
    expect(x.durationAB).toBe(10);
    expect(x.durationBC).toBe(5);
  });
  test('Без ATR сила импульса неизвестна, не подменяется нулём', () => {
    expect(extractABCFeatures(p).impulseStrength).toBeNull();
  });
  test('Сдвиг цены и времени не меняет относительные показатели', () => {
    const shifted={...p,anchors:{...p.anchors,
      a:{index:102,price:220},b:{index:112,price:200},c:{index:117,price:212}},
      confirmedIndex:119,firstDecisionIndex:120};
    const a=extractABCFeatures(p,5), b=extractABCFeatures(shifted,5);
    expect([a.retracement,a.timeRatio,a.impulseStrength]).toEqual([b.retracement,b.timeRatio,b.impulseStrength]);
  });
  test('Отклоняет нулевой ATR и нарушенное время подтверждения', () => {
    expect(()=>extractABCFeatures(p,0)).toThrow();
    expect(()=>extractABCFeatures({...p,firstDecisionIndex:19})).toThrow();
  });
});
