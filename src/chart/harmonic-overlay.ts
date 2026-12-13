import type { IChartApi, ISeriesApi, ISeriesPrimitive, UTCTimestamp } from 'lightweight-charts';
import type { Pattern } from '../harmonic/patterns';
import { isHidden, onLayerChange } from '../drawings/visibility';
import { createPriceLabelFormatter } from '../drawings/price-labels';
import type { Instrument } from '../data/instruments';

export function harmonicOverlay(chart:IChartApi, series:ISeriesApi<'Candlestick'>) {
  let model: Pattern | undefined;
  let refresh: (()=>void) | undefined;
  let format = createPriceLabelFormatter();
  let ratios=true, fill=true;
  let appearance={bullColor:'#36c8a5',bearColor:'#ef7083',targets:true};
  const scale=chart.timeScale();
  const levels = [
    {key:'d', label:'Entry', color:'#596677'},
    {key:'sl', label:'SL', color:'#9e4151'},
    {key:'tp1', label:'TP1', color:'#227764'},
    {key:'tp2', label:'TP2', color:'#227764'},
  ] as const;
  const axisLabels = levels.map(level=>({
    coordinate:()=>model ? series.priceToCoordinate(model[level.key]) ?? -1000 : -1000,
    visible:()=>Boolean(model) && !isHidden('indicators') && (level.key==='d'||appearance.targets),
    text:()=>model ? level.label+' '+format(model[level.key]) : '',
    textColor:()=>'#fff', backColor:()=>level.color,
  }));
  const primitive:ISeriesPrimitive={
    priceAxisViews:()=>axisLabels,
    attached(params){ refresh=params.requestUpdate; },
    paneViews:()=>[{zOrder:()=>'top',renderer:()=>({draw(target){
      const p=model;
      if (!p || isHidden('indicators')) return;
      target.useMediaCoordinateSpace(({context:g,mediaSize:size})=>{
        const vertices:{x:number;y:number}[]=[];
        for (const pivot of p.points) {
          const x=scale.timeToCoordinate(pivot.time as UTCTimestamp), y=series.priceToCoordinate(pivot.price);
          if (x===null || y===null) return;
          vertices.push({x,y});
        }
        const [x,a,b,c]=vertices;
        const dx=p.touch===undefined ? c.x+Math.max(24,Math.abs(c.x-b.x)) : scale.timeToCoordinate(p.touch as UTCTimestamp);
        const dy=series.priceToCoordinate(p.d);
        if (dx===null || dy===null) return;
        const d={x:dx,y:dy};
        const color=p.bull?appearance.bullColor:appearance.bearColor;
        function path(points: typeof vertices) {
          g.beginPath(); g.moveTo(points[0].x,points[0].y);
          for (const v of points.slice(1)) g.lineTo(v.x,v.y);
        }
        g.save(); g.font='11px system-ui'; g.lineWidth=1.5; g.strokeStyle=color;
        if (fill) {
          g.fillStyle=color+'20';
          for (const triangle of (p.name==='AB=CD'?[[a,b,c],[b,c,d]]:[[x,a,b],[b,c,d]])) { path(triangle); g.fill(); }
        }
        path(p.name==='AB=CD'?vertices.slice(1):vertices); g.stroke(); g.setLineDash(p.touch===undefined?[4,3]:[]); path([c,d]); g.stroke();
        g.fillStyle=color;
        if (ratios) {
          g.setLineDash([2,4]);
          const [px,pa,pb,pc]=p.points.map(v=>v.price);
          for (const [start,end,value] of [[x,b,(pa-pb)/(pa-px)],[a,c,(pc-pb)/(pa-pb)]] as const) {
            path([start,end]); g.stroke(); g.fillText(Math.abs(value).toFixed(3),(start.x+end.x)/2,(start.y+end.y)/2-3);
          }
        }
        g.setLineDash([]);
        const top=series.priceToCoordinate(p.high)!,bottom=series.priceToCoordinate(p.low)!;
        const width=Math.min(96,size.width*.25), left=dx-width/2;
        g.fillStyle=color+(p.status==='in_prz'?'60':'30'); g.fillRect(left,top,width,Math.max(2,bottom-top));
        g.fillStyle=color; g.fillText('PRZ',left+2,(top+bottom)/2-2);
        for (const [i,v] of [...vertices,d].entries()) {const label=p.name==='Shark'?'OXABC'[i]:p.name==='AB=CD'?(i===0?'':' ABCD'[i]):'XABCD'[i];if(label)g.fillText(label,v.x+3,v.y-4);}
        g.fillText(p.name+(p.experimental?' · эксперимент':''),c.x,c.y+16);
        for (const level of levels) {
          if(level.key!=='d'&&!appearance.targets)continue;
          const y=series.priceToCoordinate(p[level.key]);
          if (y===null) continue;
          g.strokeStyle=level.color;
          g.setLineDash(level.key==='d' ? [3,2] : []);
          path([{x:left,y},{x:left+width,y}]);g.stroke();
        }
        g.restore();
      });
    }})}]
  };
  series.attachPrimitive(primitive);
  onLayerChange(()=>refresh?.());
  return (p?:Pattern,ticker?:Instrument['ticker'],focus=false,showRatios=true,showFill=true,style?:typeof appearance)=>{
    if(style)appearance=style;
    model=p; ratios=showRatios; fill=showFill; format=createPriceLabelFormatter(ticker);
    if (focus && p) {
      const logical=(time:number)=>scale.timeToIndex(time as UTCTimestamp);
      const from=logical(p.points[0].time),to=logical(p.touch??p.points[3].time);
      if (from!==null && to!==null) scale.setVisibleLogicalRange({from:from-5,to:to+Math.max(10,to-from)});
    }
    refresh?.();
  };
}
