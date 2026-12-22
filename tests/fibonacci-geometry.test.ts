import { expect, test } from 'bun:test';
import { createDrawing } from '../src/drawings/model';
import { defaultFibonacciOptions, fibonacciLevels } from '../src/drawings/fibonacci';
import { projectShape, translateDrawing } from '../src/drawings/shapes';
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

test('fan, channel and time periods survive subpixel zoom without changing level count',()=>{
  const tiny={...transform,point:(p:typeof a)=>({x:100+p.time*1e-6,y:100-p.price*1e-6})};
  for(const kind of ['fib-fan','fib-channel','fib-time-zones','fib-trend-time'] as const) {
    const anchors=kind==='fib-channel'||kind==='fib-trend-time'?[a,b,c]:[a,b];
    const d={...createDrawing(kind,anchors),levels:[0.5,1],fibonacci:options};
    expect(validAnchors(kind,anchors,tiny)).toBe(true);
    const normal=projectShape(d,transform)!.overlay!;
    const zoomed=projectShape(d,tiny)!.overlay!;
    expect(zoomed.strokes).toHaveLength(normal.strokes.length);
    expect(zoomed.labels).toHaveLength(normal.labels.length);
    for(let j=0;j<normal.strokes.length;j++) for(let k=0;k<normal.strokes[j].length;k++) {
      const p=normal.strokes[j][k],q=zoomed.strokes[j][k];
      expect((q.x-100)/1e-6).toBeCloseTo(p.x,5);
      if(kind==='fib-fan'||kind==='fib-channel') expect((100-q.y)/1e-6).toBeCloseTo(250-p.y,5);
    }
  }
  expect(validAnchors('fib-channel',[a,b,{time:40,price:120}],tiny)).toBe(false);
});
test('Fibonacci full drag is atomic and cannot collapse anchors',()=>{
  for(const kind of ['fib-retracement','fib-extension','fib-time-zones','fib-trend-time','fib-fan','fib-channel','fib-circles','fib-arcs'] as const) {
    const anchors=kind==='fib-extension'||kind==='fib-channel'||kind==='fib-trend-time'?[a,b,c]:[a,b];
    const d=createDrawing(kind,anchors);
    const shape=projectShape(d,transform)!;
    expect(shape).toBeDefined();
    expect(translateDrawing({shape},{...transform,unproject:()=>a},1,1)).toBe(d);
    const incomplete={...transform,unproject:(p:{x:number;y:number})=>p.x>50?undefined:transform.unproject(p,'off')};
    expect(translateDrawing({shape},incomplete,1,1)).toBe(d);
    const moved=translateDrawing({shape},transform,1,1);
    expect(moved.points).toEqual(anchors.map(p=>({time:p.time+1,price:p.price-1})));
  }
});
