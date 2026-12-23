import {describe,expect,test} from 'bun:test';
import {runGorynychResearch,runGorynychResearchWithCausalATR} from '../src/gorynych/research-adapter';
const values=[5,10,7,6,7,9,8,7,8,12,8,7,11,7,6,13,9,7,12,8];
const candles=values.map((v,index)=>({index,time:index+1,open:v,high:v+1,low:v-1,close:v,volume:0,closed:true}));
const config={fixedRadius:1,adaptiveRadius:1,minimumProminenceATR:0.5,zigzagReversal:4,scaleRadii:[1,2],minimumAgreement:2};
describe('Горыныч: изолированный исследовательский адаптер',()=>{
 test('Не изменяет исходные свечи и выдаёт метаданные источника',()=>{
  const snapshot={candles,atr:values.map(()=>1),sourceId:'fixture',timeframe:'H1'};
  const before=JSON.stringify(snapshot);
  const result=runGorynychResearch(snapshot,config);
  expect(result.sourceId).toBe('fixture');
  expect(result.candleCount).toBe(candles.length);
  expect(result.benchmark.rows).toHaveLength(5);
  expect(JSON.stringify(snapshot)).toBe(before);
 });
 test('Отвергает незакрытую свечу и несогласованный ATR',()=>{
  expect(()=>runGorynychResearch({candles:[{...candles[0],closed:false}],atr:[1],sourceId:'x',timeframe:'H1'},config)).toThrow();
  expect(()=>runGorynychResearch({candles,atr:[1],sourceId:'x',timeframe:'H1'},config)).toThrow();
 });
 test('Не подменяет отсутствующие ATR и метаданные',()=>{
  const result=runGorynychResearch({candles,atr:values.map(()=>null),sourceId:'x',timeframe:'H1'},config);
  expect(result.benchmark.rows.find(r=>r.method==='atr-adaptive')?.confirmedABC).toBe(0);
  expect(()=>runGorynychResearch({candles,atr:values.map(()=>1),sourceId:'',timeframe:'H1'},config)).toThrow();
 });
});

describe('Горыныч: безопасный исследовательский вход',()=>{
 test('ATR строится из закрытых свечей без внешнего ряда',()=>{
  const result=runGorynychResearchWithCausalATR({candles,sourceId:'fixture',timeframe:'H1'},config,3);
  expect(result.candleCount).toBe(candles.length);
  expect(result.benchmark.rows).toHaveLength(5);
 });
 test('Некорректный период ATR не маскируется',()=>{
  expect(()=>runGorynychResearchWithCausalATR({candles,sourceId:'fixture',timeframe:'H1'},config,0)).toThrow();
 });
});
