import { fibonacciLevels, fibonacciOptions, fibonacciPrice } from './fibonacci';
import type { Pixel } from './geometry';
import type { Drawing } from './model';
import type { Transform } from './shapes';

interface Label {
  point: Pixel;
  text: string;
  position?: 'above' | 'below';
  anchor?: 'left' | 'center' | 'right';
  angle?: number;
  color?: string;
  background?: string;
  financialBadge?: boolean;
}

export interface Overlay {
  strokes: Pixel[][];
  strokeStyles?: Record<number, { color?: string; opacity: number }>;
  fills: { corners: Pixel[]; color: string; opacity?: number }[];
  labels: Label[];
  gaps?: { center: Pixel; halfWidth: number; angle: number }[];
}

const number = new Intl.NumberFormat('ru-RU', { maximumSignificantDigits: 8 });
const percent = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
const signed = (value: number, format = number) => (value > 0 ? '+' : '') + format.format(value);

// Risk/reward labels describe distances, not signed price movement or PnL.
function positionDistance(from: number, to: number): string {
  return from ? percent.format(Math.abs((to - from) / from * 100)) + ' %' : '—';
}

function change(from: number, to: number): string {
  if (!from) return '—';
  return signed((to - from) / Math.abs(from) * 100, percent) + ' %';
}

