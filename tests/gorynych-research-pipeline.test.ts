import {describe,expect,test} from 'bun:test';
import {runGorynychResearchPipeline} from '../src/gorynych/research-pipeline';
const values=[5,10,7,6,7,9,8,7,8,12,8,7,11,7,6,13,9,7,12,8];
const candles=values.map((v,index)=>({index,time:100+index*60,open:v,high:v+1,low:v-1,close:v,volume:1,closed:true}));
const intervals=candles.map(c=>({start:c.time,endExclusive:c.time+60}));
const search={fixedRadius:1,adaptiveRadius:1,minimumProminenceATR:0.5,zigzagReversal:4,scaleRadii:[1,2],minimumAgreement:2};
const input={candles,intervals,observationTime:1300,sourceId:'fixture',calendarId:'fixture-calendar',timeframe:'1m',atrPeriod:3,search};
describe('Горыныч: единый исследовательский процесс',()=>{
 test('Проверяет свечи, строит ATR, модели и хронологические выборки',()=>{
  const before=JSON.stringify(input);
  const result=runGorynychResearchPipeline(input);
  expect(result.candleCount).toBe(20);
  expect(result.benchmark.rows).toHaveLength(5);
  expect(result.split.boundaries).toEqual([12,16]);
  expect(result.tradingMetricsAvailable).toBe(false);
  for(const model of result.benchmark.consensus){
   expect(model.availableAt).toBeGreaterThan(candles[model.confirmedIndex].time);
  }
  expect(JSON.stringify(input)).toBe(before);
 });
 test('Не запускает исследование с открытой свечой',()=>{
  expect(()=>runGorynychResearchPipeline({...input,observationTime:1239})).toThrow();
 });
 test('Отвергает невалидный календарь и параметры ATR',()=>{
  expect(()=>runGorynychResearchPipeline({...input,intervals:[]})).toThrow();
  expect(()=>runGorynychResearchPipeline({...input,atrPeriod:0})).toThrow();
 });
});
