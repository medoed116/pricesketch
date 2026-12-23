import {describe,expect,test} from 'bun:test';
import {benchmarkSearchMethods} from '../src/gorynych/search-benchmark';
const highs=[5,10,7,6,7,9,8,7,8,12,8,7,11,7,6,13,9,7,12,8];
const lows=[4,8,5,1,5,7,6,5,6,10,6,5,9,5,4,11,7,5,10,6];
const bars=highs.map((high,index)=>({index,high,low:lows[index],closed:true as const,availableAt:index+1,atr:1}));
const config={fixedRadius:1,adaptiveRadius:1,minimumProminenceATR:0.5,zigzagReversal:4,scaleRadii:[1,2],minimumAgreement:2};
describe('Горыныч: честное сравнение вариантов поиска',()=>{
 test('Все варианты получают одну и ту же историю, без вымышленных торговых результатов',()=>{
  const result=benchmarkSearchMethods(bars,config);
  expect(result.rows.map(r=>r.method)).toEqual(['fixed-radius','atr-adaptive','confirmed-zigzag','multiscale-radius-1','multiscale-radius-2']);
  for(const row of result.rows){
   expect(row.confirmedABC).toBeGreaterThanOrEqual(0);
   expect(row.firstDecisionIndices).toHaveLength(row.confirmedABC);
  }
 });
 test('Исторические подтверждения не становятся доступными раньше времени',()=>{
  const result=benchmarkSearchMethods(bars,config);
  for(const c of result.consensus) {
   expect(c.firstDecisionIndex).toBeGreaterThan(c.confirmedIndex);
   expect(c.availableAt).toBeLessThanOrEqual(bars[bars.length-1].availableAt);
  }
 });
 test('Неверная конфигурация консенсуса явно отвергается',()=>{
  expect(()=>benchmarkSearchMethods(bars,{...config,minimumAgreement:99})).toThrow();
 });
});

describe('Горыныч: защита от псевдонезависимых голосов',()=>{
 test('ATR и многомасштабные радиусы не создают консенсус без ZigZag',()=>{
  const result=benchmarkSearchMethods(bars,{...config,zigzagReversal:1e9,minimumAgreement:2});
  expect(result.consensus).toHaveLength(0);
 });
 test('Три голоса недоступны при двух независимых семьях',()=>{
  expect(()=>benchmarkSearchMethods(bars,{...config,minimumAgreement:3})).toThrow();
 });
});
