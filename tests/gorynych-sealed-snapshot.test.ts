import {describe,expect,test} from 'bun:test';
import {sealCalendarVerifiedSnapshot} from '../src/gorynych/sealed-snapshot';
const candle=(index:number,time:number)=>({index,time,open:10,high:12,low:9,close:11,volume:1,closed:true});
describe('Горыныч: неизменяемый снимок с проверенным календарём',()=>{
 test('Принимает только завершённые интервалы и не меняет вход',()=>{
  const bars=[candle(0,100),candle(1,300)];
  const sealed=sealCalendarVerifiedSnapshot({candles:bars,intervals:[{start:100,endExclusive:200},{start:300,endExclusive:400}],
   observationTime:400,sourceId:'MOEX-ISS',calendarId:'fixture-calendar'});
  expect(sealed.verifiedClosedThrough).toBe(400);
  expect(Object.isFrozen(sealed.candles[0])).toBe(true);
  expect(sealed.candles[0]).not.toBe(bars[0]);
 });
 test('Открытый интервал не проходит исследовательский шлюз',()=>{
  expect(()=>sealCalendarVerifiedSnapshot({candles:[candle(0,100)],
   intervals:[{start:100,endExclusive:200}],observationTime:199,sourceId:'MOEX',calendarId:'fixture'})).toThrow();
 });
 test('Неизвестный календарь не выдаётся за подтверждённый',()=>{
  expect(()=>sealCalendarVerifiedSnapshot({candles:[candle(0,100)],
   intervals:[{start:100,endExclusive:200}],observationTime:200,sourceId:'MOEX',calendarId:''})).toThrow();
 });
});
