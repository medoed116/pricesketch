import { expect, test } from 'bun:test';
import { basicFigureOverlay } from '../src/drawings/basic-figures';
import { createDrawing, editDocument, emptyDocument, stepHistory } from '../src/drawings/model';
import { projectShape, pickShape } from '../src/drawings/shapes';
import { validAnchors } from '../src/drawings/placement';

const size = { width: 390, height: 600 };
const a = { x: 100, y: 200 }, b = { x: 130, y: 240 }, c = { x: 160, y: 190 };
test('crossline spans both chart axes through its single anchor', () => {
  expect(basicFigureOverlay('cross-line', [a], size, '#fff')?.strokes).toEqual([
    [{ x: 0, y: 200 }, { x: 390, y: 200 }], [{ x: 100, y: 0 }, { x: 100, y: 600 }],
  ]);
});
test('arrow ends exactly at the second anchor in either direction', () => {
  for (const [start, end] of [[a,b],[b,a]]) {
    const overlay = basicFigureOverlay('arrow', [start, end], size, '#fff')!;
    expect(overlay.strokes[0]).toEqual([start,end]);
    expect(overlay.strokes[1][1]).toEqual(end);
  }
});
test('circle retains screen radius and closes its fill', () => {
  const overlay = basicFigureOverlay('circle', [a,b], size, '#fff')!;
  const ring = overlay.fills[0].corners;
  expect(ring.length).toBe(96);
  for (const p of ring) expect(Math.hypot(p.x-a.x,p.y-a.y)).toBeCloseTo(50, 8);
  expect(overlay.strokes[0].at(-1)).toEqual(ring[0]);
});
test('triangle retains exactly three vertices and rejects collinear anchors', () => {
  expect(basicFigureOverlay('triangle', [a,b,c], size, '#fff')?.strokes[0]).toEqual([a,b,c,a]);
  expect(basicFigureOverlay('triangle', [a,b,{x:160,y:280}], size, '#fff')).toBeUndefined();
  expect(basicFigureOverlay('circle', [a,a], size, '#fff')).toBeUndefined();
  expect(basicFigureOverlay('arrow', [a], size, '#fff')).toBeUndefined();
});
test('new types integrate with projection, hit testing and undo/redo', () => {
  const transform = { size, point: (p: {time:number;price:number}) => ({x:p.time,y:p.price}) } as unknown as Parameters<typeof projectShape>[1];
  for (const [type, pixels] of [['cross-line',[a]], ['arrow',[a,b]], ['circle',[a,b]], ['triangle',[a,b,c]]] as const) {
    const points = pixels.map(p => ({time:p.x,price:p.y}));
    expect(validAnchors(type, points, transform)).toBe(true);
    const drawing = createDrawing(type, points);
    expect(projectShape(drawing, transform)?.overlay).toBeDefined();
    expect(pickShape([drawing], undefined, a, transform)?.shape.drawing.id).toBe(drawing.id);
    const doc = editDocument(emptyDocument, [drawing]);
    expect(stepHistory(doc,'undo').lines).toEqual([]);
    expect(stepHistory(stepHistory(doc,'undo'),'redo').lines).toEqual([drawing]);
  }
});
