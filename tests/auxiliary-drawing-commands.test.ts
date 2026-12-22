import { expect, test } from 'bun:test';
import { appendAuxiliaryDrawing, applyAuxiliaryEdit, auxiliaryTools, auxiliaryPointCount, variableAuxiliaryAnchors, maxAuxiliaryStrokePoints } from '../src/drawings/auxiliary-commands';
import { createDrawing, emptyDocument, isAnnotation, stepHistory } from '../src/drawings/model';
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
test('invalid anchors and incomplete risk tools cannot modify the document', () => {
  for (const command of [
    {tool:'rectangle',points:[points[0],points[0]]},
    {tool:'trend-line',points:[points[0]]},
    {tool:'vertical-line',points:[{time:NaN,price:1}]},
    {tool:'info-line',points:[points[0]]},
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
  const finance={...createDrawing('info-line',points),positionLink:{positionId:'fixture',role:'active' as const,direction:'long' as const,lots:1,entryPrice:10,entryFeeAllocated:0}};
  const ordinary=createDrawing('trend-line',points);
  const base={...emptyDocument,lines:[locked,finance,ordinary]};
  expect(applyAuxiliaryEdit(base,{kind:'delete',expected:locked})).toBeUndefined();
  expect(applyAuxiliaryEdit(base,{kind:'delete',expected:finance})).toBeUndefined();
  const unsafe={...base,undo:[[locked,ordinary]]};
  expect(applyAuxiliaryEdit(unsafe,{kind:'undo'})).toBeUndefined();
  const safe=applyAuxiliaryEdit(base,{kind:'delete',expected:ordinary})!;
  expect(applyAuxiliaryEdit(safe,{kind:'undo'})!.lines).toEqual(base.lines);
});

test('all fixed-anchor tools use the existing point-count and validation rules', () => {
  const anchors=[{time:100,price:10},{time:200,price:30},{time:300,price:12},
    {time:400,price:35},{time:500,price:15},{time:600,price:40}];
  const keys=Object.keys(auxiliaryTools) as AuxiliaryDrawingCommand['tool'][];
  expect(keys.length).toBe(46);
  const fixed = keys.filter(tool=>!variableAuxiliaryAnchors(tool) && !isAnnotation(tool));
  expect(fixed.length).toBe(40);
  for(const tool of fixed) {
    const count=auxiliaryPointCount(tool);
    const selected=tool==='long-position'?[{time:100,price:20},{time:200,price:30},{time:300,price:10}]:
      tool==='short-position'?[{time:100,price:20},{time:200,price:10},{time:300,price:30}]:anchors.slice(0,count);
    const next=appendAuxiliaryDrawing(emptyDocument,{tool,points:selected});
    expect(next?.lines[0]?.type).toBe(tool);
    expect(next?.lines[0]?.points).toEqual(selected);
    expect(appendAuxiliaryDrawing(emptyDocument,{tool,points:selected.slice(0,-1)})).toBeUndefined();
    const moved=applyAuxiliaryEdit(next!,{kind:'move',expected:next!.lines[0],points:selected.map(p=>({time:p.time+1000,price:p.price+10}))});
    expect(moved?.lines[0]?.id).toBe(next!.lines[0].id);
    expect(applyAuxiliaryEdit(moved!,{kind:'delete',expected:moved!.lines[0]})?.lines).toEqual([]);
  }
});
test('wave anchors must advance in time and radial Fibonacci must have nonzero axes', () => {
  expect(appendAuxiliaryDrawing(emptyDocument,{tool:'elliott-correction',points:[{time:1,price:10},{time:3,price:20},{time:2,price:10},{time:4,price:30}]})).toBeUndefined();
  expect(appendAuxiliaryDrawing(emptyDocument,{tool:'fib-circles',points:[{time:1,price:10},{time:2,price:10}]})).toBeUndefined();
});

test('variable-anchor tools preserve all points and reject incomplete, duplicate or excessive strokes', () => {
  const sample = [...points,{time:300,price:12},{time:350,price:22}];
  for (const tool of ['path','brush'] as const) {
    const next = appendAuxiliaryDrawing(emptyDocument,{tool,points:sample})!;
    expect(next.lines[0].points).toEqual(sample);
    expect(stepHistory(next,'undo').lines).toEqual([]);
    expect(appendAuxiliaryDrawing(emptyDocument,{tool,points:sample.slice(0,1)})).toBeUndefined();
    expect(appendAuxiliaryDrawing(emptyDocument,{tool,points:[sample[0],sample[0]]})).toBeUndefined();
    expect(appendAuxiliaryDrawing(emptyDocument,{tool,points:Array.from({length:maxAuxiliaryStrokePoints+1},(_,i)=>({time:i,price:i}))})).toBeUndefined();
  }
});
test('annotations are validated and edited with identity and stale-command protection', () => {
  for(const tool of ['text','text-note','price-note','comment'] as const) {
    const command={tool,points:[points[0]]};
    const initial=appendAuxiliaryDrawing(emptyDocument,{...command,text:'  Тест  '})!;
    expect(initial.lines[0]).toMatchObject({type:tool,text:'Тест'});
    const changed=applyAuxiliaryEdit(initial,{kind:'text',expected:initial.lines[0],text:'Новый текст'})!;
    expect(changed.lines[0]).toMatchObject({id:initial.lines[0].id,text:'Новый текст'});
    expect(applyAuxiliaryEdit(changed,{kind:'text',expected:initial.lines[0],text:'Устарело'})).toBeUndefined();
    expect(applyAuxiliaryEdit(changed,{kind:'undo'})?.lines).toEqual(initial.lines);
    expect(appendAuxiliaryDrawing(emptyDocument,{...command,text:'x'.repeat(161)})).toBeUndefined();
    if(tool!=='price-note')expect(appendAuxiliaryDrawing(emptyDocument,command)).toBeUndefined();
    else expect(appendAuxiliaryDrawing(emptyDocument,command)?.lines[0]).toMatchObject({text:''});
  }
});

test('auxiliary style is atomic and preserves coordinates, identity and specialized fields',()=>{
  const line={...createDrawing('fib-retracement',points),levels:[0,.5,1],label:'old'};
  const before={...emptyDocument,lines:[line]};
  const style={color:'#123456',width:3,dash:'dashed'} as const;
  const after=applyAuxiliaryEdit(before,{kind:'style',expected:line,style,label:'  new  '})!;
  expect(after.lines[0]).toEqual({...line,style,label:'new'});
  expect(applyAuxiliaryEdit(after,{kind:'undo'})?.lines).toEqual(before.lines);
  expect(applyAuxiliaryEdit(after,{kind:'style',expected:line,style,label:'stale'})).toBeUndefined();
  expect(applyAuxiliaryEdit(before,{kind:'style',expected:line,style:{...style,width:99},label:''})).toBeUndefined();
  expect(applyAuxiliaryEdit(before,{kind:'style',expected:line,style:{...style,color:'red'},label:''})).toBeUndefined();
  const locked={...line,locked:true};
  expect(applyAuxiliaryEdit({...before,lines:[locked]},{kind:'style',expected:locked,style,label:''})).toBeUndefined();
  const finance={...createDrawing('info-line',points),positionLink:{positionId:'fixture',role:'active' as const,direction:'long' as const,lots:1,entryPrice:10,entryFeeAllocated:0}};
  expect(applyAuxiliaryEdit({...before,lines:[finance]},{kind:'style',expected:finance,style,label:''})).toBeUndefined();
});

test('advanced auxiliary settings preserve identity and reject invalid tool-specific edits',()=>{
  const fib=createDrawing('fib-retracement',points);
  const base={...emptyDocument,lines:[fib]};
  const levels=applyAuxiliaryEdit(base,{kind:'levels',expected:fib,levels:[1,.5,0,.5]})!;
  expect(levels.lines[0]).toMatchObject({id:fib.id,points:fib.points,levels:[0,.5,1]});
  expect(applyAuxiliaryEdit(base,{kind:'levels',expected:fib,levels:[NaN]})).toBeUndefined();
  const appearance=applyAuxiliaryEdit(levels,{kind:'appearance',expected:levels.lines[0],appearance:{frames:['5m'],fontSize:14}})!;
  expect(appearance.lines[0]).toMatchObject({levels:[0,.5,1],appearance:{frames:['5m'],fontSize:14}});
  expect(applyAuxiliaryEdit(levels,{kind:'appearance',expected:levels.lines[0],appearance:{frames:[]}})).toBeUndefined();
  expect(applyAuxiliaryEdit(base,{kind:'wave',expected:fib,degree:2,connectingLines:false})).toBeUndefined();
  const wave=createDrawing('elliott-correction',[...points,{time:300,price:15},{time:400,price:21}]);
  const waved=applyAuxiliaryEdit({...emptyDocument,lines:[wave]},{kind:'wave',expected:wave,degree:6,connectingLines:false})!;
  expect(waved.lines[0]).toMatchObject({id:wave.id,degree:6,connectingLines:false});
  expect(applyAuxiliaryEdit({...emptyDocument,lines:[wave]},{kind:'wave',expected:wave,degree:99,connectingLines:true})).toBeUndefined();
});
test('locking and unlocking are reversible but locked objects cannot be changed or deleted',()=>{
  const line=createDrawing('trend-line',points);
  const base={...emptyDocument,lines:[line]};
  const locked=applyAuxiliaryEdit(base,{kind:'lock',expected:line,locked:true})!;
  const l=locked.lines[0];
  expect(l.locked).toBe(true);
  expect(applyAuxiliaryEdit(locked,{kind:'move',expected:l,points:[points[0],{time:300,price:50}]})).toBeUndefined();
  expect(applyAuxiliaryEdit(locked,{kind:'delete',expected:l})).toBeUndefined();
  expect(applyAuxiliaryEdit(locked,{kind:'undo'})?.lines).toEqual(base.lines);
  expect(applyAuxiliaryEdit(locked,{kind:'lock',expected:l,locked:false})?.lines).toEqual(base.lines);
  expect(applyAuxiliaryEdit({...locked,undo:[[]]},{kind:'undo'})).toBeUndefined();
  expect(applyAuxiliaryEdit({...locked,undo:[[ {...l,points:[points[0],{time:300,price:50}]} ]]},{kind:'undo'})).toBeUndefined();
});

test('unlinked financial drawing tools never acquire portfolio metadata',()=>{
  const next=appendAuxiliaryDrawing(emptyDocument,{tool:'info-line',points})!;
  expect(next.lines[0].type).toBe('info-line');
  expect('positionLink' in next.lines[0]&&next.lines[0].positionLink).toBeFalsy();
  expect(applyAuxiliaryEdit(next,{kind:'delete',expected:next.lines[0]})?.lines).toEqual([]);
  const owned={...createDrawing('info-line',points),positionLink:{positionId:'fixture',role:'active' as const,direction:'long' as const,lots:1,entryPrice:10,entryFeeAllocated:0}};
  const doc={...emptyDocument,lines:[owned]};
  expect(applyAuxiliaryEdit(doc,{kind:'delete',expected:owned})).toBeUndefined();
  expect(applyAuxiliaryEdit(doc,{kind:'move',expected:owned,points:[points[0],{time:300,price:30}]})).toBeUndefined();
  expect(applyAuxiliaryEdit({...doc,undo:[[]]},{kind:'undo'})).toBeUndefined();
});
