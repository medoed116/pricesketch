import { fibonacciLevels, fibonacciOptions } from './fibonacci';
import type { Drawing } from './model';
import type { Pixel } from './geometry';
import type { Overlay } from './measurements';

/** Screen-space circle metric: anchored center/reference, not a price-time fixed ellipse. */
export function radialFibonacciOverlay(drawing: Drawing, points: readonly Pixel[], size: {width:number;height:number}): Overlay | undefined {
  const [a,b]=points;
  if (!a||!b||!points.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y))) return;
  const arc=drawing.type==='fib-arcs';
  if (!arc&&drawing.type!=='fib-circles') return;
  const center=arc?b:a, reference=arc?a:b;
  const dx=reference.x-center.x,dy=reference.y-center.y;
  const radius=Math.hypot(dx,dy);
  if (!Number.isFinite(radius)||radius<=0.01) return;
  const options=fibonacciOptions(drawing), styles=new Map(options.styles.map(s=>[s.ratio,s]));
  const angle=Math.atan2(dy,dx)+(arc&&options.reverse?Math.PI:0);
  const overlay:Overlay={strokes:[],fills:[],labels:[]};
  if (options.showTrend) overlay.strokes.push([a,b]);
  const far=Math.max(...[[0,0],[size.width,0],[size.width,size.height],[0,size.height]].map(([x,y])=>Math.hypot(x-center.x,y-center.y)));
  const near=Math.hypot(Math.max(0,-center.x,center.x-size.width),Math.max(0,-center.y,center.y-size.height));
  const format=new Intl.NumberFormat('ru-RU',{maximumSignificantDigits:8});
  for(const ratio of [...new Set(fibonacciLevels(drawing))].sort((a,b)=>a-b)) {
    if (!Number.isFinite(ratio)||ratio<=0||ratio>1000) continue;
    const style=styles.get(ratio); if (style&&!style.visible) continue;
    const r=radius*ratio;
    if (!Number.isFinite(r)||r<near||r>far) continue;
    const sweep=arc?Math.PI:2*Math.PI, start=arc?angle-Math.PI/2:angle;
    const n=Math.min(384,Math.max(32,Math.ceil(sweep*Math.sqrt(r/4))));
    const at=(theta:number)=>({x:center.x+r*Math.cos(theta),y:center.y+r*Math.sin(theta)});
    const stroke=Array.from({length:n+1},(_,i)=>at(start+sweep*i/n));
    if (!arc) stroke[stroke.length-1]=stroke[0];
    if (style) (overlay.strokeStyles??={})[overlay.strokes.length]={color:style.color,opacity:style.opacity};
    overlay.strokes.push(stroke);
    if (options.showRatios) overlay.labels.push({point:at(angle),text:format.format(options.percent?ratio*100:ratio)+(options.percent?'%':''),anchor:'center',color:style?.color});
  }
  return overlay;
}
