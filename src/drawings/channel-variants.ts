import type { Pixel } from './geometry';
import type { Overlay } from './measurements';

export function channelOverlay(type: 'flat-channel' | 'disjoint-channel', points: readonly Pixel[], color: string): Overlay | undefined {
  if (points.length !== 3 || !points.every(p => Number.isFinite(p.x) && Number.isFinite(p.y))) return;
  const [a,b,c] = points;
  const dx = b.x - a.x, dy = b.y - a.y;
  if (Math.abs(dx) < 0.01) return;
  const slope = dy / dx;
  if (type === 'flat-channel') {
    const g1 = c.y - a.y, g2 = c.y - b.y;
    if (g1 * g2 < 0 || Math.max(Math.abs(g1), Math.abs(g2)) < 0.01) return;
    const p = { x: a.x, y: c.y }, q = { x: b.x, y: c.y };
    return { strokes: [[a,b], [p,q]], fills: [{ corners: [a,b,q,p], color }], labels: [] };
  }
  const offset = c.y - a.y - slope * (c.x - a.x);
  if (Math.abs(offset) < 0.01) return;
  const end = { x: c.x + dx, y: c.y + dy };
  return { strokes: [[a,b],[c,end]], fills: [{ corners: [a,b,end,c], color }], labels: [] };
}
