import {describe,expect,test} from 'bun:test';
import {causalWilderATR} from '../src/gorynych/causal-atr';
const candle=(index:number,high:number,low:number,close:number)=>({index,time:index+1,open:close,high,low,close,volume:1,closed:true});
const candles=[candle(0,12,8,10),candle(1,15,9,12),candle(2,14,10,11),candle(3,20,12,16)];
describe('Горыныч: причинный ATR',()=>{
 test('Первое ATR только после period закрытых свечей',()=>{
  const actual=causalWilderATR(candles,3);
  expect(actual.slice(0,2)).toEqual([null,null]);
  expect(actual[2]).toBeCloseTo(14/3,12);
  expect(actual[3]).toBeCloseTo(55/9,12);
 });
 test('Добавление будущей свечи не изменяет прошлый ATR',()=>{
  for(let n=1;n<=candles.length;n++){
   expect(causalWilderATR(candles.slice(0,n),2)).toEqual(causalWilderATR(candles,2).slice(0,n));
  }
 });
 test('Невалидный период и незакрытые свечи отвергаются',()=>{
  expect(()=>causalWilderATR(candles,0)).toThrow();
  expect(()=>causalWilderATR([{...candles[0],closed:false}],2)).toThrow();
 });
 test('Нулевой ATR не выдаётся за положительную волатильность',()=>{
  const flat=[candle(0,10,10,10),candle(1,10,10,10)];
  expect(causalWilderATR(flat,2)).toEqual([null,null]);
 });
});
