import {describe,expect,test} from 'bun:test';
import {verifyClosedCandleIntervals} from '../src/gorynych/verified-closure';
const candle=(index:number,time:number)=>({index,time,open:10,high:11,low:9,close:10,volume:1,closed:true});
describe('Горыныч: подтверждение закрытия свечей',()=>{
 test('Принимает закрытые интервалы с торговым перерывом',()=>{
  const bars=[candle(0,100),candle(1,500)];
  expect(verifyClosedCandleIntervals(bars,[{start:100,endExclusive:200},{start:500,endExclusive:600}],600))
    .toEqual({verifiedClosedThrough:600,candleCount:2});
 });
 test('Отвергает ещё открытую свечу',()=>{
  expect(()=>verifyClosedCandleIntervals([candle(0,100)],[{start:100,endExclusive:200}],199)).toThrow();
 });
 test('Отвергает перекрытие и неверную временную привязку',()=>{
  expect(()=>verifyClosedCandleIntervals([candle(0,100),candle(1,150)],
    [{start:100,endExclusive:200},{start:150,endExclusive:250}],300)).toThrow();
  expect(()=>verifyClosedCandleIntervals([candle(0,100)],[{start:101,endExclusive:200}],300)).toThrow();
 });
 test('Отвергает отсутствующий календарь',()=>{
  expect(()=>verifyClosedCandleIntervals([candle(0,100)],[],300)).toThrow();
 });
});
