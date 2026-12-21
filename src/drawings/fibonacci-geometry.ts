import { fibonacciChannelOffset, fibonacciLevels, fibonacciOptions } from './fibonacci';
import { radialFibonacciOverlay } from './fibonacci-radial';
import type { Drawing } from './model';
import type { Pixel } from './geometry';
import type { Overlay } from './measurements';
import type { Transform } from './shapes';

/** Native geometry in the chart's projected (bar-index / price-scale) axes. */
export function advancedFibonacciOverlay(drawing: Drawing, points: readonly Pixel[], transform: Transform): Overlay | undefined {
  const [a,b,c] = points;
  const {width,height} = transform.size;
  if (!a || !b || !points.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y))) return;
  if (drawing.type==='fib-circles'||drawing.type==='fib-arcs') return radialFibonacciOverlay(drawing,points,transform);
  const dx=b.x-a.x, dy=b.y-a.y;
  if (!Number.isFinite(dx)||dx===0) return;
  const type=drawing.type;
  if (type==='fib-fan' && drawing.points[0].price===drawing.points[1].price) return;
  const slope=dy/dx;
  const channelOffset=type==='fib-channel'&&c ? fibonacciChannelOffset(a,b,c) : undefined;
  if (type==='fib-channel' && channelOffset===undefined) return;
  const offset=channelOffset??0;
  if (type==='fib-trend-time' && !c) return;
  const options=fibonacciOptions(drawing);
  const styles=new Map(options.styles.map(s=>[s.ratio,s]));
  const overlay:Overlay={strokes:[],labels:[],fills:[]};
  if (options.showTrend) overlay.strokes.push(type==='fib-trend-time'?[a,b,c]:[a,b]);
  const bands:{ratio:number;left:Pixel;right:Pixel;color:string}[]=[];
  const labelNumber=(n:number)=>new Intl.NumberFormat('ru-RU',{maximumSignificantDigits:8}).format(n);
  for (const ratio of [...new Set(fibonacciLevels(drawing))].sort((x,y)=>x-y)) {
    if (!Number.isFinite(ratio)||Math.abs(ratio)>1000) continue;
    const style=styles.get(ratio);
    if (style && !style.visible) continue;
    const r=options.reverse?-ratio:ratio;
    let start:Pixel,end:Pixel,label:Pixel,price:number|undefined;
    if (type==='fib-time-zones'||type==='fib-trend-time') {
      const x=(type==='fib-trend-time'?c.x:a.x)+dx*r;
      if (x<0||x>width) continue;
      start={x,y:0};end={x,y:height};label={x,y:12};
    } else if (type==='fib-fan') {
      // Each ray intersects the second anchor's time at a linear price fraction.
      price=drawing.points[0].price+r*(drawing.points[1].price-drawing.points[0].price);
      const target=transform.point({time:drawing.points[1].time,price});
      if (!target||!Number.isFinite(target.y)) continue;
      const x=options.extendRight ? (dx>0?Math.max(width,b.x):Math.min(0,b.x)) : b.x;
      start=a;end={x,y:a.y+(target.y-a.y)*(x-a.x)/dx};
      label=target;
      bands.push({ratio,left:start,right:end,color:style?.color??drawing.style.color});
    } else if (type==='fib-channel') {
      const left=options.extendLeft?Math.min(0,a.x,b.x):Math.min(a.x,b.x);
      const right=options.extendRight?Math.max(width,a.x,b.x):Math.max(a.x,b.x);
      const at=(x:number)=>({x,y:a.y+slope*(x-a.x)+r*offset});
      start=at(left);end=at(right);label=at(b.x);
      const v=transform.unproject?.(label,'off');
      price=v?.price;
      bands.push({ratio,left:start,right:end,color:style?.color??drawing.style.color});
    } else return;
    if (![start,end,label].every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y))) continue;
    if (style) (overlay.strokeStyles??={})[overlay.strokes.length]={color:style.color,opacity:style.opacity};
    overlay.strokes.push([start,end]);
    const parts=[options.showRatios?(type!=='fib-time-zones'&&options.percent?labelNumber(ratio*100)+'%':labelNumber(ratio)):'',
      options.showPrices&&price!==undefined&&Number.isFinite(price)?transform.formatPriceLabel(price):''].filter(Boolean);
    if (parts.length) overlay.labels.push({point:label,text:parts.join(' · '),anchor:'right',color:style?.color});
  }
  if (options.fillOpacity>0) for(let i=1;i<bands.length;i++) {
    const a=bands[i-1],b=bands[i];
    overlay.fills.push({corners:[a.left,a.right,b.right,b.left],color:a.color,opacity:options.fillOpacity});
  }
  return overlay;
}
