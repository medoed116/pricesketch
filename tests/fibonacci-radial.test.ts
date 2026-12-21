import { expect,test } from 'bun:test';
import { createDrawing } from '../src/drawings/model';
import { defaultFibonacciOptions } from '../src/drawings/fibonacci';
import { projectShape } from '../src/drawings/shapes';
import type { Transform } from '../src/drawings/shapes';
import { validAnchors } from '../src/drawings/placement';
const a={time:100,price:100},b={time:140,price:130},c={time:180,price:110};
const t={size:{width:400,height:400},point:(p:typeof a)=>({x:p.time,y:300-p.price}),formatPriceLabel:String} as unknown as Transform;
const opt={...defaultFibonacciOptions,showTrend:false};
test('trend-based time projects signed bar spacing from third anchor',()=>{
 const d={...createDrawing('fib-trend-time',[a,b,c]),levels:[0,0.5,1,2],fibonacci:opt};
 expect(projectShape(d,t)!.overlay!.strokes.map(s=>s[0].x)).toEqual([180,200,220,260]);
 expect(projectShape({...d,fibonacci:{...opt,reverse:true}},t)!.overlay!.strokes.map(s=>s[0].x)).toEqual([180,160,140,100]);
 expect(validAnchors('fib-trend-time',[a,{...b,time:a.time},c],t)).toBe(false);
});
test('circles retain exact screen radius, reference and closed contour',()=>{
 const d={...createDrawing('fib-circles',[a,b]),levels:[0.5,1,2],fibonacci:{...opt,styles:[{ratio:2,visible:false,opacity:1}]}};
 const o=projectShape(d,t)!.overlay!;
 expect(o.strokes).toHaveLength(2);
 expect(o.strokes[1][0].x).toBeCloseTo(140);
 expect(o.strokes[1][0].y).toBeCloseTo(170);
 for (const p of o.strokes[1]) expect(Math.hypot(p.x-100,p.y-200)).toBeCloseTo(50,8);
 expect(o.strokes[1].at(-1)).toEqual(o.strokes[1][0]);
});
test('arcs centered at second anchor face first anchor and reverse to opposite half',()=>{
 const d={...createDrawing('fib-arcs',[a,b]),levels:[1],fibonacci:opt};
 const o=projectShape(d,t)!.overlay!;
 expect(o.labels[0].point.x).toBeCloseTo(100);
 expect(o.labels[0].point.y).toBeCloseTo(200);
 const reversed=projectShape({...d,fibonacci:{...opt,reverse:true}},t)!.overlay!;
 expect(reversed.labels[0].point.x).toBeCloseTo(180);
 expect(reversed.labels[0].point.y).toBeCloseTo(140);
 expect(o.strokes[0].at(-1)).not.toEqual(o.strokes[0][0]);
 expect(validAnchors('fib-arcs',[a,a],t)).toBe(false);
});
