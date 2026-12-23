import {LineSeries,createSeriesMarkers} from 'lightweight-charts';
import type {IChartApi,ISeriesApi,UTCTimestamp} from 'lightweight-charts';
import type {MoexCandle} from '../data/moex';
import {scanFixedRadius} from './scan-fixed-radius';
import {priceAt,PRICE_FACTORS} from './math';

const colors=['#e6b65e','#7bcaee','#ad9bff','#e88fa8'];
/** Первый видимый слой: подтверждённые ABC и уровни, без торговых сигналов. */
export function mountGorynychOverlay(chart:IChartApi,container:HTMLElement){
 const markerApi=createSeriesMarkers(chart.panes()[0].getSeries()[0] as ISeriesApi<'Candlestick'>,[]);
 const lines:ISeriesApi<'Line'>[]=[];
 let enabled=false;
 let current:readonly MoexCandle[]=[];
 const toggle=document.createElement('button');
 toggle.type='button';toggle.textContent='Горыныч: выкл';
 toggle.setAttribute('aria-pressed','false');
 toggle.title='Показать подтверждённые ABC и расчётные уровни';
 Object.assign(toggle.style,{position:'absolute',top:'48px',right:'8px',zIndex:'8',padding:'7px 10px',
  border:'1px solid #61708a',borderRadius:'8px',background:'#192536',color:'#e8edf6',fontSize:'12px'});
 container.append(toggle);
 function clear(){
  markerApi.setMarkers([]);
  for(const line of lines)chart.removeSeries(line);
  lines.length=0;
 }
 function update(data:readonly MoexCandle[]){
  current=data;clear();
  if(!enabled||data.length<12)return;
  // Последняя свеча может быть незавершённой; исключаем её из поиска.
  const closed=data.slice(0,-1);
  const bars=closed.map((c,index)=>({index,high:c.high,low:c.low,closed:true as const,availableAt:c.time}));
  const patterns=scanFixedRadius(bars,2).patterns.filter(p=>p.firstDecisionIndex<closed.length).slice(-3);
  const marks: {time:UTCTimestamp;position:'aboveBar'|'belowBar';color:string;shape:'circle';text:string}[]=[];
  for(const [pi,p] of patterns.entries()){
   for(const [label,a] of [['A',p.anchors.a],['B',p.anchors.b],['C',p.anchors.c]] as const){
    const candle=closed[a.index];if(!candle)continue;
    marks.push({time:candle.time as UTCTimestamp,position:p.anchors.direction==='bearish'?'aboveBar':'belowBar',
     color:colors[pi],shape:'circle',text:label});
   }
   const start=Math.max(p.firstDecisionIndex,p.anchors.c.index);
   const end=Math.min(closed.length-1,Math.ceil(p.anchors.c.index+1.618*(p.anchors.b.index-p.anchors.a.index)));
   if(start>=end)continue;
   for(const [ki,k] of PRICE_FACTORS.entries()){
    const level=priceAt(p.anchors,k);
    const line=chart.addSeries(LineSeries,{color:colors[ki],lineWidth:1,lineStyle:2,
     priceLineVisible:false,lastValueVisible:false,crosshairMarkerVisible:false});
    line.setData([{time:closed[start].time as UTCTimestamp,value:level},
     {time:closed[end].time as UTCTimestamp,value:level}]);
    lines.push(line);
   }
  }
  markerApi.setMarkers(marks.sort((a,b)=>Number(a.time)-Number(b.time)));
 }
 toggle.addEventListener('click',()=>{
  enabled=!enabled;toggle.textContent=enabled?'Горыныч: вкл':'Горыныч: выкл';
  toggle.setAttribute('aria-pressed',String(enabled));update(current);
 });
 return {setData:update};
}
