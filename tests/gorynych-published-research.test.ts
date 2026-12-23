import {describe,expect,test} from 'bun:test';
import {researchFromPublishedPages} from '../src/gorynych/published-research';
const values=[5,10,7,6,7,9,8,7,8,12,8,7,11,7,6,13,9,7,12,8];
const times=values.map((_,i)=>100+i*60);
const page=(start:number,end:number)=>({dataVersion:9,updatedAt:'2026-12-23T00:00:00Z',pages:2,
 candles:values.slice(start,end).map((v,i)=>({time:times[start+i],open:v,high:v+1,low:v-1,close:v,volume:1}))});
const pages=[page(0,10),page(10,20)];
const verifiedIntervals=times.map(time=>({start:time,endExclusive:time+60}));
const search={fixedRadius:1,adaptiveRadius:1,minimumProminenceATR:0.5,zigzagReversal:4,scaleRadii:[1,2],minimumAgreement:2};
const input={pages,verifiedIntervals,observationTime:1300,sourceId:'MOEX-fixture',calendarId:'fixture-calendar',timeframe:'1m',atrPeriod:3,search};
describe('Горыныч: сквозная загрузка опубликованных страниц',()=>{
 test('Собирает историю, проверяет календарь и выполняет причинный поиск',()=>{
  const result=researchFromPublishedPages(input);
  expect(result.dataVersion).toBe(9);
  expect(result.candleCount).toBe(20);
  expect(result.tradingMetricsAvailable).toBe(false);
 });
 test('Неполные страницы и незакрытая свеча не допускаются',()=>{
  expect(()=>researchFromPublishedPages({...input,pages:[pages[0]]})).toThrow();
  expect(()=>researchFromPublishedPages({...input,observationTime:1299})).toThrow();
 });
 test('Не принимает интервал закрытия позже публикации снимка, но разрешает позднее наблюдение',()=>{
  const published=Math.floor(Date.parse(pages[0].updatedAt)/1000);
  expect(()=>researchFromPublishedPages({...input,verifiedIntervals:verifiedIntervals.map((v,i)=>i===19?{...v,endExclusive:published+1}:v),observationTime:published+2})).toThrow();
  expect(researchFromPublishedPages({...input,observationTime:published+100}).candleCount).toBe(20);
 });
 test('Не выдумывает торговый календарь',()=>{
  expect(()=>researchFromPublishedPages({...input,verifiedIntervals:[]})).toThrow();
 });
});
