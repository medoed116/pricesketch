import { waveLabel } from './degree';
import type { Pixel } from './geometry';
import type { DrawingTool } from './model';
import type { Overlay } from './measurements';

export const waveLabels = {
  'elliott-impulse': ['', '1', '2', '3', '4', '5'],
  'elliott-correction': ['', 'A', 'B', 'C'],
  'elliott-triangle': ['', 'A', 'B', 'C', 'D', 'E'],
  'elliott-double': ['', 'W', 'X', 'Y'],
  'elliott-triple': ['', 'W', 'X', 'Y', 'X', 'Z'],
} as const;

export function isWave(tool: DrawingTool): tool is keyof typeof waveLabels {
  return Object.hasOwn(waveLabels, tool);
}

export function waveSteps(labels: readonly string[]): string[] {
  return ['Укажите начало модели', ...labels.slice(1).map(label => `Конец волны ${label} правее предыдущей точки`)];
}

export function waveOverlay(tool: keyof typeof waveLabels, points: Pixel[], degree?: number, connectingLines = true): Overlay {
  const labels: Overlay['labels'] = [];
  waveLabels[tool].forEach((text, index) => {
    const point = points[index];
    if (!text || !point) return;
    const neighbor = points[index - 1] ?? points[index + 1];
    const position = neighbor && point.y > neighbor.y ? 'below' : 'above';
    labels.push({ point, text: waveLabel(text, degree), position });
  });
  return { strokes: connectingLines ? [points] : [], fills: [], labels };
}

/** Обозначение остаётся привязанным к вершине при изменении масштаба и прокрутке. */
export function paintWaveLabels(context: CanvasRenderingContext2D, labels: Overlay['labels'], size: { width: number; height: number }, color: string): void {
  context.save();
  context.fillStyle = color;
  context.strokeStyle = color;
  context.lineWidth = 1.1;
  context.setLineDash([]);
  context.font = '13px system-ui, sans-serif';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  const circledDigits = '①②③④⑤';
  for (const { point, text, position } of labels) {
    if (point.x < 0 || point.x > size.width || point.y < 0 || point.y > size.height) continue;
    let y = point.y + (position === 'below' ? 19 : -19);
    if (y < 10 || y > size.height - 10) y = point.y - (y - point.y);
    const circleDigit = circledDigits.indexOf(text);
    const circled = circleDigit >= 0 || text.endsWith('\u20dd');
    const value = circleDigit >= 0 ? String(circleDigit + 1) : circled ? text.slice(0, -1) : text;
    if (circled) {
      const radius = Math.max(10, (context.measureText(value).width + 6) / 2);
      context.beginPath();
      context.arc(point.x, y, radius, 0, Math.PI * 2);
      context.stroke();
    }
    context.fillText(value, point.x, y);
  }
  context.restore();
}
