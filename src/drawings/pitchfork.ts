import { rayEnd } from './geometry';
import type { Pixel } from './geometry';
import type { Overlay } from './measurements';
import type { Transform } from './shapes';

export function pitchfork(points: Pixel[], size: Transform['size'], modifiedSchiff = false): Overlay {
  const [a, b, c] = points;
  const middle = { x: (b.x + c.x) / 2, y: (b.y + c.y) / 2 };
  const origin = modifiedSchiff ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : a;
  const dx = middle.x - origin.x, dy = middle.y - origin.y;
  const line = (origin: Pixel) => [origin,
    rayEnd(origin, { x: origin.x + dx, y: origin.y + dy }, size.width, size.height)];
  return { strokes: [line(origin), line(b), line(c), [b, c]], fills: [], labels: [] };
}
