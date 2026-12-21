import { expect, test } from 'bun:test';
import { appendAuxiliaryDrawing, applyAuxiliaryEdit } from '../src/drawings/auxiliary-commands';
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

test('move, delete and shared undo/redo preserve IDs and unrelated drawings', () => {
  const a=createDrawing('trend-line',points), b=createDrawing('rectangle',points);
  const original={...emptyDocument,lines:[a,b]};
  const moved=applyAuxiliaryEdit(original,{kind:'move',expected:a,points:[{time:110,price:11},points[1]]})!;
  expect(moved.lines[0].id).toBe(a.id);
  expect(moved.lines[1]).toBe(b);
  expect(applyAuxiliaryEdit(moved,{kind:'delete',expected:a})).toBeUndefined();
  const removed=applyAuxiliaryEdit(moved,{kind:'delete',expected:moved.lines[0]})!;
  expect(removed.lines).toEqual([b]);
  const undone=applyAuxiliaryEdit(removed,{kind:'undo'})!;
  expect(undone.lines).toEqual(moved.lines);
  expect(applyAuxiliaryEdit(undone,{kind:'redo'})!.lines).toEqual([b]);
});
test('locked, alert and financial history cannot be changed by auxiliary edit', () => {
  const locked={...createDrawing('trend-line',points),locked:true};
  const finance=createDrawing('info-line',points);
  const ordinary=createDrawing('trend-line',points);
  const base={...emptyDocument,lines:[locked,finance,ordinary]};
  expect(applyAuxiliaryEdit(base,{kind:'delete',expected:locked})).toBeUndefined();
  expect(applyAuxiliaryEdit(base,{kind:'delete',expected:finance})).toBeUndefined();
  const unsafe={...base,undo:[[locked,ordinary]]};
  expect(applyAuxiliaryEdit(unsafe,{kind:'undo'})).toBeUndefined();
  const safe=applyAuxiliaryEdit(base,{kind:'delete',expected:ordinary})!;
  expect(applyAuxiliaryEdit(safe,{kind:'undo'})!.lines).toEqual(base.lines);
});
