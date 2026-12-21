import { fibonacciLevels, fibonacciOptions } from './fibonacci';
import type { Drawing } from './model';
import type { Pixel } from './geometry';
import type { Overlay } from './measurements';
import type { Transform } from './shapes';

/** Smooth radial geometry in continuous projected chart coordinates.
 * Only anchors go through the compressed candle-time axis. A reference
 * lies on the 1.0 contour at phase zero; independent zoom scales its axes.
 */
export function radialPixel(center: Pixel, reference: Pixel, ratio: number, phase: number): Pixel {
  const dx=reference.x-center.x, dy=reference.y-center.y;
  const cos=Math.cos(phase), sin=Math.sin(phase);
  return {x:center.x+ratio*dx*(cos-sin),y:center.y+ratio*dy*(cos+sin)};
}

/** Bound the chord error to roughly 0.25 CSS px, with a hard mobile budget. */
export function radialSegments(radius: number, arc: boolean): number {
  const sweep=arc?Math.PI:2*Math.PI;
  const angle=2*Math.acos(Math.max(-1,1-0.25/Math.max(radius,0.25)));
  const minimum=arc?64:128, maximum=arc?1024:2048;
  // Multiples of four retain the arc midpoint and cardinal sample phases.
  return Math.min(maximum,Math.max(minimum,4*Math.ceil(sweep/angle/4)));
}

export function radialFibonacciOverlay(drawing: Drawing, points: readonly Pixel[], transform: Transform): Overlay | undefined {
  const [a,b]=points, [first,second]=drawing.points;
  if (!a||!b||!first||!second||!points.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y))) return;
  const arc=drawing.type==='fib-arcs';
  if (!arc&&drawing.type!=='fib-circles') return;
  if (first.time===second.time||first.price===second.price) return;
  const center=arc?b:a, reference=arc?a:b;
  const dx=reference.x-center.x, dy=reference.y-center.y;
  if (!Number.isFinite(dx)||!Number.isFinite(dy)) return;
  const options=fibonacciOptions(drawing), styles=new Map(options.styles.map(s=>[s.ratio,s]));
  const phase=arc&&options.reverse?Math.PI:0;
  const sweep=arc?Math.PI:2*Math.PI;
  const start=arc?phase-Math.PI/2:phase;
  const overlay:Overlay={strokes:[],fills:[],labels:[]};
  if (options.showTrend) overlay.strokes.push([a,b]);
  const format=new Intl.NumberFormat('ru-RU',{maximumSignificantDigits:8});
  const {width,height}=transform.size;
  for(const ratio of [...new Set(fibonacciLevels(drawing))].sort((a,b)=>a-b)) {
    if (!Number.isFinite(ratio)||ratio<=0||ratio>1000) continue;
    const style=styles.get(ratio); if (style&&!style.visible) continue;
    const rx=Math.SQRT2*Math.abs(dx)*ratio, ry=Math.SQRT2*Math.abs(dy)*ratio;
    if (!Number.isFinite(rx)||!Number.isFinite(ry)) continue;
    if (center.x+rx<0||center.x-rx>width||center.y+ry<0||center.y-ry>height) continue;
    const at=(theta:number)=>radialPixel(center,reference,ratio,theta);
    const n=radialSegments(Math.max(rx,ry),arc);
    const stroke=Array.from({length:n+1},(_,i)=>at(start+sweep*i/n));
    if (!arc) stroke[n]=stroke[0];
    if (!stroke.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y))) continue;
    if (stroke.every(p=>p.x<0)||stroke.every(p=>p.x>width)||stroke.every(p=>p.y<0)||stroke.every(p=>p.y>height)) continue;
    if (style) (overlay.strokeStyles??={})[overlay.strokes.length]={color:style.color,opacity:style.opacity};
    overlay.strokes.push(stroke);
    if (options.showRatios) overlay.labels.push({point:at(phase),text:format.format(options.percent?ratio*100:ratio)+(options.percent?'%':''),anchor:'center',color:style?.color});
  }
  return overlay;
}
