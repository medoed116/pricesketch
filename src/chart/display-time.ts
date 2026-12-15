import { TickMarkType } from 'lightweight-charts';
import type { Time } from 'lightweight-charts';
export const displayTimezoneKey='pricesketch.chart.display-timezone.v1';
const cities=['Богота','Ла-Пас','Буэнос-Айрес','Фернанду-ди-Норонья','Прая','Рейкьявик','Лагос','Йоханнесбург','Москва','Дубай','Ташкент'];
const offsetName=(n:number)=>'UTC'+(n===0?'':n>0?'+'+n:'−'+Math.abs(n));
export const displayTimezones=[...cities.map((city,i)=>({id:'fixed:'+(i-5),label:`${offsetName(i-5)} · ${city} (фикс.)`,tag:offsetName(i-5),offset:i-5,zone:'UTC',dynamic:false})),
 ...[['America/New_York','Нью-Йорк'],['Europe/London','Лондон'],['Europe/Berlin','Франкфурт']].map(([zone,city])=>({id:'iana:'+zone,label:`${city} · ${zone} (DST)`,tag:zone,offset:0,zone,dynamic:true}))];
export function validDisplayTimezone(id:string){if(!displayTimezones.some(z=>z.id===id))throw new RangeError('Unknown display timezone');return id;}
const ticks:Record<TickMarkType,Intl.DateTimeFormatOptions>={
 [TickMarkType.Year]:{year:'numeric'},[TickMarkType.Month]:{month:'short'},[TickMarkType.DayOfMonth]:{day:'numeric'},
 [TickMarkType.Time]:{hour:'2-digit',minute:'2-digit'},[TickMarkType.TimeWithSeconds]:{hour:'2-digit',minute:'2-digit',second:'2-digit'}
};
/** Смещение применяется только к аргументу форматирования; исходный Time не изменяется. */
export function displayFormatters(id:string){
 const zone=displayTimezones.find(z=>z.id===validDisplayTimezone(id))!,cache=new Map<string,Intl.DateTimeFormat>();
 function format(time:Time,options:Intl.DateTimeFormatOptions,key:string){
  const civil=typeof time!=='number';
  const ms=typeof time==='number'?time*1000:typeof time==='string'?Date.parse(time+'T00:00:00Z'):Date.UTC(time.year,time.month-1,time.day);
  if(!Number.isFinite(ms))throw new RangeError('Invalid display time');
  const name=key+'/'+civil;
  let formatter=cache.get(name);
  if(!formatter){formatter=new Intl.DateTimeFormat('ru-RU',{timeZone:civil?'UTC':zone.zone,...options});cache.set(name,formatter);}
  return formatter.format(ms+(!civil&&!zone.dynamic?zone.offset*3600000:0));
 }
 return {tick:(time:Time,type:TickMarkType)=>format(time,ticks[type],'tick'+type),crosshair:(time:Time)=>format(time,{dateStyle:'short',timeStyle:typeof time==='number'?'short':undefined},'crosshair'),
  stamp:(seconds:number)=>format(seconds as Time,{day:'2-digit',month:'2-digit',year:'2-digit',hour:'2-digit',minute:'2-digit'},'stamp'),tag:zone.tag};
}
export function readDisplayTimezone(storage:Pick<Storage,'getItem'>){try{const p=JSON.parse(storage.getItem(displayTimezoneKey)??'null');if(p?.version===1)return validDisplayTimezone(p.id);}catch{}return 'fixed:3';}
let selected='fixed:3';try{selected=readDisplayTimezone(localStorage);}catch{/* SSR/test без хранилища. */}
let formatter=displayFormatters(selected);
const listeners=new Set<()=>void>();
export const displayTimezone=()=>selected;
export const displayTimezoneTag=()=>formatter.tag;
export const formatDisplayTime=(seconds:number)=>formatter.stamp(seconds);
export function onDisplayTimezoneChange(listener:()=>void){listeners.add(listener);return ()=>listeners.delete(listener);}
export function setDisplayTimezone(id:string){validDisplayTimezone(id);if(id===selected)return;const next=displayFormatters(id);localStorage.setItem(displayTimezoneKey,JSON.stringify({version:1,id}));selected=id;formatter=next;for(const listener of listeners)listener();}
