import type { Pixel } from './geometry';
import type { DrawingPoint } from './model';
import type { Overlay } from './measurements';
import type { Transform } from './shapes';
import { calculateNotional, calculatePnlPercent, evaluatePositionValuation } from '../position-engine/index';

const signed = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2, signDisplay: 'exceptZero' });
const money = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
const quantity = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 4 });

export function infoLine(points: readonly DrawingPoint[], pixels: Pixel[], transform: Transform, drawing?: { badgeAnchor?: 'left' | 'center' | 'right'; badgeVertical?: 'above' | 'on' | 'below'; badgeHorizontal?: 'left' | 'center' | 'right'; positionLink?: import('./model').PositionLink; style?: { color: string } }): Overlay {
  const [start, end] = points;
  const [a, b] = pixels;
  const { tickSize, formatPriceLabel } = transform;
  const round = (price: number) => tickSize ? Math.sign(price) * Math.round(Math.abs(price) / tickSize) * tickSize : price;
  const from = round(start.price), to = round(end.price);
  const delta = to - from;
  const percent = from === 0 ? '—' : signed.format(delta / Math.abs(from) * 100) + ' %';
  const ticks = tickSize ? ` · ${signed.format(Math.round(delta / tickSize))} тиков` : '';
  const outside = Math.max(a.x, b.x) < 0 || Math.min(a.x, b.x) > transform.size.width
    || Math.max(a.y, b.y) < 0 || Math.min(a.y, b.y) > transform.size.height;
  const link = drawing?.positionLink;
  const financial = Boolean(link && drawing?.positionLink?.projectionOwner === 'portfolio');
  const labels: Overlay['labels'] = outside ? [] : financial ? [] : [
    { point: { x: b.x, y: b.y }, text: `Δ ${formatPriceLabel(delta, true)} · ${percent}${ticks}`, anchor: drawing?.badgeAnchor ?? 'right' },
  ];
  if (!outside && link) {
    const anchor = drawing?.badgeHorizontal ?? drawing?.badgeAnchor ?? 'center';
    const vertical = drawing?.badgeVertical ?? 'on';
    const tint = drawing?.style?.color ?? '#f8bc62';
    if (link.role === 'closed_slice') {
      const basisPv = link.pointValue ?? transform.pointValue;
      const basis = basisPv && basisPv > 0 ? calculateNotional(link.lots, link.entryPrice, basisPv) : 0;
      const closedNet = link.netPnL ?? 0;
      const ratio = calculatePnlPercent(closedNet, basis);
      labels.push({ point: { x: b.x, y: b.y + (vertical === 'above' ? -15 : vertical === 'below' ? 15 : 0) },
        text: `${link.direction === 'long' ? 'Long' : 'Short'} · ${quantity.format(link.lots)} · ${signed.format(closedNet)} ₽ · ${ratio === null ? '—' : signed.format(ratio) + ' %'}`,
        anchor, color: tint, background: 'transparent', position: vertical === 'above' ? 'above' : vertical === 'below' ? 'below' : undefined });
    } else {
      const pv = transform.pointValue ?? link.pointValue;
      if (pv && pv > 0 && link.lots > 0) {
        const fee = link.feeConfig ?? { brokerPct: 0, exchangeRubPerUnit: 0 };
        const valuation = evaluatePositionValuation({ lots: link.lots, entryPrice: link.entryPrice, currentPrice: end.price,
          direction: link.direction, pointValue: pv, entryPointValue: link.pointValue ?? pv,
          entryFee: link.entryFeeAllocated, fee,
          tickSize: link.tickSize ?? transform.tickSize ?? 1 });
        labels.push({ point: { x: b.x, y: b.y + (vertical === 'above' ? -15 : vertical === 'below' ? 15 : 0) },
          text: `${link.direction === 'long' ? 'Long' : 'Short'} · ${quantity.format(link.lots)} · ${signed.format(valuation.netPnL)} ₽ · ${signed.format(valuation.netPct)} %`,
          anchor, color: tint, background: 'transparent', position: vertical === 'above' ? 'above' : vertical === 'below' ? 'below' : undefined });
      }
    }
  }
  return { strokes: [[a, b]], fills: [], labels };
}
