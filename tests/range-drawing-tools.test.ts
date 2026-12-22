import { expect, test } from 'bun:test';
import { createDrawing } from '../src/drawings/model';
import { validAnchors } from '../src/drawings/placement';
import { projectShape } from '../src/drawings/shapes';
import type { Transform } from '../src/drawings/shapes';

const a = { time: 1000, price: 100 }, b = { time: 4660, price: 80 };
const transform = {
  point: (p: typeof a) => ({ x: (p.time - 1000) / 20 + 20, y: 220 - p.price }),
  size: { width: 390, height: 500 },
  formatPriceLabel: (value: number) => String(value),
  candleSpan: () => ({ count: 61, estimated: true }),
} as unknown as Transform;

test('range tools project distinct measurements without finance links', () => {
  const price = projectShape(createDrawing('price-range', [a,b]), transform)!;
  const date = projectShape(createDrawing('date-range', [a,b]), transform)!;
  const both = projectShape(createDrawing('date-price-range', [a,b]), transform)!;
  expect(price.overlay!.labels[0].text).toContain('-20');
  expect(price.overlay!.labels[0].text).not.toContain('Свечей');
  expect(date.overlay!.labels[0].text).toContain('≈61');
  expect(date.overlay!.labels[0].text).toContain('1ч 1м');
  expect(date.overlay!.labels[0].text).not.toContain('Δ');
  expect(both.overlay!.fills).toHaveLength(1);
  expect(both.overlay!.labels[0].text).toContain('Δ -20');
  expect(both.overlay!.labels[0].text).toContain('Свечей');
  expect('positionLink' in both.drawing).toBe(false);
});
test('range validity depends on measured dimension', () => {
  const sameTime = { ...b, time: a.time }, samePrice = { ...b, price: a.price };
  expect(validAnchors('price-range', [a, sameTime])).toBe(true);
  expect(validAnchors('price-range', [a, samePrice])).toBe(false);
  expect(validAnchors('date-range', [a, sameTime])).toBe(false);
  expect(validAnchors('date-range', [a, samePrice])).toBe(true);
  expect(validAnchors('date-price-range', [a, sameTime])).toBe(false);
  expect(validAnchors('date-price-range', [a, samePrice])).toBe(false);
});
test('reverse direction preserves signed price and absolute elapsed time', () => {
  const shape = projectShape(createDrawing('date-price-range', [b,a]), transform)!;
  expect(shape.overlay!.labels[0].text).toContain('25');
  expect(shape.overlay!.labels[0].text).toContain('1ч 1м');
});
