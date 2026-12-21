import { expect,test } from 'bun:test';
import { createDrawing } from '../src/drawings/model';
import { defaultFibonacciOptions } from '../src/drawings/fibonacci';
import { projectShape } from '../src/drawings/shapes';
import type { Transform } from '../src/drawings/shapes';
import { validAnchors } from '../src/drawings/placement';
import { radialMarketPoint } from '../src/drawings/fibonacci-radial';
const a={time:100,price:100},b={time:140,price:130},c={time:180,price:110};
const t={size:{width:400,height:400},point:(p:typeof a)=>({x:p.time,y:300-p.price}),formatPriceLabel:String} as unknown as Transform;
const opt={...defaultFibonacciOptions,showTrend:false};
test('trend-based time projects signed bar spacing from third anchor',()=>{
 const d={...createDrawing('fib-trend-time',[a,b,c]),levels:[0,0.5,1,2],fibonacci:opt};
 expect(projectShape(d,t)!.overlay!.strokes.map(s=>s[0].x)).toEqual([180,200,220,260]);
 expect(projectShape({...d,fibonacci:{...opt,reverse:true}},t)!.overlay!.strokes.map(s=>s[0].x)).toEqual([180,160,140,100]);
 expect(validAnchors('fib-trend-time',[a,{...b,time:a.time},c],t)).toBe(false);
});
test('circles retain fixed market semiaxes, reference and closed contour',()=>{
 const d={...createDrawing('fib-circles',[a,b]),levels:[0.5,1,2],fibonacci:{...opt,styles:[{ratio:2,visible:false,opacity:1}]}};
 const o=projectShape(d,t)!.overlay!;
 expect(o.strokes).toHaveLength(2);
 expect(o.strokes[1][0].x).toBeCloseTo(140);
 expect(o.strokes[1][0].y).toBeCloseTo(170);
 for (const p of o.strokes[1]) expect(((p.x-100)/40)**2+((p.y-200)/30)**2).toBeCloseTo(2,8);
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

test('every sampled market point survives independent time and price zoom, pan and pane resize',()=>{
 for(const kind of ['fib-circles','fib-arcs'] as const) {
  for(const endpoint of [b,{time:140,price:70},{time:60,price:130},{time:60,price:70}]) {
   for(const reverse of [false,true]) {
    const d={...createDrawing(kind,[a,endpoint]),levels:[0.5,1,2],fibonacci:{...opt,reverse}};
    const baseline=projectShape(d,t)!.overlay!;
    for(const [sx,sy,ox,oy] of [[0.4,2,100,350],[3,0.5,5,200],[1.5,1.3,40,310]]) {
     const project=(p:typeof a)=>({x:ox+sx*p.time,y:oy-sy*p.price});
     const transformed={...t,size:{width:1200,height:900},point:project};
     const overlay=projectShape(d,transformed)!.overlay!;
     expect(overlay.strokes.length).toBe(baseline.strokes.length);
     for(let j=0;j<baseline.strokes.length;j++) {
      expect(overlay.strokes[j].length).toBe(baseline.strokes[j].length);
      for(let i=0;i<baseline.strokes[j].length;i++) {
       const p=baseline.strokes[j][i], q=overlay.strokes[j][i];
       expect((q.x-ox)/sx).toBeCloseTo(p.x,8);
       expect((oy-q.y)/sy).toBeCloseTo(300-p.y,8);
      }
     }
    }
   }
  }
 }
});
test('compressed time gaps do not distort the anchor-based radial contour; price projection is retained',()=>{
 const d={...createDrawing('fib-circles',[a,b]),levels:[1],fibonacci:opt};
 const project=(p:typeof a)=>({x:p.time<120?p.time:p.time*2-120,y:500-2*Math.sqrt(p.price)});
 const overlay=projectShape(d,{...t,point:project,size:{width:800,height:800}})!.overlay!;
 expect(overlay.strokes[0][0]).toEqual(project(b));
 for(let i=0;i<256;i++) {
  const expected=project(radialMarketPoint(a,b,1,2*Math.PI*i/256));
  const phase=2*Math.PI*i/256;
  expect(overlay.strokes[0][i].x).toBeCloseTo(project(a).x+(project(b).x-project(a).x)*(Math.cos(phase)-Math.sin(phase)),8);
  expect(overlay.strokes[0][i].y).toBeCloseTo(expected.y,8);
 }
});
test('radial anchors must differ in both market dimensions; validation is independent of zoom',()=>{
 for(const kind of ['fib-circles','fib-arcs'] as const) {
  for(const bad of [a,{time:a.time,price:b.price},{time:b.time,price:a.price}]) {
   expect(validAnchors(kind,[a,bad])).toBe(false);
   expect(projectShape(createDrawing(kind,[a,bad]),t)).toBeUndefined();
  }
  const tiny={...t,point:(p:typeof a)=>({x:p.time*1e-6,y:p.price*1e-6})};
  expect(validAnchors(kind,[a,b],tiny)).toBe(true);
 }
});
test('radial projection retains continuous runs without joining across undefined points',()=>{
 const d={...createDrawing('fib-circles',[a,b]),levels:[1],fibonacci:opt};
 const result=projectShape(d,{...t,point:p=>p.time<90?undefined:t.point(p)})!.overlay!;
 expect(result.strokes).toHaveLength(1);
 const stroke=result.strokes[0];
 expect(stroke.length).toBeGreaterThan(2);
 expect(stroke.every(p=>p.x>=90)).toBe(true);
 expect(stroke[0]).not.toEqual(stroke.at(-1));
 expect(result.labels).toHaveLength(1);
});
test('circle and arc preserve disjoint runs and level styles',()=>{
 for(const kind of ['fib-circles','fib-arcs'] as const) {
  const d={...createDrawing(kind,[a,b]),levels:[1],fibonacci:{...opt,styles:[{ratio:1,visible:true,color:'#123456',opacity:0.4}]}};
  const result=projectShape(d,{...t,point:p=>p.time>115&&p.time<125?undefined:t.point(p)})!.overlay!;
  expect(result.strokes.length).toBeGreaterThan(1);
  for(let i=0;i<result.strokes.length;i++) {
   const stroke=result.strokes[i];
   expect(stroke.length).toBeGreaterThan(1);
   expect(stroke.every(p=>p.x<=115)||stroke.every(p=>p.x>=125)).toBe(true);
   expect(result.strokeStyles?.[i]).toEqual({color:'#123456',opacity:0.4});
  }
 }
});

test('large radial contours increase sampling density within a bounded budget',()=>{
 const d={...createDrawing('fib-circles',[a,b]),levels:[1],fibonacci:opt};
 const large={...t,size:{width:200000,height:200000},point:(p:typeof a)=>({x:p.time*1000,y:200000-p.price*1000})};
 const stroke=projectShape(d,large)!.overlay!.strokes[0];
 expect(stroke.length).toBeGreaterThan(257);
 expect(stroke.length).toBeLessThanOrEqual(2049);
 expect(stroke[0]).toEqual(stroke.at(-1));
});
