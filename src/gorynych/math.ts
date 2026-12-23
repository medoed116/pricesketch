/** Исследовательская геометрия «Змея Горыныча». Без торговых сигналов. */
export type Direction = 'bearish' | 'bullish';
export interface Anchor { readonly index: number; readonly price: number }
export interface ABC { readonly a: Anchor; readonly b: Anchor; readonly c: Anchor; readonly direction: Direction }
export const PRICE_FACTORS = [0.618, 0.786, 1, 1.382] as const;
export const TIME_FACTORS = [0.382, 0.618, 1, 1.618] as const;
export const ZONES = [
  { from: 0.382, to: 0.618, lowK: 1, highK: 1.382 },
  { from: 0.618, to: 1, lowK: 0.786, highK: 1 },
  { from: 1, to: 1.618, lowK: 0.618, highK: 0.786 },
] as const;
export function validateABC(m: ABC): void {
  const { a, b, c, direction } = m;
  if (![a.index, b.index, c.index, a.price, b.price, c.price].every(Number.isFinite)) throw new RangeError('Неконечные координаты ABC');
  if (![a.index, b.index, c.index].every(Number.isSafeInteger) || !(a.index < b.index && b.index < c.index)) throw new RangeError('Неверный порядок свечей ABC');
  if (direction === 'bearish' ? !(a.price > c.price && c.price > b.price) : direction === 'bullish' ? !(a.price < c.price && c.price < b.price) : true) throw new RangeError('Неверная геометрия ABC');
}
export function priceAt(m: ABC, k: number): number {
  validateABC(m);
  if (!Number.isFinite(k)) throw new RangeError('Неконечный коэффициент цены');
  const value = m.c.price + k * (m.b.price - m.a.price);
  if (!Number.isFinite(value)) throw new RangeError('Переполнение цены');
  return value;
}
export function indexAt(m: ABC, q: number): number {
  validateABC(m);
  if (!Number.isFinite(q)) throw new RangeError('Неконечный коэффициент времени');
  const value = m.c.index + q * (m.b.index - m.a.index);
  if (!Number.isFinite(value)) throw new RangeError('Переполнение времени');
  return value;
}
export function curveFactors(q: number): { green: number; red: number } {
  if (!Number.isFinite(q) || q < 0.382 || q > 1.618) throw new RangeError('Время вне области кривых');
  const u = (q - 1) / 0.618;
  return { green: 0.786 - 0.191 * u + 0.023 * u * u, red: 1 - 0.298 * u + 0.084 * u * u };
}
export function curvedBand(m: ABC, q: number) {
  const k = curveFactors(q), green = priceAt(m, k.green), red = priceAt(m, k.red);
  return { green, red, lower: Math.min(green, red), upper: Math.max(green, red), index: indexAt(m, q) };
}
export function rectangularZone(m: ABC, q: number) {
  if (!Number.isFinite(q)) throw new RangeError('Неконечное время');
  const zone = ZONES.find((z, i) => q >= z.from && (i === ZONES.length - 1 ? q <= z.to : q < z.to));
  if (!zone) return null;
  const p1 = priceAt(m, zone.lowK), p2 = priceAt(m, zone.highK);
  return { lower: Math.min(p1, p2), upper: Math.max(p1, p2), fromIndex: indexAt(m, zone.from), toIndex: indexAt(m, zone.to), zone: ZONES.indexOf(zone) + 1 };
}
