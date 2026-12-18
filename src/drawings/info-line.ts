import type { Pixel } from './geometry';
import type { DrawingPoint } from './model';
import type { Overlay } from './measurements';
import type { Transform } from './shapes';
import { sideFee } from '../position-engine/index';

const signed = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2, signDisplay: 'exceptZero' });
const money = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
const quantity = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 4 });

function elapsed(seconds: number): string {
  const parts: string[] = [];
  for (const [unit, width] of [['д', 86400], ['ч', 3600], ['мин', 60], ['с', 1]] as const) {
    const count = Math.floor(seconds / width);
    if (count) parts.push(`${count} ${unit}`);
    seconds %= width;
  }
  return parts.join(' ') || '0 с';
}

export function infoLine(points: readonly DrawingPoint[], pixels: Pixel[], transform: Transform, drawing?: { badgeAnchor?: 'left' | 'center' | 'right'; positionLink?: import('./model').PositionLink; style?: { color: string } }): Overlay {
  const [start, end] = points;
  const [a, b] = pixels;
  const { count, estimated } = transform.candleSpan(start.time, end.time);
  const { tickSize, formatPriceLabel } = transform;
  const round = (price: number) => tickSize ? Math.sign(price) * Math.round(Math.abs(price) / tickSize) * tickSize : price;
  const from = round(start.price), to = round(end.price);
  const delta = to - from;
  const percent = from === 0 ? '—' : signed.format(delta / Math.abs(from) * 100) + ' %';
  const ticks = tickSize ? ` · ${signed.format(Math.round(delta / tickSize))} тиков` : '';
  const angle = Math.atan2((a.y - b.y) * (b.x < a.x ? -1 : 1), Math.abs(b.x - a.x)) * 180 / Math.PI;
  const point = { x: (a.x + b.x) / 2, y: Math.max(16, Math.min(transform.size.height - 24, (a.y + b.y) / 2)) };
  const outside = Math.max(a.x, b.x) < 0 || Math.min(a.x, b.x) > transform.size.width
    || Math.max(a.y, b.y) < 0 || Math.min(a.y, b.y) > transform.size.height;
  const link = drawing?.positionLink;
  const labels: Overlay['labels'] = outside ? [] : [
    { point: { x: b.x, y: b.y + (link ? 23 : 0) }, text: `Δ ${formatPriceLabel(delta, true)} · ${percent}${ticks}`, anchor: drawing?.badgeAnchor ?? 'right' },
    { point: { x: point.x, y: point.y + 15 },
      text: `${estimated ? '≈' : ''}${count} свеч. · ${elapsed(Math.abs(end.time - start.time))} · ${signed.format(angle)}°` },
  ];
  if (!outside && link) {
    const anchor = drawing?.badgeAnchor ?? 'right';
    const tint = drawing?.style?.color ?? '#f8bc62';
    if (link.role === 'closed_slice') {
      const basis = link.entryPrice * link.lots * (link.pointValue ?? transform.pointValue ?? 0);
      const closedNet = link.netPnL ?? 0;
      const ratio = basis ? closedNet / basis * 100 : NaN;
      labels.push(
        { point: { x: b.x, y: b.y - 8 }, text: `${quantity.format(link.lots)} контр./лот закр.`, anchor, color: '#edf2fa', background: '#151e2b' },
        { point: { x: b.x, y: b.y + 7 }, text: `${signed.format(link.netPnL ?? 0)} ₽ · ${Number.isFinite(ratio) ? signed.format(ratio) + ' %' : '—'}`, anchor, color: tint, background: '#151e2b' },
      );
    } else {
      const pv = link.pointValue ?? transform.pointValue;
      if (pv && pv > 0 && link.lots > 0) {
        const currentNotional = link.lots * end.price * pv;
        const sign = link.direction === 'long' ? 1 : -1;
        const grossPnL = (end.price - link.entryPrice) * sign * pv * link.lots;
        const fee = link.feeConfig ?? { brokerPct: 0, exchangeRubPerUnit: 0 };
        const exitFee = sideFee(link.lots, end.price, fee, pv);
        const netPnL = grossPnL - link.entryFeeAllocated - exitFee;
        const initialNotional = Math.abs(link.lots * link.entryPrice * pv);
        const ratio = initialNotional ? netPnL / initialNotional * 100 : NaN;
        labels.push(
          { point: { x: b.x, y: b.y - 23 }, text: `${quantity.format(link.lots)} контр./лот × ${money.format(currentNotional)} ₽`, anchor, color: '#edf2fa', background: '#151e2b' },
          { point: { x: b.x, y: b.y - 8 }, text: `${signed.format(netPnL)} ₽ · ${Number.isFinite(ratio) ? signed.format(ratio) + ' %' : '—'}`, anchor, color: tint, background: '#151e2b' },
        );
      }
    }
  }
  return { strokes: [[a, b]], fills: [], labels };
}
