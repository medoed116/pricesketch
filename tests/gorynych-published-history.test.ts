import {describe,expect,test} from 'bun:test';
import {assemblePublishedHistory} from '../src/gorynych/published-history';
import type {MarketPage} from '../src/data/market';
const candle=(time:number)=>({time,open:10,high:12,low:9,close:11,volume:1});
const page=(times:number[],pages=2):MarketPage=>({dataVersion:10,updatedAt:'2026-12-23T00:00:00Z',pages,candles:times.map(candle)});
describe('Горыныч: опубликованная история PriceSketch',()=>{
 test('Полные согласованные страницы преобразуются без изменения OHLCV',()=>{
  const p=[page([100,200]),page([300,400])];
  const before=JSON.stringify(p);
  const x=assemblePublishedHistory(p);
  expect(x.candles.map(c=>c.time)).toEqual([100,200,300,400]);
  expect(x.candles[2].high).toBe(12);
  expect(JSON.stringify(p)).toBe(before);
 });
 test('Отвергает неполную историю и несовпадение версий',()=>{
  expect(()=>assemblePublishedHistory([page([100])])).toThrow();
  expect(()=>assemblePublishedHistory([page([100]),{...page([200]),dataVersion:11}])).toThrow();
 });
 test('Не склеивает пересекающиеся или нарушающие порядок страницы',()=>{
  expect(()=>assemblePublishedHistory([page([100,200]),page([200,300])])).toThrow();
  expect(()=>assemblePublishedHistory([page([300]),page([100])])).toThrow();
 });
 test('Не принимает свечи за доказанной границей закрытия',()=>{
  expect(()=>assemblePublishedHistory([page([100,200]),page([300,400])],300)).toThrow();
  expect(()=>assemblePublishedHistory([page([100,200]),page([300,400])],400)).toThrow();
  expect(assemblePublishedHistory([page([100,200]),page([300,400])],401).candles).toHaveLength(4);
  expect(()=>assemblePublishedHistory([page([100],1)],NaN)).toThrow();
 });
 test('Не принимает повреждённые свечи',()=>{
  expect(()=>assemblePublishedHistory([page([100],1)] )).not.toThrow();
  expect(()=>assemblePublishedHistory([{...page([100],1),candles:[{...candle(100),low:15}]}])).toThrow();
 });
});
