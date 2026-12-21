import { expect, test } from 'bun:test';
import { channelOverlay } from '../src/drawings/channel-variants';
import { pitchfork } from '../src/drawings/pitchfork';
import { createDrawing } from '../src/drawings/model';
import { validAnchors } from '../src/drawings/placement';
import { projectShape, pickShape } from '../src/drawings/shapes';
import type { Transform } from '../src/drawings/shapes';

const a = { x: 20, y: 160 }, b = { x: 100, y: 100 }, c = { x: 150, y: 220 };
const size = { width: 390, height: 600 };
const transform = { size, point: (p: {time:number;price:number}) => ({x:p.time,y:p.price}) } as unknown as Transform;
test('flat channel has one horizontal and one inclined boundary', () => {
  const overlay = channelOverlay('flat-channel', [a,b,c], '#fff')!;
  expect(overlay.strokes).toEqual([[a,b],[{x:20,y:220},{x:100,y:220}]]);
  expect(channelOverlay('flat-channel', [b,a,c], '#fff')?.strokes[1]).toEqual([{x:100,y:220},{x:20,y:220}]);
  expect(channelOverlay('flat-channel', [a,b,{x:150,y:130}], '#fff')).toBeUndefined();
  expect(channelOverlay('flat-channel', [a,b,{x:150,y:50}], '#fff')).toBeDefined();
});
test('disjoint parallel channel preserves distinct start and both slopes', () => {
  const overlay = channelOverlay('disjoint-channel', [a,b,c], '#fff')!;
  expect(overlay.strokes).toEqual([[a,b],[c,{x:230,y:160}]]);
  expect(channelOverlay('disjoint-channel', [a,b,{x:180,y:40}], '#fff')).toBeUndefined();
  expect(channelOverlay('disjoint-channel', [a,{x:20,y:100},c], '#fff')).toBeUndefined();
});
test('modified Schiff origin is midpoint A/B; median passes through midpoint B/C', () => {
  const legacy = pitchfork([a,b,c], size);
  const modified = pitchfork([a,b,c], size, true);
  expect(legacy.strokes[0][0]).toEqual(a);
  const [start,end] = modified.strokes[0];
  expect(start).toEqual({x:60,y:130});
  const m = {x:125,y:160};
  expect((m.x-start.x)*(end.y-start.y)-(m.y-start.y)*(end.x-start.x)).toBeCloseTo(0, 8);
  for (const [p,q] of modified.strokes.slice(1,3)) {
    expect((q.x-p.x)*(end.y-start.y)-(q.y-p.y)*(end.x-start.x)).toBeCloseTo(0, 8);
  }
});
test('all new shapes use existing anchors and hit testing', () => {
  const points = [a,b,c].map(p=>({time:p.x,price:p.y}));
  for (const type of ['flat-channel','disjoint-channel','modified-schiff'] as const) {
    expect(validAnchors(type,points,transform)).toBe(true);
    const drawing = createDrawing(type,points);
    expect(projectShape(drawing,transform)?.overlay).toBeDefined();
    expect(pickShape([drawing],undefined,a,transform)?.shape.drawing.id).toBe(drawing.id);
  }
});