export function measurement(drawing: Drawing, pixels: Pixel[], transform: Transform): Overlay {
  const overlay: Overlay = { strokes: [], fills: [], labels: [] };
  const [a, b, c] = pixels;
  const [first, second, third] = drawing.points;
  const left = Math.min(...pixels.map(p => p.x));
  const right = Math.max(left + 1, ...pixels.map(p => p.x));
  const labelX = Math.max(left, 0);
  function level(y: number, text: string, end = right): void {
    overlay.strokes.push([{ x: left, y }, { x: end, y }]);
    if (end >= 0 && left < transform.size.width) overlay.labels.push({ point: { x: labelX, y }, text });
  }
  switch (drawing.type) {
    case 'fib-extension':
    case 'fib-retracement': {
      const options = fibonacciOptions(drawing);
      const styles = new Map(options.styles.map(s => [s.ratio, s]));
      const start = options.extendLeft ? Math.min(0, left) : left;
      const end = options.extendRight ? Math.max(transform.size.width, right, left + 68) : Math.max(right, left + 68);
      if (options.showTrend) overlay.strokes.push(pixels);
      const bands: { y: number; color: string }[] = [];
      for (const ratio of fibonacciLevels(drawing)) {
        const style = styles.get(ratio);
        if (style && !style.visible) continue;
        const price = fibonacciPrice(drawing, ratio);
        if (!Number.isFinite(price)) continue;
        const at = transform.point({ time: first.time, price });
        if (!at || !Number.isFinite(at.y)) continue;
        const y = at.y;
        if (style) (overlay.strokeStyles ??= {})[overlay.strokes.length] = { color: style.color, opacity: style.opacity };
        overlay.strokes.push([{ x: start, y }, { x: end, y }]);
        const text = [options.showRatios ? (options.percent ? number.format(ratio * 100) + '%' : number.format(ratio)) : '',
          options.showPrices ? transform.formatPriceLabel(price) : ''].filter(Boolean).join(' · ');
        if (text && end >= 0 && start < transform.size.width) overlay.labels.push({ point: { x: Math.max(start, 0), y }, text, color: style?.color });
        bands.push({ y, color: style?.color ?? drawing.style.color });
      }
      if (options.fillOpacity > 0) {
        bands.sort((a,b) => a.y - b.y);
        for (let i = 1; i < bands.length; i++) {
          const a = bands[i-1], b = bands[i];
          overlay.fills.push({ corners: [{x:start,y:a.y},{x:end,y:a.y},{x:end,y:b.y},{x:start,y:b.y}], color:a.color, opacity:options.fillOpacity });
        }
      }
      break;
    }
    case 'channel': {
      const slope = (b.y - a.y) / (b.x - a.x);
      const at = (origin: Pixel, x: number) => ({ x, y: origin.y + (x - origin.x) * slope });
      const lower = [at(a, left), at(a, right)];
      const upper = [at(c, left), at(c, right)];
      overlay.strokes.push(lower, upper);
      overlay.fills.push({ corners: [lower[0], lower[1], upper[1], upper[0]], color: drawing.style.color });
      break;
    }
    case 'price-range':
    case 'date-range':
    case 'date-price-range': {
      const price = drawing.type !== 'date-range';
      const time = drawing.type !== 'price-range';
      const midX = (a.x + b.x) / 2, midY = (a.y + b.y) / 2;
      const parts: string[] = [];
      if (price) {
        const x = time ? b.x : midX;
        overlay.strokes.push([{ x: a.x, y: a.y }, { x: x, y: a.y }],
          [{ x, y: a.y }, { x, y: b.y }], [{ x, y: b.y }, b]);
        // End caps remain legible even when anchors share a timestamp.
        for (const y of [a.y, b.y]) overlay.strokes.push([{ x: x - 5, y }, { x: x + 5, y }]);
        parts.push('Δ ' + transform.formatPriceLabel(second.price - first.price, true),
          change(first.price, second.price));
      }
      if (time) {
        const y = price ? a.y : midY;
        overlay.strokes.push([a, { x: a.x, y }], [{ x: a.x, y }, { x: b.x, y }],
          [{ x: b.x, y }, b]);
        for (const x of [a.x, b.x]) overlay.strokes.push([{ x, y: y - 5 }, { x, y: y + 5 }]);
        const { count, estimated } = transform.candleSpan(first.time, second.time);
        const seconds = Math.abs(second.time - first.time);
        const days = Math.floor(seconds / 86400), hours = Math.floor(seconds % 86400 / 3600);
        const minutes = Math.floor(seconds % 3600 / 60), rest = seconds % 60;
        const duration = [days && days + 'д', hours && hours + 'ч', minutes && minutes + 'м', rest && rest + 'с'].filter(Boolean).join(' ') || '0с';
        parts.push('Свечей ' + (estimated ? '≈' : '') + count, duration);
      }
      if (price && time) {
        const corners = [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }];
        overlay.strokes.push([...corners, a]);
        overlay.fills.push({ corners, color: drawing.style.color, opacity: 0.12 });
      }
      overlay.labels.push({ point: { x: midX, y: midY }, text: parts.join(' · '), anchor: 'center' });
      break;
    }
    case 'ruler': {
      overlay.strokes.push([a, b]);
      const { count, estimated } = transform.candleSpan(first.time, second.time);
      if (right >= 0 && left < transform.size.width) overlay.labels.push({
        point: { x: labelX, y: (a.y + b.y) / 2 },
        text: 'Δ ' + transform.formatPriceLabel(second.price - first.price, true) + ' · ' + change(first.price, second.price)
          + ' · Свечей ' + (estimated ? '≈' : '') + count,
      });
      break;
    }
    case 'long-position':
    case 'short-position': {
      const end = Math.max(right, left + 50);
      const zone = (y: number) => [{ x: left, y }, { x: end, y }, { x: end, y: a.y }, { x: left, y: a.y }];
      overlay.fills.push({ corners: zone(b.y), color: '#35caa5' }, { corners: zone(c.y), color: '#f06a80' });
      const risk = Math.abs(third.price - first.price);
      const ratio = risk ? percent.format(Math.abs(second.price - first.price) / risk) : '—';
      level(a.y, 'Вход ' + transform.formatPriceLabel(first.price) + ' · П/Р ' + ratio, end);
      level(b.y, 'Цель ' + transform.formatPriceLabel(second.price) + ' · ' + positionDistance(first.price, second.price), end);
      level(c.y, 'Стоп ' + transform.formatPriceLabel(third.price) + ' · ' + positionDistance(first.price, third.price), end);
      break;
    }
  }
  return overlay;
}

