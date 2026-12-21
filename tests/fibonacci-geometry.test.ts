import { expect, test } from 'bun:test';
import { createDrawing } from '../src/drawings/model';
import { defaultFibonacciOptions, fibonacciLevels } from '../src/drawings/fibonacci';
import { projectShape } from '../src/drawings/shapes';
import type { Transform } from '../src/drawings/shapes';
import { validAnchors } from '../src/drawings/placement';

const a={time:20,price:100},b={time:60,price:140},c={time:40,price:160};
const transform={size:{width:390,height:300},point:(p:typeof a)=>({x:p.time,y:250-p.price}),unproject:(p:{x:number;y:number})=>({time:p.x,price:250-p.y}),formatPriceLabel:(p:number)=>String(p)} as unknown as Transform;
const options={...defaultFibonacciOptions,showTrend:false};
test('time zones use Fibonacci bar spacing, including reversed anchors and custom visibility',()=>{
  const d={...createDrawing('fib-time-zones',[a,b]),levels:[0,1,2,3,5],fibonacci:{...options,styles:[{ratio:2,visible:false,opacity:1}]}};
  expect(fibonacciLevels(createDrawing('fib-time-zones',[a,b]))).toContain(89);
  const o=projectShape(d,transform)!.overlay!;
  expect(o.strokes.map(s=>s[0].x)).toEqual([20,60,140,220]);
  expect(o.labels.map(l=>l.text)).toEqual(['0','1','3','5']);
  expect(projectShape({...d,points:[b,a]},transform)!.overlay!.strokes.map(s=>s[0].x)).toEqual([60,20]);
});
test('fan rays interpolate price at the second anchor time and extend in anchor direction',()=>{
  const d={...createDrawing('fib-fan',[a,b]),levels:[0.5,1],fibonacci:options};
  expect(projectShape(d,transform)!.overlay!.strokes).toEqual([[{x:20,y:150},{x:60,y:130}],[{x:20,y:150},{x:60,y:110}]]);
  const extended=projectShape({...d,fibonacci:{...options,extendRight:true}},transform)!.overlay!;
  expect(extended.strokes[0][1].x).toBe(390);
  expect(validAnchors('fib-fan',[a,{...b,price:a.price}],transform)).toBe(false);
});
test('Fibonacci channel uses parallel levels with 0 on baseline and 1 through third point',()=>{
  const d={...createDrawing('fib-channel',[a,b,c]),levels:[0,0.5,1],fibonacci:{...options,fillOpacity:0.2}};
  const o=projectShape(d,transform)!.overlay!;
  expect(o.strokes).toEqual([[{x:20,y:150},{x:60,y:110}],[{x:20,y:130},{x:60,y:90}],[{x:20,y:110},{x:60,y:70}]]);
  expect(o.fills).toHaveLength(2);
  expect(validAnchors('fib-channel',[a,b,{time:40,price:120}],transform)).toBe(false);
});
