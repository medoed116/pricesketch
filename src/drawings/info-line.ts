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
  const financial = Boolean(link);
  const vertical = link ? drawing?.badgeVertical ?? 'on' : 'on';
  const horizontal = link ? drawing?.badgeHorizontal ?? 'center' : drawing?.badgeAnchor ?? 'right';
  const screenStart = a.x < b.x || (a.x === b.x && a.y <= b.y) ? a : b;
  const screenEnd = screenStart === a ? b : a;
  const fraction = horizontal === 'left' ? 0.18 : horizontal === 'right' ? 0.82 : 0.5;
  const labelPoint = { x: screenStart.x + (screenEnd.x - screenStart.x) * fraction,
    y: screenStart.y + (screenEnd.y - screenStart.y) * fraction };
  const uprightAngle = Math.atan2(screenEnd.y - screenStart.y, screenEnd.x - screenStart.x);
  const sideOffset = vertical === 'above' ? -14 : vertical === 'below' ? 14 : 0;
  const normal = { x: -Math.sin(uprightAngle) * sideOffset, y: Math.cos(uprightAngle) * sideOffset };
  const labels: Overlay['labels'] = outside ? [] : financial ? [] : [
    { point: { x: b.x, y: b.y }, text: `Δ ${formatPriceLabel(delta, true)} · ${percent}${ticks}`, anchor: drawing?.badgeAnchor ?? 'right' },
  ];
  if (!outside && link) {
    const anchor = 'center' as const;
    const tint = drawing?.style?.color ?? '#f8bc62';
    if (link.role === 'closed_slice') {
      const basisPv = link.pointValue ?? transform.pointValue;
      const basis = basisPv && basisPv > 0 ? calculateNotional(link.lots, link.entryPrice, basisPv) : 0;
      const closedNet = link.netPnL ?? 0;
      const ratio = calculatePnlPercent(closedNet, basis);
      labels.push({ point: vertical === 'on' ? labelPoint : { x: labelPoint.x + normal.x, y: labelPoint.y + normal.y },
        text: `${link.direction === 'long' ? 'Long' : 'Short'} · ${quantity.format(link.lots)} контр./лот · ${signed.format(closedNet)} ₽ · ${ratio === null ? '—' : signed.format(ratio) + ' %'}`,
        anchor, color: tint, background: 'transparent', angle: uprightAngle, financialBadge: true });
    } else {
      const pv = transform.pointValue ?? link.pointValue;
      if (pv && pv > 0 && link.lots > 0) {
        const fee = link.feeConfig ?? { brokerPct: 0, exchangeRubPerUnit: 0 };
        const valuation = evaluatePositionValuation({ lots: link.lots, entryPrice: link.entryPrice, currentPrice: end.price,
          direction: link.direction, pointValue: pv, entryPointValue: link.pointValue ?? pv,
          entryFee: link.entryFeeAllocated, fee,
          tickSize: link.tickSize ?? transform.tickSize ?? 1 });
        labels.push({ point: vertical === 'on' ? labelPoint : { x: labelPoint.x + normal.x, y: labelPoint.y + normal.y },
          text: `${link.direction === 'long' ? 'Long' : 'Short'} · ${quantity.format(link.lots)} контр./лот · ${signed.format(valuation.netPnL)} ₽ · ${signed.format(valuation.netPct)} %`,
          anchor, color: tint, background: 'transparent', angle: uprightAngle, financialBadge: true });
      }
    }
  }
  const overlay: Overlay = { strokes: [[a, b]], fills: [], labels };
  const badge = labels.find(label => label.financialBadge);
  if (financial && vertical === 'on' && badge) {
    const context = typeof document === 'undefined' ? undefined : document.createElement('canvas').getContext('2d');
    if (context) context.font = '11px system-ui, sans-serif';
    const width = context?.measureText(badge.text).width ?? badge.text.length * 6.2;
    overlay.gaps = [{ center: badge.point, halfWidth: width / 2 + 4, angle: uprightAngle }];
  }
  return overlay;
}
