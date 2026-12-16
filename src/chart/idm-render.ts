import type { IdmLevel } from '../trading-intelligence/smc/idm-chart-contract';
import type { IdmSettings } from './idm-settings';
import { anchoredLabel } from './label-anchor';

export function drawIdm(g: CanvasRenderingContext2D, width: number, height: number, levels: IdmLevel[], s: IdmSettings,
  x: (time: number) => number | null, y: (price: number) => number | null) {
  g.save();
  g.font = '10px system-ui';
  g.lineWidth = s.width;
  g.setLineDash(s.style === 'dashed' ? [6, 4] : s.style === 'dotted' ? [1, 3] : []);
  for (const l of levels) {
    if (!s[l.direction] || !(l.endTime === null ? s.active : s.history)) continue;
    const start = x(l.bosTime), end = l.endTime === null ? width : x(l.endTime), price = y(l.price);
    if (start === null || end === null || price === null || start > width || end < 0 || price < 0 || price > height) continue;
    g.strokeStyle = g.fillStyle = l.direction === 'bullish' ? s.bullColor : s.bearColor;
    g.beginPath();
    g.moveTo(start, price);
    g.lineTo(end, price);
    g.stroke();
    if (l.endTime !== null) {
      // Круг — возврат, треугольник — пробой, квадрат — иное завершение.
      g.beginPath();
      if (l.endReasons.includes('sweep')) g.arc(end, price, 3, 0, 2 * Math.PI);
      else if (l.endReasons.includes('run')) {
        g.moveTo(end, price - 3); g.lineTo(end + 3, price + 3); g.lineTo(end - 3, price + 3); g.closePath();
      } else g.rect(end - 2, price - 2, 4, 4);
      g.fill();
    }
    if (s.labels) {
      const bos = anchoredLabel(start, price, width, height);
      if (bos) g.fillText('IDM', bos.x, bos.y);
      const finish = l.endTime === null ? undefined : anchoredLabel(end, price, width, height, 3, 12);
      if (finish) g.fillText(l.endReasons, finish.x, finish.y);
    }
  }
  g.restore();
}
