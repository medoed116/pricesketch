import type { MoexCandle } from '../data/moex';
import type { Timeframe } from '../data/instruments';
import { timeToLogical } from './timeline';
import type { Transform } from './shapes';
import { displayDateTimeLocal, displayTimezoneTag } from '../chart/display-time';

export const captureTools = {
  'capture-three': 'Захват 3 свечей',
  'capture-range': 'OHLC-прямоугольник',
} as const;
export type CaptureTool = keyof typeof captureTools;
export const isCaptureTool = (value: string): value is CaptureTool => Object.prototype.hasOwnProperty.call(captureTools, value);

export interface CapturedBar {
  time: number; open: number; high: number; low: number; close: number;
  provisional: boolean;
}
export interface CandleCapture {
  ticker: string; frame: Timeframe; bars: readonly CapturedBar[];
}
export const captureLimit = 20;

/** Индекс ближайшего центра существующей свечи. Не притягиваем пустую область к краю истории. */
export function captureIndex(bars: readonly MoexCandle[], frame: Timeframe, time: number): number | undefined {
  if (!bars.length || !Number.isFinite(time)) return;
  const index = Math.round(timeToLogical(bars, frame, time));
  return index >= 0 && index < bars.length ? index : undefined;
}

/** Снимок копирует только OHLC и время из уже загруженного графика. Последний бар
 * консервативно считаем неподтверждённым; это не проверка биржевой финальности. */
export function captureCandles(bars: readonly MoexCandle[], ticker: string, frame: Timeframe, first: number, last: number): CandleCapture | undefined {
  const from = Math.min(first, last), to = Math.max(first, last);
  if (!ticker || !Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to >= bars.length || to - from + 1 > captureLimit) return;
  const selected: CapturedBar[] = [];
  for (let i = from; i <= to; i++) {
    const { time, open, high, low, close } = bars[i];
    if (!Number.isSafeInteger(time) || ![open, high, low, close].every(Number.isFinite)
      || high < Math.max(open, close) || low > Math.min(open, close) || (i > from && time <= bars[i - 1].time)) return;
    selected.push({ time, open, high, low, close, provisional: i === bars.length - 1 });
  }
  return { ticker, frame, bars: selected };
}
export function captureThree(bars: readonly MoexCandle[], ticker: string, frame: Timeframe, middle: number): CandleCapture | undefined {
  return captureCandles(bars, ticker, frame, middle - 1, middle + 1);
}
export function captureStamp(time: number): string {
  const local = displayDateTimeLocal(time, true);
  const offset = Math.round((Date.parse(local + 'Z') / 1000 - time) / 60);
  const abs = Math.abs(offset);
  const suffix = (offset < 0 ? '−' : '+') + String(Math.floor(abs / 60)).padStart(2, '0') + ':' + String(abs % 60).padStart(2, '0');
  return local.replace('T', ' ') + ' ' + suffix;
}

/** При обновлении рынка сверяем исходные метки и OHLC, без подмены соседями. */
export function captureMatches(snapshot: CandleCapture, bars: readonly MoexCandle[]): boolean {
  if (!snapshot.bars.length) return false;
  let lo = 0, hi = bars.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (bars[mid].time < snapshot.bars[0].time) lo = mid + 1; else hi = mid;
  }
  return snapshot.bars.every((saved, i) => {
    const bar = bars[lo + i];
    return !!bar && bar.time === saved.time && bar.open === saved.open && bar.high === saved.high
      && bar.low === saved.low && bar.close === saved.close;
  });
}

/** Перепроецируем те же временные метки на каждом кадре, не пересчитывая выбор. */
export function captureBounds(snapshot: CandleCapture, transform: Transform) {
  const { bars } = snapshot;
  if (!bars.length) return;
  // Если история изменилась и конкретный бар исчез, не рисуем его на вымышленном месте.
  const available = transform.bars;
  const hasTime = (time: number) => {
    let lo = 0, hi = available.length;
    while (lo < hi) { const mid = (lo + hi) >>> 1; if (available[mid].time < time) lo = mid + 1; else hi = mid; }
    return available[lo]?.time === time;
  };
  if (!bars.every(bar => hasTime(bar.time))) return;
  const points = bars.map(bar => ({ high: transform.point({ time: bar.time, price: bar.high }), low: transform.point({ time: bar.time, price: bar.low }) }));
  if (points.some(p => !p.high || !p.low)) return;
  const xs = points.map(p => p.high!.x);
  const ys = points.flatMap(p => [p.high!.y, p.low!.y]);
  const pad = transform.barSpacing / 2;
  return { left: Math.min(...xs) - pad, right: Math.max(...xs) + pad, top: Math.min(...ys) - 5, bottom: Math.max(...ys) + 5, xs };
}

