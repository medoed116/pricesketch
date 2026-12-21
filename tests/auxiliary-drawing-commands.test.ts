import { expect, test } from 'bun:test';
import { appendAuxiliaryDrawing } from '../src/drawings/auxiliary-commands';
import { createDrawing, emptyDocument, stepHistory } from '../src/drawings/model';
import type { AuxiliaryDrawingCommand } from '../src/drawings/auxiliary-commands';

const points = [{time:100,price:10},{time:200,price:20}];
test('auxiliary command appends against latest document and shares undo history', () => {
  const a = createDrawing('trend-line',points);
  const before = {...emptyDocument,lines:[a]};
  const b = appendAuxiliaryDrawing(before,{tool:'rectangle',points})!;
  const c = appendAuxiliaryDrawing(b,{tool:'horizontal-line',points:[points[0]]})!;
  expect(c.lines.length).toBe(3);
  expect(c.lines[0]).toBe(a);
  expect(c.lines[1].points).toEqual(points);
  expect(new Set(c.lines.map(x=>x.id)).size).toBe(3);
  expect(stepHistory(c,'undo').lines).toEqual(b.lines);
  expect(stepHistory(stepHistory(c,'undo'),'redo').lines).toEqual(c.lines);
  expect(before.lines).toEqual([a]);
});
test('invalid anchors and unsupported financial tools cannot modify the document', () => {
  for (const command of [
    {tool:'rectangle',points:[points[0],points[0]]},
    {tool:'trend-line',points:[points[0]]},
    {tool:'vertical-line',points:[{time:NaN,price:1}]},
    {tool:'info-line',points},
    {tool:'long-position',points},
  ]) expect(appendAuxiliaryDrawing(emptyDocument,command as AuxiliaryDrawingCommand)).toBeUndefined();
});
