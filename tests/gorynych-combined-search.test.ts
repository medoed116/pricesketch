import {describe,expect,test} from 'bun:test';
import {combineConfirmedABC,availableCombinedABC} from '../src/gorynych/combined-search';
import type {ConfirmedABC} from '../src/gorynych/abc';
const p=(id:string,confirmedIndex=6):ConfirmedABC=>({id,anchors:{
 direction:'bearish',a:{index:1,price:10},b:{index:2,price:1},c:{index:3,price:8}},
 confirmedIndex,firstDecisionIndex:confirmedIndex+1,availableAt:confirmedIndex+10});
describe('Горыныч: комбинированный поиск ABC',()=>{
 test('Совпадение геометрии двух методов не зависит от их ID',()=>{
  const x=combineConfirmedABC([{method:'radius',patterns:[p('a')]},{method:'zigzag',patterns:[p('b',9)]}],2);
  expect(x).toHaveLength(1);
  expect(x[0]).toMatchObject({confirmedIndex:9,firstDecisionIndex:10,availableAt:19});
  expect(x[0].sourceMethods).toEqual(['radius','zigzag']);
 });
 test('Единственный метод не создаёт ложного консенсуса',()=>{
  expect(combineConfirmedABC([{method:'a',patterns:[p('a')]},{method:'b',patterns:[]}],2)).toEqual([]);
 });
 test('Не допускает повторов и бессмысленного порога',()=>{
  expect(()=>combineConfirmedABC([{method:'a',patterns:[p('a')]},{method:'a',patterns:[p('b')]}],2)).toThrow();
  expect(()=>combineConfirmedABC([{method:'a',patterns:[p('a'),p('b')]},{method:'b',patterns:[]}],2)).toThrow();
  expect(()=>combineConfirmedABC([{method:'a',patterns:[]}],2)).toThrow();
 });
 test('Не открывает доступ до самого позднего подтверждения',()=>{
  const x=combineConfirmedABC([{method:'a',patterns:[p('a',6)]},{method:'b',patterns:[p('b',12)]}],2);
  expect(x[0].firstDecisionIndex).toBe(13);
  expect(x[0].availableAt).toBe(22);
 });
});

describe('Горыныч: причинность консенсуса',()=>{
 test('Нельзя показать консенсус до подтверждения последнего алгоритма',()=>{
  const x=combineConfirmedABC([{method:'fixed',patterns:[p('a',6)]},{method:'zigzag',patterns:[p('b',12)]}],2);
  expect(availableCombinedABC(x,12,22)).toHaveLength(0);
  expect(availableCombinedABC(x,13,21)).toHaveLength(0);
  expect(availableCombinedABC(x,13,22)).toEqual(x);
 });
 test('Полная история не открывает будущие консенсусы в прошлом',()=>{
  const full=combineConfirmedABC([{method:'fixed',patterns:[p('a',6)]},{method:'zigzag',patterns:[p('b',12)]}],2);
  for(let i=0;i<13;i++) expect(availableCombinedABC(full,i,100)).toEqual([]);
 });
 test('Невалидный момент решения не допускается',()=>{
  expect(()=>availableCombinedABC([],NaN,1)).toThrow();
  expect(()=>availableCombinedABC([],1,Infinity)).toThrow();
 });
});
