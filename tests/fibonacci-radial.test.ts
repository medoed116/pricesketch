import { expect,test } from 'bun:test';
import { createDrawing } from '../src/drawings/model';
import { defaultFibonacciOptions } from '../src/drawings/fibonacci';
import { projectShape } from '../src/drawings/shapes';
import type { Transform } from '../src/drawings/shapes';
import { validAnchors } from '../src/drawings/placement';
import { radialPixel, radialSegments } from '../src/drawings/fibonacci-radial';
const a={time:100,price:100},b={time:140,price:130},c={time:180,price:110};
const t={size:{width:400,height:400},point:(p:typeof a)=>({x:p.time,y:300-p.price}),formatPriceLabel:String} as unknown as Transform;
const opt={...defaultFibonacciOptions,showTrend:false};
test('trend-based time projects signed bar spacing from third anchor',()=>{
 const d={...createDrawing('fib-trend-time',[a,b,c]),levels:[0,0.5,1,2],fibonacci:opt};
 expect(projectShape(d,t)!.overlay!.strokes.map(s=>s[0].x)).toEqual([180,200,220,260]);
 expect(projectShape({...d,fibonacci:{...opt,reverse:true}},t)!.overlay!.strokes.map(s=>s[0].x)).toEqual([180,160,140,100]);
 expect(validAnchors('fib-trend-time',[a,{...b,time:a.time},c],t)).toBe(false);
});
test('circles retain projected semiaxes, reference and closed contour',()=>{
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

test('zoom and pan preserve the reference and affine contour in continuous chart space',()=>{
 for(const kind of ['fib-circles','fib-arcs'] as const) for(const reverse of [false,true]) {
  const d={...createDrawing(kind,[a,b]),levels:[1],fibonacci:{...opt,reverse}};
  for(const [sx,sy,ox,oy] of [[0.4,2,100,350],[3,0.5,5,200],[1.5,1.3,40,310]]) {
   const point=(p:typeof a)=>({x:ox+sx*p.time,y:oy-sy*p.price});
   const result=projectShape(d,{...t,size:{width:1200,height:900},point})!;
   expect(result.anchors).toEqual([point(a),point(b)]);
   const center=point(kind==='fib-arcs'?b:a), ref=point(kind==='fib-arcs'?a:b);
   for(const p of result.overlay!.strokes[0]) {
    expect(((p.x-center.x)/(ref.x-center.x))**2+((p.y-center.y)/(ref.y-center.y))**2).toBeCloseTo(2,8);
   }
   const label=result.overlay!.labels[0].point;
   expect(label.x).toBeCloseTo(kind==='fib-arcs'&&reverse?2*center.x-ref.x:ref.x);
   expect(label.y).toBeCloseTo(kind==='fib-arcs'&&reverse?2*center.y-ref.y:ref.y);
   expect(result.drawing.points).toEqual([a,b]);
  }
 }
});
test('compressed or irregular candle axis affects anchors only, not intermediate contour samples',()=>{
 for(const kind of ['fib-circles','fib-arcs'] as const) {
  const d={...createDrawing(kind,[a,b]),levels:[1],fibonacci:opt};
  const calls:typeof a[]=[];
  const point=(p:typeof a)=>{
   calls.push(p);
   // A deliberately discontinuous synthetic mapping exposes any attempt
   // to project intermediate market samples through the bar grid.
   return {x:p.time<120?p.time:2*p.time-120,y:500-2*Math.sqrt(p.price)};
  };
  const result=projectShape(d,{...t,point,size:{width:800,height:800}})!;
  expect(calls).toEqual([a,b]);
  const [p,q]=result.anchors;
  const center=kind==='fib-arcs'?q:p,ref=kind==='fib-arcs'?p:q;
  const stroke=result.overlay!.strokes[0];
  const start=kind==='fib-arcs'?-Math.PI/2:0, sweep=kind==='fib-arcs'?Math.PI:2*Math.PI;
  for(let i=0;i<stroke.length;i++) {
   const expected=radialPixel(center,ref,1,start+sweep*i/(stroke.length-1));
   expect(stroke[i].x).toBeCloseTo(expected.x,8);
   expect(stroke[i].y).toBeCloseTo(expected.y,8);
  }
 }
});
test('radial sampling grows with zoom and remains bounded',()=>{
 for(const arc of [true,false]) {
  expect(radialSegments(10000,arc)).toBeGreaterThan(radialSegments(10,arc));
  expect(radialSegments(1e12,arc)).toBeLessThanOrEqual(arc?1024:2048);
  expect(radialSegments(10000,arc)%4).toBe(0);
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
test('unprojectable anchor rejects the drawing; intermediate points need no market projection',()=>{
 const d={...createDrawing('fib-circles',[a,b]),levels:[1],fibonacci:opt};
 expect(projectShape(d,{...t,point:p=>p.time===a.time?undefined:t.point(p)})).toBeUndefined();
 const result=projectShape(d,{...t,point:p=>p.time===a.time||p.time===b.time?t.point(p):undefined})!;
 expect(result.overlay!.strokes).toHaveLength(1);
 expect(result.overlay!.strokes[0][0]).toEqual(result.overlay!.strokes[0].at(-1));
});
test('circle and arc preserve level styles and suppress invisible levels',()=>{
 for(const kind of ['fib-circles','fib-arcs'] as const) {
  const d={...createDrawing(kind,[a,b]),levels:[1,2],fibonacci:{...opt,styles:[{ratio:1,visible:true,color:'#123456',opacity:0.4},{ratio:2,visible:false,opacity:1}]}};
  const result=projectShape(d,t)!.overlay!;
  expect(result.strokes).toHaveLength(1);
  expect(result.strokeStyles?.[0]).toEqual({color:'#123456',opacity:0.4});
 }
});
