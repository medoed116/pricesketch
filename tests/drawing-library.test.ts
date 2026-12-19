import { expect, test } from 'bun:test';
import { inputTime, moscowInput } from '../src/drawings/coordinates';
import { alertPrice, checkAlert } from '../src/drawings/alert-rules';
import { figureOverlay } from '../src/drawings/figure-overlay';
import { projectShape } from '../src/drawings/shapes';
import { createDrawing } from '../src/drawings/model';
import { waveOverlay, paintWaveLabels, waveLabels } from '../src/drawings/elliott';
import { degrees, waveLabel } from '../src/drawings/degree';

const points = [{ time: 120, price: 10 }, { time: 240, price: 20 }];
const pixels = [{ x: 4, y: 6 }, { x: 10, y: 14 }, { x: 3, y: 13 }];
test('Редактор принимает секунды МСК, в том числе при смене даты', () => {
  const time = Date.parse('2026-12-04T22:10:29Z') / 1000;
  expect(moscowInput(time)).toBe('2026-12-05T01:10:29');
  expect(inputTime(moscowInput(time))).toBe(time);
});

test('Луч в обоих направлениях и удлинённая линия учитывают именно изображённый диапазон', () => {
  for (const [anchors, direction] of [[points, 1], [[...points].reverse(), -1]] as const) {
    const ray = createDrawing('ray', anchors);
    expect(alertPrice(ray, direction > 0 ? 360 : 0)).toBe(direction > 0 ? 30 : 0);
    expect(alertPrice(ray, direction > 0 ? 0 : 360)).toBeUndefined();
    const line = createDrawing('extended-line', anchors);
    expect(alertPrice(line, 0)).toBe(0);
    expect(alertPrice(line, 360)).toBe(30);
    const trend = { ...createDrawing('trend-line', anchors), extendEnd: true };
    expect(alertPrice(trend, 0)).toBe(alertPrice(ray, 0));
    expect(alertPrice(trend, 360)).toBe(alertPrice(ray, 360));
  }
  const level = createDrawing('horizontal-ray', [points[0]]);
  expect(alertPrice(level, 119)).toBeUndefined();
  expect(alertPrice(level, 120)).toBe(10);
  const bar = { time: 120, low: 1, high: 3, open: 2, close: 2, volume: 1 };
  expect(checkAlert(createDrawing('vertical-line', [points[0]]), bar)).toEqual({ time: 120, price: 2 });
});

test('Вращающийся прямоугольник имеет прямые углы, эллипс проходит через концы оси', () => {
  const shape = (type: 'rotated-rectangle' | 'ellipse') => figureOverlay(createDrawing(type, []), pixels).strokes[0];
  const [a,b,c,d,end] = shape('rotated-rectangle');
  expect(a).toEqual(end);
  expect((b.x-a.x)*(d.x-a.x)+(b.y-a.y)*(d.y-a.y)).toBeCloseTo(0);
  expect(c.x-b.x).toBeCloseTo(d.x-a.x);
  const ellipse = shape('ellipse');
  expect(ellipse[0]).toEqual(pixels[1]);
  expect(ellipse[48].x).toBeCloseTo(pixels[0].x);
  expect(ellipse[48].y).toBeCloseTo(pixels[0].y);
});

test('Минуэт меняет подписи волн, сохраняя опорные точки и пустое начало', () => {
  const output = waveOverlay('elliott-impulse', pixels, 10);
  expect(output.labels.map(item => item.text)).toEqual(['(i)', '(ii)']);
  expect(output.strokes[0]).toEqual(pixels);
  expect(waveOverlay('elliott-correction', pixels, 10).labels.map(item => item.text)).toEqual(['(a)', '(b)']);
});