export function paintOverlay(context: CanvasRenderingContext2D, overlay: Overlay, size: Transform['size'], transparentLabels = false): void {
  function trace(points: Pixel[]): void {
    context.beginPath();
    context.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) context.lineTo(points[i].x, points[i].y);
  }
  context.save();
  for (const { corners, color, opacity } of overlay.fills) {
    trace(corners);
    context.fillStyle = color;
    context.globalAlpha = opacity ?? 0.2;
    context.fill();
  }
  context.globalAlpha = 1;
  const baseStroke = context.strokeStyle;
  for (const [index, stroke] of overlay.strokes.entries()) {
    const style = overlay.strokeStyles?.[index];
    context.strokeStyle = style?.color ?? baseStroke;
    context.globalAlpha = style?.opacity ?? 1;
    if (overlay.gaps?.length && stroke.length === 2) {
      const [a, b] = stroke;
      const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy);
      const gap = overlay.gaps.find(item => Math.abs((item.center.x - a.x) * dy - (item.center.y - a.y) * dx) / Math.max(length, 1) < 2);
      if (gap && length > 0) {
        const ux = dx / length, uy = dy / length;
        const centerDistance = (gap.center.x - a.x) * ux + (gap.center.y - a.y) * uy;
        const gapStart = Math.max(0, Math.min(length, centerDistance - gap.halfWidth));
        const gapEnd = Math.max(gapStart, Math.min(length, centerDistance + gap.halfWidth));
        const at = (distance: number) => ({ x: a.x + ux * distance, y: a.y + uy * distance });
        trace([a, at(gapStart)]); context.stroke();
        trace([at(gapEnd), b]); context.stroke();
        continue;
      }
    }
    trace(stroke);
    context.stroke();
  }
  context.globalAlpha = 1;
  context.strokeStyle = baseStroke;
  context.font = '11px system-ui, sans-serif';
  context.textBaseline = 'middle';
  function label(text: string, x: number, y: number, anchor: Label['anchor'] = 'left', color = '#edf2fa', background = '#151e2b', angle?: number, financialBadge = false): void {
    if (financialBadge) {
      context.save(); context.translate(x, y); context.rotate(angle ?? 0);
      context.fillStyle = color;
      context.textAlign = 'center';
      context.fillText(text, 0, 0);
      context.restore();
      return;
    }
    const width = Math.min(size.width, context.measureText(text).width + 8);
    const raw = anchor === 'center' ? x - width / 2 : anchor === 'left' ? x - width : x;
    const left = Math.max(0, Math.min(size.width - width, raw));
    if (!transparentLabels) {
      context.fillStyle = background;
      context.fillRect(left, y - 7, width, 14);
    }
    context.fillStyle = color;
    context.fillText(text, left + 4, y, Math.max(1, width - 8));
  }
  for (const { point, text, financialBadge, anchor, color, angle } of overlay.labels) {
    if (!financialBadge) continue;
    label(text, point.x, point.y, anchor ?? 'center', color, 'transparent', angle, true);
  }
  for (const { point, text, position, anchor, color, background, financialBadge } of overlay.labels) {
    if (financialBadge) continue;
    if (!position || point.x < 0 || point.x > size.width || point.y < 0 || point.y > size.height) continue;
    let y = point.y + (position === 'above' ? -19 : 19);
    if (y < 8 || y > size.height - 8) y = 2 * point.y - y;
    label(text, point.x, Math.max(8, Math.min(size.height - 8, y)), anchor ?? 'center', color, background);
  }
  const labels = overlay.labels.filter(({ point, position }) => !position && !anchorFor(point, overlay.labels) && point.y >= 0 && point.y <= size.height)
    .sort((a, b) => a.point.y - b.point.y);
  let previousY = -8;
  for (let i = 0; i < labels.length; i++) {
    const { text, point, color } = labels[i];
    const remaining = (labels.length - i - 1) * 15;
    const y = Math.max(previousY + 15, Math.min(size.height - 8 - remaining, point.y - 8));
    if (y > size.height - 7) break;
    previousY = y;
    label(text, point.x, y, 'right', color);
  }
  for (const { point, text, anchor, color, background, financialBadge } of overlay.labels) {
    if (financialBadge) continue;
    if (!anchor || point.y < 0 || point.y > size.height || point.x < 0 || point.x > size.width) continue;
    label(text, point.x, Math.max(8, Math.min(size.height - 8, point.y)), anchor, color, background);
  }
  context.restore();
}

function anchorFor(point: Pixel, labels: Label[]): boolean {
  return labels.some(label => label.point === point && label.anchor !== undefined);
}
