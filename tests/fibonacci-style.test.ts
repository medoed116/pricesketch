import { expect, test } from 'bun:test';
import { createDrawing, editDocument, emptyDocument, stepHistory } from '../src/drawings/model';
import { defaultFibonacciOptions, fibonacciPrice, validFibonacciOptions } from '../src/drawings/fibonacci';
import { projectShape } from '../src/drawings/shapes';
import type { Transform } from '../src/drawings/shapes';

const points = [{time:10,price:100},{time:50,price:200},{time:80,price:150}];
const fib = createDrawing('fib-retracement',points.slice(0,2));
const ext = createDrawing('fib-extension',points);
const opts = defaultFibonacciOptions;
const transform = {point:(p:typeof points[number])=>({x:p.time,y:300-p.price}),size:{width:390,height:600},formatPriceLabel:(p:number)=>String(p)} as unknown as Transform;
test('legacy formula and reverse retain expected endpoints for both tools',()=>{
  expect(fibonacciPrice(fib,0)).toBe(200);
  expect(fibonacciPrice(fib,1)).toBe(100);
  expect(fibonacciPrice({...fib,fibonacci:{...opts,reverse:true}},0)).toBe(100);
  expect(fibonacciPrice(ext,1.618)).toBeCloseTo(311.8);
  expect(fibonacciPrice({...ext,fibonacci:{...opts,reverse:true}},1)).toBe(50);
});
test('hidden levels absent; color, opacity, extension and fills project from enabled levels',()=>{
  const drawing = {...fib,levels:[0,0.5,1],fibonacci:{...opts,showTrend:false,extendLeft:true,extendRight:true,showPrices:false,percent:true,fillOpacity:0.25,styles:[
    {ratio:0,visible:true,color:'#ff0000',opacity:0.5},{ratio:0.5,visible:false,opacity:1},{ratio:1,visible:true,opacity:1}]}};
  const overlay = projectShape(drawing,transform)!.overlay!;
  expect(overlay.strokes).toEqual([[{x:0,y:100},{x:390,y:100}],[{x:0,y:200},{x:390,y:200}]]);
  expect(overlay.strokeStyles?.[0]).toEqual({color:'#ff0000',opacity:0.5});
  expect(overlay.labels.map(l=>l.text)).toEqual(['0%','100%']);
  expect(overlay.fills).toHaveLength(1);
  expect(overlay.fills[0].opacity).toBe(0.25);
  const original=editDocument(emptyDocument,[fib]);
  expect(stepHistory(editDocument(original,[drawing]),'undo').lines).toEqual([fib]);
});
test('style validation rejects malformed or duplicate entries',()=>{
  expect(validFibonacciOptions(opts)).toBe(true);
  for(const s of [{ratio:1,visible:true,opacity:2},{ratio:1,visible:true,opacity:1,color:'red'},{ratio:NaN,visible:true,opacity:1}])
    expect(validFibonacciOptions({...opts,styles:[s]})).toBe(false);
  const s={ratio:1,visible:true,opacity:1};
  expect(validFibonacciOptions({...opts,styles:[s,s]})).toBe(false);
});