test('все модели и степени сохраняют обозначения и якоря при скрытых соединениях', () => {
  for (const tool of Object.keys(waveLabels) as (keyof typeof waveLabels)[]) {
    const points = Array.from({ length: waveLabels[tool].length }, (_, i) => ({ x: 25 + i * 40, y: 50 + i * 10 }));
    for (let degree = 0; degree < degrees.length; degree++) {
      const visible = waveOverlay(tool, points, degree);
      const hidden = waveOverlay(tool, points, degree, false);
      expect(hidden.strokes).toEqual([]);
      expect(hidden.labels).toEqual(visible.labels);
      expect(hidden.labels.map(label => label.text)).toEqual(waveLabels[tool].slice(1).map(text => waveLabel(text, degree)));
      expect(hidden.labels.map(label => label.point)).toEqual(points.slice(1));
    }
  }
});

test('волновые обозначения имеют единый шрифт, центр, цвет и компактную окружность', () => {
  const calls: unknown[][] = [];
  const context = new Proxy({}, { set(target, key, value) { calls.push([key, value]); return Reflect.set(target, key, value); }, get(target, key) {
    if (key === 'measureText') return (text: string) => ({ width: text.length * 8 });
    if (key === 'fillText' || key === 'arc') return (...args: unknown[]) => calls.push([key, ...args]);
    return () => {};
  } }) as CanvasRenderingContext2D;
  paintWaveLabels(context, [
    { point: { x: 40, y: 70 }, text: '①', position: 'above' },
    { point: { x: 90, y: 70 }, text: 'III\u20dd', position: 'above' },
    { point: { x: 140, y: 70 }, text: '(a)', position: 'above' },
  ], { width: 200, height: 150 }, '#12ab34');
  expect(calls).toContainEqual(['font', '13px system-ui, sans-serif']);
  expect(calls).toContainEqual(['textAlign', 'center']);
  expect(calls).toContainEqual(['fillStyle', '#12ab34']);
  expect(calls).toContainEqual(['strokeStyle', '#12ab34']);
  expect(calls).toContainEqual(['lineWidth', 1.1]);
  expect(calls.filter(call => call[0] === 'arc').map(call => call[3])).toEqual([10, 15]);
  expect(calls.filter(call => call[0] === 'fillText')).toEqual([
    ['fillText', '1', 40, 51], ['fillText', 'III', 90, 51], ['fillText', '(a)', 140, 51],
  ]);
});


test('Канал срабатывает на каждой из границ и пропускает свечу внутри канала', () => {
  const channel = createDrawing('channel', [{ time: 60, price: 10 }, { time: 240, price: 10 }, { time: 180, price: 30 }]);
  const candle = (price: number) => ({ time: 120, open: price, high: price, low: price, close: price, volume: 1 });
  expect(checkAlert(channel, candle(10))?.price).toBe(10);
  expect(checkAlert(channel, candle(30))?.price).toBe(30);
  expect(checkAlert(channel, candle(20))).toBeUndefined();
});


test('Вращающийся прямоугольник сохраняет четыре ценовых и временных угла при зуме и панорамировании', () => {
  const anchors = [
    { time: 1000, price: 2400 },
    { time: 1600, price: 2350 },
    { time: 1300, price: 2250 },
  ];
  const drawing = createDrawing('rotated-rectangle', anchors);
  const expected = [anchors[0], anchors[1], { time: 1900, price: 2200 }, anchors[2]];
  for (const [scaleX, scaleY, offsetX, offsetY] of [
    [0.05, 0.2, 0, 500], [0.12, 0.6, -80, 1300], [0.02, 0.08, 90, 250],
  ]) {
    const project = (p: { time: number; price: number }) => ({
      x: p.time * scaleX + offsetX,
      y: offsetY - p.price * scaleY,
    });
    const transform = {
      point: project, size: { width: 900, height: 1600 },
    } as unknown as Parameters<typeof projectShape>[1];
    const shape = projectShape(drawing, transform);
    expect(shape?.overlay?.strokes[0]).toEqual([...expected.map(project), project(expected[0])]);
    expect(shape?.overlay?.fills[0].corners).toEqual(expected.map(project));
    expect(shape?.anchors).toEqual(anchors.map(project));
  }
});
