import { fibonacciLevels, fibonacciOptions } from './fibonacci';
import type { Drawing, DrawingPoint } from './model';
import type { Pixel } from './geometry';
import type { Overlay } from './measurements';
import type { Transform } from './shapes';

/** A fixed ellipse in UTC seconds and linear price, independent of chart projection.
 * The reference is on the 1.0 contour at phase zero. A and B alone define
 * both semiaxes (sqrt(2) times their respective absolute differences).
 */
export function radialMarketPoint(center: DrawingPoint, reference: DrawingPoint, ratio: number, phase: number): DrawingPoint {
  const dt=reference.time-center.time, dp=reference.price-center.price;
  const cos=Math.cos(phase), sin=Math.sin(phase);
  return {time:center.time+ratio*dt*(cos-sin),price:center.price+ratio*dp*(cos+sin)};
}

export function radialFibonacciOverlay(drawing: Drawing, points: readonly Pixel[], transform: Transform): Overlay | undefined {
  const [a,b]=points, [first,second]=drawing.points;
  if (!a||!b||!first||!second||!points.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y))) return;
  const arc=drawing.type==='fib-arcs';
  if (!arc&&drawing.type!=='fib-circles') return;
  const center=arc?second:first, reference=arc?first:second;
  const dt=reference.time-center.time, dp=reference.price-center.price;
  if (!Number.isFinite(dt)||!Number.isFinite(dp)||dt===0||dp===0) return;
  const options=fibonacciOptions(drawing), styles=new Map(options.styles.map(s=>[s.ratio,s]));
  const phase=arc&&options.reverse?Math.PI:0;
  const overlay:Overlay={strokes:[],fills:[],labels:[]};
  if (options.showTrend) overlay.strokes.push([a,b]);
  const format=new Intl.NumberFormat('ru-RU',{maximumSignificantDigits:8});
  const {width,height}=transform.size;
  // Fixed market-space sample phases: no zoom-dependent changes in contour
  // definition. Project each point, including through nonuniform time axes.
  const n=arc?128:256, sweep=arc?Math.PI:2*Math.PI;
  const start=arc?phase-Math.PI/2:phase;
  for(const ratio of [...new Set(fibonacciLevels(drawing))].sort((a,b)=>a-b)) {
    if (!Number.isFinite(ratio)||ratio<=0||ratio>1000) continue;
    const style=styles.get(ratio); if (style&&!style.visible) continue;
    const at=(theta:number)=>transform.point(radialMarketPoint(center,reference,ratio,theta));
    const valid=(p:Pixel|undefined): p is Pixel=>!!p&&Number.isFinite(p.x)&&Number.isFinite(p.y);
    const stroke:Pixel[]=[];
    for(let i=0;i<=n;i++) {
      const p=at(start+sweep*i/n);
      if (!valid(p)) break;
      stroke.push(p);
    }
    // Do not connect across a portion that cannot be projected.
    if (stroke.length!==n+1) continue;
    if (!arc) stroke[stroke.length-1]=stroke[0];
    if (stroke.every(p=>p.x<0)||stroke.every(p=>p.x>width)||stroke.every(p=>p.y<0)||stroke.every(p=>p.y>height)) continue;
    if (style) (overlay.strokeStyles??={})[overlay.strokes.length]={color:style.color,opacity:style.opacity};
    overlay.strokes.push(stroke);
    const label=at(phase);
    if (options.showRatios&&valid(label)) overlay.labels.push({point:label,text:format.format(options.percent?ratio*100:ratio)+(options.percent?'%':''),anchor:'center',color:style?.color});
  }
  return overlay;
}
