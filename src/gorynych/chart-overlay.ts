import {LineSeries,createSeriesMarkers} from 'lightweight-charts';
import type {IChartApi,ISeriesApi,UTCTimestamp} from 'lightweight-charts';
import type {MoexCandle} from '../data/moex';
import {scanFixedRadius} from './scan-fixed-radius';
import {priceAt,PRICE_FACTORS,rectangularZone,ZONES,curvedBand} from './math';

const colors=['#e6b65e','#7bcaee','#ad9bff','#e88fa8'];
const zoneColors=['#36c8a5','#7bcaee','#ad9bff'];
/** Первый видимый слой: подтверждённые ABC и уровни, без торговых сигналов. */
export function mountGorynychOverlay(chart:IChartApi,candles:ISeriesApi<'Candlestick'>,container:HTMLElement){
 const markerApi=createSeriesMarkers(candles,[]);
 const lines:ISeriesApi<'Line'>[]=[];
 const legend=document.createElement('div');
 legend.textContent='Зоны 1/2/3: зелёная / голубая / фиолетовая · кривые: зелёная / красная · исследовательский расчёт';
 Object.assign(legend.style,{position:'absolute',left:'8px',bottom:'26px',zIndex:'8',
  maxWidth:'min(76%, 360px)',padding:'4px 7px',borderRadius:'5px',background:'#192536d9',
  color:'#dce5f0',fontSize:'10px',pointerEvents:'none',display:'none'});
 container.append(legend);
 let enabled=false;
 let current:readonly MoexCandle[]=[];
 let lastRenderKey='';
 const toggle=document.createElement('button');
 toggle.type='button';toggle.textContent='Горыныч: выкл';
 toggle.setAttribute('aria-pressed','false');
 toggle.title='Показать подтверждённые ABC и расчётные уровни';
 Object.assign(toggle.style,{position:'absolute',top:'48px',right:'8px',zIndex:'8',padding:'7px 10px',
  border:'1px solid #61708a',borderRadius:'8px',background:'#192536',color:'#e8edf6',fontSize:'12px'});
 container.append(toggle);
 function clear(){
  markerApi.setMarkers([]);
  lastRenderKey='';
  for(const line of lines)chart.removeSeries(line);
  lines.length=0;
 }
 function update(data:readonly MoexCandle[]){
  current=data;
  if(!enabled||data.length<12){clear();legend.style.display='none';return;}
  // На тиковом обновлении незакрытой свечи расчётная история не меняется.
  // Подпись всей закрытой истории: исправления старых OHLC тоже обновляют геометрию.
  const renderKey=data.slice(0,-1).map(c=>`${c.time}/${c.high}/${c.low}`).join('|');
  if(renderKey===lastRenderKey)return;
  clear();
  lastRenderKey=renderKey;
  // Последняя свеча может быть незавершённой; исключаем её из поиска.
  const closed=data.slice(0,-1);
  const bars=closed.map((c,index)=>({index,high:c.high,low:c.low,closed:true as const,availableAt:c.time}));
  const patterns=scanFixedRadius(bars,2).patterns.filter(p=>p.firstDecisionIndex<closed.length).slice(-3);
  legend.style.display=patterns.length?'block':'none';
  toggle.title=patterns.length?`Подтверждённых ABC на экране расчёта: ${patterns.length}`:'Подтверждённые ABC не найдены';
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
   // Зоны рисуем только на существующих свечах и не раньше подтверждения C.
   // Каждая зона — пара горизонтальных границ в собственном временном окне.
   for(const [zi,z] of ZONES.entries()){
    const zone=rectangularZone(p.anchors,(z.from+z.to)/2);
    if(!zone)continue;
    const left=Math.max(start,Math.ceil(zone.fromIndex));
    const right=Math.min(closed.length-1,Math.floor(zone.toIndex));
    if(right<=left)continue;
    for(const [edge,value] of [['верх',zone.upper],['низ',zone.lower]] as const){
     const line=chart.addSeries(LineSeries,{title:`Змей ${zi+1} ${edge}`,color:zoneColors[zi],lineWidth:2,
      lineStyle:1,priceLineVisible:false,lastValueVisible:false,crosshairMarkerVisible:false});
     line.setData([{time:closed[left].time as UTCTimestamp,value},
      {time:closed[right].time as UTCTimestamp,value}]);
     lines.push(line);
    }
   }
   // Реконструированные кривые: только подтверждённая история, без экстраполяции будущих баров.
   const span=p.anchors.b.index-p.anchors.a.index;
   const curvePoints:{time:UTCTimestamp;green:number;red:number}[]=[];
   for(let i=start;i<=end;i++){
    const q=(i-p.anchors.c.index)/span;
    if(q<0.382||q>1.618)continue;
    const point=curvedBand(p.anchors,q);
    curvePoints.push({time:closed[i].time as UTCTimestamp,green:point.green,red:point.red});
   }
   if(curvePoints.length>=2){
    for(const [key,color] of [['green','#36c8a5'],['red','#ef7083']] as const){
     const line=chart.addSeries(LineSeries,{color,lineWidth:2,priceLineVisible:false,
      lastValueVisible:false,crosshairMarkerVisible:false});
     line.setData(curvePoints.map(point=>({time:point.time,value:point[key]})));
     lines.push(line);
    }
   }
   for(const [ki,k] of PRICE_FACTORS.entries()){
    const level=priceAt(p.anchors,k);
    const line=chart.addSeries(LineSeries,{color:colors[ki],lineWidth:1,lineStyle:2,
     priceLineVisible:false,lastValueVisible:false,crosshairMarkerVisible:false});
    line.setData([{time:closed[start].time as UTCTimestamp,value:level},
     {time:closed[end].time as UTCTimestamp,value:level}]);
    lines.push(line);
   }
  }
  // Lightweight Charts ожидает не более одного маркера на одну свечу.
  const unique=new Map<number,(typeof marks)[number]>();
  for(const mark of marks.sort((a,b)=>Number(a.time)-Number(b.time))) {
   const time=Number(mark.time);
   if(!unique.has(time))unique.set(time,mark);
  }
  markerApi.setMarkers([...unique.values()]);
  toggle.textContent=`Горыныч: вкл (${patterns.length})`;
 }
 toggle.addEventListener('click',()=>{
  enabled=!enabled;toggle.textContent=enabled?'Горыныч: вкл':'Горыныч: выкл';
  toggle.setAttribute('aria-pressed',String(enabled));update(current);
 });
 return {setData:update};
}
