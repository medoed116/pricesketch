import {describe,expect,test} from 'bun:test';
import {auditOutOfSampleStability} from '../src/gorynych/stability-audit';
describe('Горыныч: устойчивость на независимых блоках',()=>{
 test('Учитывает неудачные периоды и не маскирует их общим плюсом',()=>{
  const x=auditOutOfSampleStability([
   {id:'a',startIndex:0,endIndexExclusive:100,tradeCount:10,netPnl:100},
   {id:'b',startIndex:100,endIndexExclusive:200,tradeCount:8,netPnl:-80},
   {id:'c',startIndex:200,endIndexExclusive:300,tradeCount:3,netPnl:10},
  ]);
  expect(x.totalNetPnl).toBe(30);
  expect(x.negativeBlocks).toBe(1);
  expect(x.worstBlockNetPnl).toBe(-80);
  expect(x.positiveBlockFraction).toBeCloseTo(2/3);
 });
 test('Нет сделок — нет статистически осмысленной доли успешных блоков',()=>{
  expect(auditOutOfSampleStability([]).positiveBlockFraction).toBeNull();
  expect(auditOutOfSampleStability([{id:'a',startIndex:0,endIndexExclusive:1,tradeCount:0,netPnl:0}]).worstBlockNetPnl).toBeNull();
 });
 test('Перекрытие, повторы и прибыль без сделок отвергаются',()=>{
  const a={id:'a',startIndex:0,endIndexExclusive:10,tradeCount:1,netPnl:1};
  expect(()=>auditOutOfSampleStability([a,{...a,id:'b',startIndex:9,endIndexExclusive:20}])).toThrow();
  expect(()=>auditOutOfSampleStability([a,a])).toThrow();
  expect(()=>auditOutOfSampleStability([{...a,tradeCount:0}])).toThrow();
 });
});
