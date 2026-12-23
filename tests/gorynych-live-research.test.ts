import {afterEach,describe,expect,test} from 'bun:test';
import {runGorynychOnPublishedMarket} from '../src/gorynych/live-research';
import {instruments} from '../src/data/instruments';
const originalFetch=globalThis.fetch;
afterEach(()=>{globalThis.fetch=originalFetch;});
const values=[5,10,7,6,7,9,8,7,8,12,8,7,11,7,6,13,9,7,12,8];
function install(){
 globalThis.fetch=(async (request:RequestInfo|URL)=>{
  const url=String(request);
  if(url.includes('manifest.json'))return new Response(JSON.stringify({dataVersion:11}),{status:200});
  const match=url.match(/\/(\d+)\.json$/);
  const page=match?Number(match[1]):-1;
  if(page<0||page>1)return new Response('',{status:404});
  return new Response(JSON.stringify({dataVersion:11,updatedAt:'2026-12-23T00:00:00Z',pages:2,
   candles:values.slice((1-page)*10,(2-page)*10).map((v,i)=>({time:100+((1-page)*10+i)*60,open:v,high:v+1,low:v-1,close:v,volume:1}))}),{status:200});
 }) as typeof fetch;
}
const search={fixedRadius:1,adaptiveRadius:1,minimumProminenceATR:0.5,zigzagReversal:4,scaleRadii:[1,2],minimumAgreement:2};
const base={instrument:instruments[0],timeframe:'1m' as const,observationTime:1300,atrPeriod:3,search,calendarId:'external-fixture',
 resolveVerifiedIntervals:async(candles:ReadonlyArray<{time:number}>)=>candles.map(c=>({start:c.time,endExclusive:c.time+60}))};
describe('Горыныч: полный запуск от Market API до моделей',()=>{
 test('Читает опубликованные страницы и выполняет сквозное исследование',async()=>{
  install();
  const result=await runGorynychOnPublishedMarket(base);
  expect(result.dataVersion).toBe(11);
  expect(result.candleCount).toBe(20);
  expect(result.tradingMetricsAvailable).toBe(false);
 });
 test('Запрещает запуск без внешних интервалов закрытия',async()=>{
  install();
  await expect(runGorynychOnPublishedMarket({...base,resolveVerifiedIntervals:async()=>[]})).rejects.toThrow();
 });
 test('Отвергает открытый последний интервал',async()=>{
  install();
  await expect(runGorynychOnPublishedMarket({...base,observationTime:1299})).rejects.toThrow();
 });
});
