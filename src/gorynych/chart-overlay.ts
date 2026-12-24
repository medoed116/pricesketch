import {LineSeries,createSeriesMarkers} from 'lightweight-charts';
import type {IChartApi,ISeriesApi,UTCTimestamp,Logical} from 'lightweight-charts';
import type {MoexCandle} from '../data/moex';
import {scanFixedRadius} from './scan-fixed-radius';
import {priceAt,PRICE_FACTORS,rectangularZone,ZONES,curvedBand} from './math';

const colors=['#e6b65e','#7bcaee','#ad9bff','#e88fa8'];
const zoneColors=['#36c8a5','#7bcaee','#ad9bff'];
const STORAGE_KEY='pricesketch:gorynych:display:v1';
interface DisplayPrefs { enabled:boolean; showThree:boolean; showZones:boolean; showCurves:boolean }
function loadPrefs():DisplayPrefs {
 const defaults={enabled:false,showThree:false,showZones:true,showCurves:true};
 try { const raw=localStorage.getItem(STORAGE_KEY);if(!raw)return defaults;
  const value:unknown=JSON.parse(raw);if(!value||typeof value!=='object')return defaults;
  const obj=value as Record<string,unknown>;
  return {enabled:typeof obj.enabled==='boolean'?obj.enabled:false,
   showThree:typeof obj.showThree==='boolean'?obj.showThree:false,
   showZones:typeof obj.showZones==='boolean'?obj.showZones:true,
   showCurves:typeof obj.showCurves==='boolean'?obj.showCurves:true};
 }catch{return defaults;}
}
function savePrefs(prefs:DisplayPrefs){try{localStorage.setItem(STORAGE_KEY,JSON.stringify(prefs));}catch{/* storage disabled */}}