export function paintCandleCapture(context: CanvasRenderingContext2D, snapshot: CandleCapture, transform: Transform): void {
  const { width, height } = transform.size;
  if (width < 40 || height < 30) return;
  const color = '#f8bc62', matches = captureMatches(snapshot, transform.bars), bounds = matches ? captureBounds(snapshot, transform) : undefined;
  context.save();
  context.setLineDash([]);
  context.font = '12px ui-monospace, Menlo, monospace';
  context.textBaseline = 'top';
  const visible = bounds && bounds.right >= 0 && bounds.left <= width && bounds.bottom >= 0 && bounds.top <= height;
  if (bounds && visible) {
    context.fillStyle = '#f8bc621a'; context.strokeStyle = color; context.lineWidth = 1.5;
    context.fillRect(bounds.left, bounds.top, bounds.right - bounds.left, bounds.bottom - bounds.top);
    context.strokeRect(bounds.left, bounds.top, bounds.right - bounds.left, bounds.bottom - bounds.top);
    context.textAlign = 'center'; context.fillStyle = color;
    bounds.xs.forEach((x, i) => context.fillText(String(i + 1), x, Math.max(0, bounds.top - 15)));
    context.textAlign = 'left';
  }
  const inner = width - 20;
  const rows: { text: string; color: string }[] = [];
  const add = (text: string, color = '#edf2fa') => {
    // Разбиваем только между словами, не сокращаем числа.
    let line = '';
    for (const word of text.split(' ')) {
      const candidate = line ? line + ' ' + word : word;
      if (line && context.measureText(candidate).width > inner) { rows.push({ text: line, color }); line = word; }
      else line = candidate;
    }
    if (line) rows.push({ text: line, color });
  };
  add(snapshot.ticker + ' · ' + snapshot.frame + ' · ' + displayTimezoneTag(), color);
  add('OHLC · свечей: ' + snapshot.bars.length, color);
  if (!matches) add('Данные изменились: повторите захват', color);
  else if (!bounds) add('Исходные свечи отсутствуют в истории', color);
  else if (!visible || bounds.left < 0 || bounds.right > width || bounds.top < 0 || bounds.bottom > height) add('Не все свечи видны целиком', color);
  for (const [i, bar] of snapshot.bars.entries()) {
    add((i + 1) + ' | ' + captureStamp(bar.time), color);
    add('O ' + bar.open + ' H ' + bar.high + ' L ' + bar.low + ' C ' + bar.close);
    if (bar.provisional) add('Последний бар: не подтверждён', color);
  }
  const lineHeight = 15, inset = 5;
  const maxRows = Math.floor((height - 2 * inset - 8) / lineHeight);
  if (rows.length > maxRows || rows.some(row => context.measureText(row.text).width > inner)) {
    rows.length = 0;
    add(snapshot.ticker + ' · ' + snapshot.frame + ' · ' + snapshot.bars.length + ' свечей', color);
    add('Не помещается в один снимок.', color);
    add('Выделите меньший диапазон.', color);
  }
  const cardWidth = Math.min(width - 8, Math.max(...rows.map(row => context.measureText(row.text).width), 0) + 2 * inset);
  const cardHeight = rows.length * lineHeight + 2 * inset;
  // Ставим карточку с противоположной стороны от выделенных свечей, если возможно.
  const top = 4, bottom = Math.max(4, height - cardHeight - 4);
  const y = visible && bounds!.top - top < cardHeight + 15 && height - bounds!.bottom > bounds!.top ? bottom : top;
  const x = 4;
  context.fillStyle = '#101721f5'; context.fillRect(x, y, cardWidth, cardHeight);
  context.strokeStyle = color; context.lineWidth = 1; context.strokeRect(x, y, cardWidth, cardHeight);
  rows.forEach((row, i) => { context.fillStyle = row.color; context.fillText(row.text, x + inset, y + inset + i * lineHeight); });
  context.restore();
}
