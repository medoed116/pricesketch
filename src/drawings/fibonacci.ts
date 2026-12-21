import type { Drawing } from './model';
import type { Pixel } from './geometry';

const correction = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.272, 1.618, 2, 2.618, 3.618, 4.236, 4.618, 5, 5.618];
const extension = [0, 0.618, 1, 1.272, 1.618, 2, 2.618, 3.618, 4.236, 4.618, 5, 5.618];

export function isFibonacciType(type: unknown): boolean {
  return type === 'fib-retracement' || type === 'fib-extension' || type === 'fib-time-zones' || type === 'fib-fan' || type === 'fib-channel' || type === 'fib-trend-time' || type === 'fib-circles' || type === 'fib-arcs';
}
export function isFibonacci(drawing: Drawing): boolean { return isFibonacciType(drawing.type); }

export function fibonacciLevels(drawing: Drawing): readonly number[] {
  if (drawing.levels) return drawing.levels;
  if (drawing.type === 'fib-time-zones') return [0,1,2,3,5,8,13,21,34,55,89];
  if (drawing.type === 'fib-trend-time') return [0,0.382,0.618,1,1.272,1.618,2,2.618,4.236];
  if (drawing.type === 'fib-circles' || drawing.type === 'fib-arcs') return [0.236,0.382,0.5,0.618,0.786,1,1.618,2.618];
  if (drawing.type === 'fib-fan') return [0.236,0.382,0.5,0.618,0.786,1];
  if (drawing.type === 'fib-channel') return [0,0.236,0.382,0.5,0.618,0.786,1,1.618,2.618];
  return drawing.type === 'fib-extension' ? extension : correction;
}

/** Validate at action and backup boundaries, independent of the text editor. */
export function normaliseFibonacciLevels(value: unknown): number[] | undefined {
  if (!Array.isArray(value)||!value.length||value.length>100) return;
  if (!value.every(n=>typeof n==='number'&&Number.isFinite(n)&&Math.abs(n)<=1000)) return;
  return [...new Set<number>(value)].sort((a,b)=>a-b);
}

export function parseLevels(text: string): number[] | undefined {
  const entries = text.split(/[;\n]+/).map(value => value.trim()).filter(Boolean);
  if (!entries.length || entries.length > 100) return;
  const numbers = entries.map(value => {
    const normalized = value.replace(',', '.');
    return /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized) ? Number(normalized) : NaN;
  });
  return normaliseFibonacciLevels(numbers);
}

export interface FibonacciLevelStyle {
  ratio: number;
  visible: boolean;
  color?: string;
  opacity: number;
}
export interface FibonacciOptions {
  reverse: boolean;
  extendLeft: boolean;
  extendRight: boolean;
  showTrend: boolean;
  showPrices: boolean;
  showRatios: boolean;
  percent: boolean;
  fillOpacity: number;
  styles: readonly FibonacciLevelStyle[];
}
export const defaultFibonacciOptions: FibonacciOptions = {
  reverse: false, extendLeft: false, extendRight: false, showTrend: true,
  showPrices: true, showRatios: true, percent: false, fillOpacity: 0, styles: [],
};

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const alpha = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;
export function validFibonacciOptions(value: unknown): value is FibonacciOptions {
  if (!record(value) || !['reverse','extendLeft','extendRight','showTrend','showPrices','showRatios','percent'].every(k => typeof value[k] === 'boolean')
    || !alpha(value.fillOpacity) || !Array.isArray(value.styles) || value.styles.length > 100) return false;
  const seen = new Set<number>();
  return value.styles.every(s => {
    if (!record(s) || typeof s.ratio !== 'number' || !Number.isFinite(s.ratio) || Math.abs(s.ratio) > 1000 || seen.has(s.ratio)
      || typeof s.visible !== 'boolean' || !alpha(s.opacity) || (s.color !== undefined && (typeof s.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(s.color)))) return false;
    seen.add(s.ratio);
    return true;
  });
}
export function fibonacciOptions(drawing: Drawing): FibonacciOptions {
  return validFibonacciOptions(drawing.fibonacci) ? drawing.fibonacci : defaultFibonacciOptions;
}
/** Native linear-price interpolation. Ratio zero stays at the projection origin for extensions. */
export function fibonacciPrice(drawing: Drawing, ratio: number): number {
  const [a,b,c] = drawing.points;
  const reverse = fibonacciOptions(drawing).reverse;
  if (drawing.type === 'fib-extension') return c.price + (reverse ? -1 : 1) * ratio * (b.price - a.price);
  return reverse ? a.price + ratio * (b.price - a.price) : b.price + ratio * (a.price - b.price);
}

/** Signed offset from the baseline in projected bar/price axes.
 * Relative tolerance rejects numerical collinearity, not small on-screen size.
 * Both construction and validation use this same predicate.
 */
export function fibonacciChannelOffset(a:Pixel,b:Pixel,c:Pixel):number|undefined {
  const dx=b.x-a.x;
  if (!dx||![a,b,c].every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y))) return;
  const actual=c.y-a.y, expected=(b.y-a.y)*(c.x-a.x)/dx;
  const offset=actual-expected;
  if (!Number.isFinite(offset)||Math.abs(offset)<=Number.EPSILON*32*Math.max(Math.abs(actual),Math.abs(expected))) return;
  return offset;
}
