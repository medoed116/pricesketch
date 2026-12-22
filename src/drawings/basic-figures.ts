import type { Pixel } from './geometry';
import type { Overlay } from './measurements';

export type BasicFigure = 'cross-line' | 'arrow' | 'circle' | 'triangle';

/** Independent geometry, in projected pixels. Circle intentionally remains round on screen. */
export function basicFigureOverlay(type: BasicFigure, points: readonly Pixel[],
  size: { width: number; height: number }, color: string): Overlay | undefined {
  const expected = type === 'cross-line' ? 1 : type === 'triangle' ? 3 : 2;
  if (points.length !== expected || !points.every(p => Number.isFinite(p.x) && Number.isFinite(p.y))) return;
  const [a, b, c] = points;
  const overlay: Overlay = { strokes: [], labels: [], fills: [] };
  if (type === 'cross-line') {
    overlay.strokes.push([{ x: 0, y: a.y }, { x: size.width, y: a.y }],
      [{ x: a.x, y: 0 }, { x: a.x, y: size.height }]);
    return overlay;
  }
  const dx = b.x - a.x, dy = b.y - a.y;
  const radius = Math.hypot(dx, dy);
  if (!Number.isFinite(radius) || radius <= 0) return;
  if (type === 'arrow') {
    const length = Math.min(12, radius * 0.45), angle = Math.atan2(dy, dx);
    const wing = (offset: number) => ({
      x: b.x - length * Math.cos(angle + offset), y: b.y - length * Math.sin(angle + offset),
    });
    overlay.strokes.push([a, b], [wing(0.5), b, wing(-0.5)]);
    return overlay;
  }
  const corners = type === 'circle'
    ? Array.from({ length: 96 }, (_, i) => {
      const angle = i * Math.PI / 48 + Math.atan2(dy, dx);
      return { x: a.x + radius * Math.cos(angle), y: a.y + radius * Math.sin(angle) };
    })
    : [a, b, c];
  if (type === 'triangle' && Math.abs(dx * (c.y - a.y) - dy * (c.x - a.x)) <= 0.01) return;
  overlay.strokes.push([...corners, corners[0]]);
  overlay.fills.push({ corners, color });
  return overlay;
}