/** Первый видимый слой: подтверждённые ABC и уровни, без торговых сигналов. */
export function mountGorynychOverlay(chart:IChartApi,candles:ISeriesApi<'Candlestick'>,container:HTMLElement){
 const prefs=loadPrefs();
 const toolbar=document.createElement('div');
 const patternGroup=document.querySelector<HTMLDetailsElement>('#indicators details.indicator-group[aria-label="Паттерны"]');
 if(!patternGroup)throw new Error('Не найдена категория паттернов в меню индикаторов');
 toolbar.className='gorynych-indicator-controls';
 toolbar.setAttribute('aria-label','Горыныч — исследовательская модель');
 patternGroup.append(toolbar);
 const markerApi=createSeriesMarkers(candles,[]);
 const lines:ISeriesApi<'Line'>[]=[];
 const zoneBoxes:HTMLDivElement[]=[];

 const zoneModels:{leftIndex:number;rightIndex:number;lower:number;upper:number}[]=[];
 const zoneLayer=document.createElement('div');
 zoneLayer.setAttribute('aria-hidden','true');
 Object.assign(zoneLayer.style,{position:'absolute',inset:'0',pointerEvents:'none',overflow:'hidden',zIndex:'2'});
 container.append(zoneLayer);
 function positionZones(){
  for(let i=0;i<zoneModels.length;i++){
   const z=zoneModels[i],box=zoneBoxes[i];
   const x1=chart.timeScale().logicalToCoordinate(z.leftIndex as Logical),x2=chart.timeScale().logicalToCoordinate(z.rightIndex as Logical);
   const y1=candles.priceToCoordinate(z.upper),y2=candles.priceToCoordinate(z.lower);
   if(x1===null||x2===null||y1===null||y2===null){box.style.display='none';continue;}
   const plotWidth=chart.timeScale().width();
   const plotHeight=container.clientHeight;
   const left=Math.max(0,Math.min(x1,x2)),right=Math.min(plotWidth,Math.max(x1,x2));
   const top=Math.max(0,Math.min(y1,y2)),bottom=Math.min(plotHeight,Math.max(y1,y2));
   if(right<=left||bottom<=top){box.style.display='none';continue;}
   box.style.display='block';
   Object.assign(box.style,{left:`${left}px`,top:`${top}px`,
    width:`${right-left}px`,height:`${bottom-top}px`});
  }
 }
 chart.timeScale().subscribeVisibleLogicalRangeChange(positionZones);
 chart.timeScale().subscribeVisibleTimeRangeChange(positionZones);
 const resizeObserver=typeof ResizeObserver==='undefined'?null:new ResizeObserver(positionZones);
 resizeObserver?.observe(container);
 const details=document.createElement('div');
 let detailsOpen=false;
 Object.assign(details.style,{position:'absolute',left:'8px',top:'8px',zIndex:'8',maxWidth:'min(65%, 285px)',
  padding:'7px 9px',borderRadius:'6px',background:'#192536e8',color:'#dce5f0',fontSize:'11px',
  lineHeight:'1.5',whiteSpace:'pre-line',pointerEvents:'none',display:'none',
  maxHeight:'min(44%, 300px)',overflowY:'auto'});
 container.append(details);
 const legend=document.createElement('div');
 legend.setAttribute('aria-live','off');
 legend.textContent='Зоны 1/2/3: зелёная / голубая / фиолетовая · кривые: зелёная / красная · исследовательский расчёт';
 Object.assign(legend.style,{position:'absolute',left:'8px',bottom:'26px',zIndex:'8',
  maxWidth:'min(76%, 360px)',padding:'4px 7px',borderRadius:'5px',background:'#192536d9',
  color:'#dce5f0',fontSize:'10px',pointerEvents:'none',display:'none'});
 container.append(legend);
 let enabled=prefs.enabled;
 let showThree=prefs.showThree; // Сохраняем явный выбор пользователя.
 let showZones=prefs.showZones;
 const zonesButton=document.createElement('button');
 zonesButton.type='button';zonesButton.textContent=showZones?'Зоны: вкл':'Зоны: выкл';
 zonesButton.title='Показать или скрыть временно-ценовые зоны';
 Object.assign(zonesButton.style,{padding:'6px 9px',
  border:'1px solid #61708a',borderRadius:'8px',background:'#192536',color:'#e8edf6',fontSize:'11px',display:'none'});
 toolbar.append(zonesButton);
 let showCurves=prefs.showCurves;
 const curvesButton=document.createElement('button');
 curvesButton.type='button';curvesButton.textContent=showCurves?'Кривые: вкл':'Кривые: выкл';
 curvesButton.title='Включить или скрыть исследовательские кривые';
 Object.assign(curvesButton.style,{padding:'6px 9px',
  border:'1px solid #61708a',borderRadius:'8px',background:'#192536',color:'#e8edf6',fontSize:'11px',display:'none'});
 toolbar.append(curvesButton);
 const scope=document.createElement('button');
 scope.type='button';scope.textContent=showThree?'ABC: последние 3':'ABC: последняя';scope.title='Переключить между одной и тремя подтверждёнными моделями';
 Object.assign(scope.style,{padding:'6px 9px',
  border:'1px solid #61708a',borderRadius:'8px',background:'#192536',color:'#e8edf6',fontSize:'11px',display:'none'});
 toolbar.append(scope);
 function persist(){savePrefs({enabled,showThree,showZones,showCurves});}
 let current:readonly MoexCandle[]=[];
 let lastRenderKey='';
 const detailsButton=document.createElement('button');
 detailsButton.type='button';detailsButton.textContent='ABC: сведения';
 detailsButton.setAttribute('aria-expanded','false');
 Object.assign(detailsButton.style,{padding:'6px 9px',border:'1px solid #61708a',borderRadius:'8px',
  background:'#192536',color:'#e8edf6',fontSize:'11px',display:'none'});
 detailsButton.addEventListener('click',()=>{
  detailsOpen=!detailsOpen;
  detailsButton.setAttribute('aria-expanded',String(detailsOpen));
  details.style.display=detailsOpen&&enabled?'block':'none';
 });
 toolbar.append(detailsButton);
 const menu=document.createElement('button');
 menu.type='button';menu.textContent='Параметры Горыныча';menu.title='Показать настройки Горыныча';
 menu.setAttribute('aria-expanded','false');
 Object.assign(menu.style,{padding:'7px 10px',border:'1px solid #61708a',borderRadius:'8px',
  background:'#192536',color:'#e8edf6',fontSize:'12px'});
 let menuOpen=false;
 menu.addEventListener('click',()=>{
  menuOpen=!menuOpen;menu.setAttribute('aria-expanded',String(menuOpen));
  scope.style.display=menuOpen&&enabled?'block':'none';
  curvesButton.style.display=menuOpen&&enabled?'block':'none';
  zonesButton.style.display=menuOpen&&enabled?'block':'none';
  detailsButton.style.display=menuOpen&&enabled?'block':'none';
 });
 toolbar.append(menu);
 const toggle=document.createElement('button');
 toggle.type='button';toggle.textContent=enabled?'Горыныч: вкл':'Горыныч: выкл';
 toggle.setAttribute('aria-pressed',String(enabled));
 toggle.title='Показать подтверждённые ABC и расчётные уровни';
 Object.assign(toggle.style,{padding:'7px 10px',
  border:'1px solid #61708a',borderRadius:'8px',background:'#192536',color:'#e8edf6',fontSize:'12px'});
 toolbar.prepend(toggle);
 function clear(){
  markerApi.setMarkers([]);
  lastRenderKey='';
  for(const line of lines)chart.removeSeries(line);
  lines.length=0;
  zoneModels.length=0;
  for(const box of zoneBoxes)box.remove();
  zoneBoxes.length=0;
 }
 function update(data:readonly MoexCandle[]){
  current=data;
  scope.style.display=enabled&&menuOpen?'block':'none';
  curvesButton.style.display=enabled&&menuOpen?'block':'none';
  zonesButton.style.display=enabled&&menuOpen?'block':'none';
  detailsButton.style.display=enabled&&menuOpen?'block':'none';
  if(!enabled||data.length<12){clear();details.style.display='none';legend.style.display='none';toggle.textContent=enabled?'Горыныч: вкл (0)':'Горыныч: выкл';return;}
  // На тиковом обновлении незакрытой свечи расчётная история не меняется.
  // Подпись всей закрытой истории: исправления старых OHLC тоже обновляют геометрию.
  // В ключе учитываем время и экстремумы: исправления исторических OHLC перерисуют слой.
  const renderKey=data.slice(0,-1).map(c=>`${c.time}/${c.high}/${c.low}`).join('|');
  if(renderKey===lastRenderKey)return;
  clear();
  lastRenderKey=renderKey;
  // Последняя свеча может быть незавершённой; исключаем её из поиска.
  const closed=data.slice(0,-1);
  const bars=closed.map((c,index)=>({index,high:c.high,low:c.low,closed:true as const,availableAt:c.time}));
  const patterns=scanFixedRadius(bars,2).patterns.filter(p=>p.firstDecisionIndex<closed.length).slice(showThree?-3:-1);
  legend.style.display=patterns.length?'block':'none';
  details.style.display=detailsOpen&&patterns.length?'block':'none';
  const active=patterns[patterns.length-1];
  if(active){
   const fmt=(index:number,price:number)=>`${price.toLocaleString('ru-RU',{maximumFractionDigits:5})} · ${new Date(Number(closed[index].time)*1000).toLocaleDateString('ru-RU')}`;
   const last=closed.length-1;
   const elapsed=last-active.firstDecisionIndex;
   const span=active.anchors.b.index-active.anchors.a.index;
   const names=['Зона 1','Зона 2','Зона 3'];
   const statuses=ZONES.map((z,i)=>{
    const from=active.anchors.c.index+z.from*span;
    const to=active.anchors.c.index+z.to*span;
    const p1=priceAt(active.anchors,z.lowK),p2=priceAt(active.anchors,z.highK);
    const range=`${Math.min(p1,p2).toLocaleString('ru-RU',{maximumFractionDigits:4})}–${Math.max(p1,p2).toLocaleString('ru-RU',{maximumFractionDigits:4})}`;
    return `${names[i]} ${range}: ${last<from?'впереди':last<=to?'текущая':'пройдена'}`;
   });
   details.textContent=`ABC · ${active.anchors.direction==='bullish'?'восходящая':'нисходящая'} модель\nA: ${fmt(active.anchors.a.index,active.anchors.a.price)}\nB: ${fmt(active.anchors.b.index,active.anchors.b.price)}\nC: ${fmt(active.anchors.c.index,active.anchors.c.price)}\nПодтверждена: ${new Date(Number(closed[active.firstDecisionIndex].time)*1000).toLocaleDateString('ru-RU')} · ${elapsed} баров назад\n${statuses.join(' · ')}\nИсследовательская модель, не сигнал`;
  }
  legend.textContent=[showZones?'Зоны 1/2/3: зелёная / голубая / фиолетовая':'Зоны скрыты',showCurves?'кривые: зелёная / красная':'кривые скрыты','исследовательский расчёт'].join(' · ');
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
   // Дробные координаты временных уровней сохраняем: округление до свечи искажает Фибоначчи.
   // Правая граница ограничена последней известной свечой; будущие бары не выдумываем.
   for(const [zi,z] of ZONES.entries()){
    if(!showZones)break;
    const zone=rectangularZone(p.anchors,(z.from+z.to)/2);
    if(!zone)continue;
    const left=Math.max(start,zone.fromIndex);
    const right=Math.min(closed.length-1,zone.toIndex);
    if(right<=left)continue;
    const box=document.createElement('div');
    box.textContent=`Зона ${zi+1}`;
    Object.assign(box.style,{position:'absolute',boxSizing:'border-box',border:`1px solid ${zoneColors[zi]}`,
     background:`${zoneColors[zi]}22`,color:zoneColors[zi],fontSize:'10px',
     padding:'2px',overflow:'hidden',whiteSpace:'nowrap',pointerEvents:'none'});
    zoneLayer.append(box);
    zoneBoxes.push(box);
    zoneModels.push({leftIndex:left,rightIndex:right,lower:zone.lower,upper:zone.upper});
   }
   // Реконструированные кривые: только подтверждённая история, без экстраполяции будущих баров.
   const span=p.anchors.b.index-p.anchors.a.index;
   if(span<=0)continue;
   const curvePoints:{time:UTCTimestamp;green:number;red:number}[]=[];
   // Не создаём тысячи точек/серий при большом масштабе истории.
   const curveStep=Math.max(1,Math.ceil((end-start)/160));
   if(showCurves)for(let i=start;i<=end;i+=curveStep){
    const q=(i-p.anchors.c.index)/span;
    if(q<0.382||q>1.618)continue;
    const point=curvedBand(p.anchors,q);
    curvePoints.push({time:closed[i].time as UTCTimestamp,green:point.green,red:point.red});
   }
   // При редком семплировании включаем крайнюю доступную точку без повторов.
   if(showCurves&&curveStep>1&&end>start){
    const q=(end-p.anchors.c.index)/span;
    if(q>=0.382&&q<=1.618&&curvePoints[curvePoints.length-1]?.time!==closed[end].time){
     const point=curvedBand(p.anchors,q);
     curvePoints.push({time:closed[end].time as UTCTimestamp,green:point.green,red:point.red});
    }
   }
   if(showCurves&&curvePoints.length>=2){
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
  // Не рисуем повторяющиеся маркеры на одном времени, включая перекрывающиеся ABC.
  const unique=new Map<number,(typeof marks)[number]>();
  for(const mark of marks.sort((a,b)=>Number(a.time)-Number(b.time))) {
   const time=Number(mark.time);
   if(!unique.has(time))unique.set(time,mark);
  }
  markerApi.setMarkers([...unique.values()]);
  positionZones();
  toggle.textContent=`Горыныч: вкл (${patterns.length})`;
 }
 zonesButton.addEventListener('click',()=>{
  showZones=!showZones;persist();
  zonesButton.textContent=showZones?'Зоны: вкл':'Зоны: выкл';
  zonesButton.setAttribute('aria-pressed',String(showZones));
  lastRenderKey='';update(current);
 });
 curvesButton.addEventListener('click',()=>{
  showCurves=!showCurves;persist();
  curvesButton.textContent=showCurves?'Кривые: вкл':'Кривые: выкл';
  curvesButton.setAttribute('aria-pressed',String(showCurves));
  lastRenderKey='';update(current);
 });
 scope.addEventListener('click',()=>{
  showThree=!showThree;persist();
  scope.textContent=showThree?'ABC: последние 3':'ABC: последняя';
  lastRenderKey='';update(current);
 });
 toggle.addEventListener('click',()=>{
  enabled=!enabled;persist();toggle.textContent=enabled?'Горыныч: вкл':'Горыныч: выкл';
  toggle.setAttribute('aria-pressed',String(enabled));scope.style.display=enabled&&menuOpen?'block':'none';curvesButton.style.display=enabled&&menuOpen?'block':'none';zonesButton.style.display=enabled&&menuOpen?'block':'none';detailsButton.style.display=enabled&&menuOpen?'block':'none';update(current);
 });
 return {setData:update};
}
