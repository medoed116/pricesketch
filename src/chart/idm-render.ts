import type { IdmLevel } from '../trading-intelligence/smc/idm-chart-contract';
import type { IdmSettings } from './idm-settings';
import { anchoredLabel } from './label-anchor';

export function drawIdm(g: CanvasRenderingContext2D, width: number, height: number, levels: IdmLevel[], s: IdmSettings,
  x: (time: number) => number | null, y: (price: number) => number | null, layer: 'all' | 'lines' | 'labels' = 'all') {
  const rendered = { lines: [] as string[], markers: 0, labels: 0, filtered: 0, outsideViewport: 0, missingCoordinates: 0 };
  g.save();
  g.font = '10px system-ui';
  g.lineWidth = s.width;
  g.setLineDash(s.style === 'dashed' ? [6, 4] : s.style === 'dotted' ? [1, 3] : []);
  for (const l of levels) {
    if (!s[l.direction] || !(l.state === 'primary' ? s.active : l.state === 'taken' ? s.history : s.inactive)) {
      rendered.filtered++;
      continue;
    }
    const start = x(l.bosTime), end = l.endTime === null ? width : x(l.endTime), price = y(l.price);
    if (start === null || end === null || price === null) { rendered.missingCoordinates++; continue; }
    if (start > width || end < 0 || price < 0 || price > height) { rendered.outsideViewport++; continue; }
    g.strokeStyle = g.fillStyle = l.state === 'taken' ? s.historyColor : l.state === 'inactive' ? s.inactiveColor : l.direction === 'bullish' ? s.bullColor : s.bearColor;
    if (layer !== 'labels') {
      g.beginPath();
      g.moveTo(start, price);
      g.lineTo(end, price);
      g.stroke();
      rendered.lines.push(l.id);
      if (l.endTime !== null && end <= width) {
        // Круг — возврат, треугольник — пробой.
        g.beginPath();
        if (l.endReasons === 'sweep') g.arc(end, price, 3, 0, 2 * Math.PI);
        else {
          g.moveTo(end, price - 3); g.lineTo(end + 3, price + 3); g.lineTo(end - 3, price + 3); g.closePath();
        }
        g.fill();
        rendered.markers++;
      }
    }
    if (layer !== 'lines' && s.labels) {
      const anchor = anchoredLabel(start, price, width, height);
      const text = l.state === 'taken' ? `IDM ${l.endReasons}` : 'IDM';
      if (anchor) { g.fillText(text, anchor.x, anchor.y); rendered.labels++; }
    }
  }
  g.restore();
  return rendered;
}
