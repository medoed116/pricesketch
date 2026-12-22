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
  // Anchor the horizontal radius to the two projected handles. Mapping each
  // intermediate UTC time through compressed trading gaps distorts the curve.
  // Keep the price projection (including nonlinear scales) and invalid runs.
  const centerPixel=arc?b:a, referencePixel=arc?a:b;
  const sweep=arc?Math.PI:2*Math.PI;
  const start=arc?phase-Math.PI/2:phase;
  for(const ratio of [...new Set(fibonacciLevels(drawing))].sort((a,b)=>a-b)) {
    if (!Number.isFinite(ratio)||ratio<=0||ratio>1000) continue;
    const style=styles.get(ratio); if (style&&!style.visible) continue;
    const radius=Math.SQRT2*ratio*Math.max(Math.abs(b.x-a.x),Math.abs(b.y-a.y));
    const n=Math.min(2048,Math.max(arc?128:256,Math.ceil(sweep*Math.sqrt(radius/2)/4)*4));
    const at=(theta:number): Pixel|undefined=>{
      const market=radialMarketPoint(center,reference,ratio,theta);
      const projected=transform.point(market);
      if (!projected) return;
      return {x:centerPixel.x+ratio*(referencePixel.x-centerPixel.x)*(Math.cos(theta)-Math.sin(theta)),y:projected.y};
    };
    const valid=(p:Pixel|undefined): p is Pixel=>!!p&&Number.isFinite(p.x)&&Number.isFinite(p.y);
    // Retain each continuous projectable run; never bridge an invalid sample.
    const runs:Pixel[][]=[];
    let run:Pixel[]=[];
    const first=at(start);
    for(let i=0;i<=n;i++) {
      const p=i===0||(!arc&&i===n)?first:at(start+sweep*i/n);
      if (valid(p)) run.push(p);
      else if (run.length) { runs.push(run); run=[]; }
    }
    if (run.length) runs.push(run);
    // A circle's sampling seam is not a gap if both sides are valid.
    if (!arc&&valid(first)&&runs.length>1) {
      const tail=runs.pop()!;
      runs[0]=[...tail,...runs[0].slice(1)];
    }
    let drawn=false;
    for (const stroke of runs) {
      if (stroke.length<2||stroke.every(p=>p.x<0)||stroke.every(p=>p.x>width)||stroke.every(p=>p.y<0)||stroke.every(p=>p.y>height)) continue;
      if (style) (overlay.strokeStyles??={})[overlay.strokes.length]={color:style.color,opacity:style.opacity};
      overlay.strokes.push(stroke);
      drawn=true;
    }
    if (!drawn) continue;
    const label=at(phase);
    if (options.showRatios&&valid(label)) overlay.labels.push({point:label,text:format.format(options.percent?ratio*100:ratio)+(options.percent?'%':''),anchor:'center',color:style?.color});
  }
  return overlay;
}
