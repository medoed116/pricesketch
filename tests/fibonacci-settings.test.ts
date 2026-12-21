import { expect, test } from 'bun:test';
import { createDrawing, editDocument, emptyDocument, normaliseDrawingDocument, stepHistory } from '../src/drawings/model';
import { defaultFibonacciOptions, fibonacciLevels, normaliseFibonacciLevels, parseLevels } from '../src/drawings/fibonacci';

test('Уровни Фибоначчи сохраняются отдельно и поддерживают старые рисунки', () => {
  const points = [{ time: 1, price: 1 }, { time: 2, price: 2 }];
  const correction = createDrawing('fib-retracement', points);
  const extension = createDrawing('fib-extension', [...points, { time: 3, price: 1 }]);
  expect(fibonacciLevels(correction)).toContain(5.618);
  expect(fibonacciLevels(extension)).toContain(5.618);
  expect(fibonacciLevels({ ...correction, levels: [-0.5, 0, 3.14] })).toEqual([-0.5, 0, 3.14]);
  expect(fibonacciLevels(extension)).toContain(0.618);
});

test('Разбор пользовательских уровней проверяет ввод и убирает повторы', () => {
  expect(parseLevels('1,618\n-0.5;1.618\n0')).toEqual([-0.5, 0, 1.618]);
  expect(parseLevels('1\nошибка')).toBeUndefined();
  expect(parseLevels('')).toBeUndefined();
  expect(parseLevels('Infinity')).toBeUndefined();
});

import { editingActions } from '../src/drawings/editing-actions';
import { validDrawingDocument } from '../src/storage/backup';
import type { Drawing } from '../src/drawings/model';

test('level actions reject invalid values, deduplicate, preserve styles and ignore unchanged lists',()=>{
 const d={...createDrawing('fib-retracement',[{time:1,price:2},{time:2,price:3}]),levels:[0,1],
   fibonacci:{...defaultFibonacciOptions,styles:[{ratio:1,visible:false,opacity:0.5}]}};
 let line:Drawing=d;
 let writes=0;
 const actions=editingActions(()=>line,()=>[line],value=>{line=value;writes++;},()=>{},()=>{},()=>{},()=>undefined,()=>{});
 for(const invalid of [[],[NaN],[Infinity],[1001],Array(101).fill(1)]) actions.levels(invalid);
 actions.levels([1,0,1]);
 expect(writes).toBe(0);
 actions.levels([2,1,0,2]);
 expect(line.levels).toEqual([0,1,2]);
 expect(line.fibonacci).toEqual(d.fibonacci);
 expect(writes).toBe(1);
 line={...line,locked:true};
 actions.levels([0.5]);
 expect(writes).toBe(1);
 expect(normaliseFibonacciLevels(['1'])).toBeUndefined();
});

test('all eight Fibonacci tools survive JSON backup validation with styles, coordinates and undo/redo',()=>{
 const a={time:100,price:100},b={time:200,price:140},c={time:300,price:130};
 const types=['fib-retracement','fib-extension','fib-channel','fib-time-zones','fib-fan','fib-trend-time','fib-circles','fib-arcs'] as const;
 const original=types.map(type=>createDrawing(type,['fib-extension','fib-channel','fib-trend-time'].includes(type)?[a,b,c]:[a,b]));
 const styled=original.map(line=>({...line,levels:[0.5,1,1.618],fibonacci:{...defaultFibonacciOptions,reverse:true,showPrices:false,
   fillOpacity:0.25,styles:[{ratio:0.5,visible:false,opacity:1},{ratio:1,visible:true,color:'#123456',opacity:0.35}]}}));
 const before=editDocument(editDocument(emptyDocument,original),styled);
 const undone=stepHistory(before,'undo');
 const parsed:unknown=JSON.parse(JSON.stringify(undone));
 expect(validDrawingDocument(parsed)).toBe(true);
 if(!validDrawingDocument(parsed)) throw Error('invalid document');
 const restored=normaliseDrawingDocument(parsed);
 expect(restored).toEqual(undone);
 expect(stepHistory(restored,'redo').lines).toEqual(styled);
 expect(validDrawingDocument({...restored,lines:[{...styled[0],levels:[1001]}]})).toBe(false);
 expect(validDrawingDocument({...restored,redo:[[ {...styled[0],fibonacci:{...defaultFibonacciOptions,fillOpacity:2}} ]]})).toBe(false);
 // Legacy duplicate lists remain readable; the editor deduplicates the displayed rows.
 expect(validDrawingDocument({...restored,lines:[{...styled[0],levels:[1,1]}]})).toBe(true);
});
