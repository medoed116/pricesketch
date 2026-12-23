import {describe,expect,test} from 'bun:test';
import {filterConfirmedImpulse} from '../src/gorynych/impulse-search';
import type {ConfirmedABC} from '../src/gorynych/abc';
const p:ConfirmedABC={id:'p',anchors:{direction:'bearish',
 a:{index:1,price:120},b:{index:3,price:100},c:{index:5,price:110}},
 confirmedIndex:7,firstDecisionIndex:8,availableAt:8};
describe('Горыныч: импульсный вариант поиска',()=>{
 test('Сравнивает AB с известным ATR без новых авторских коэффициентов',()=>{
  expect(filterConfirmedImpulse([{pattern:p,atrAtBConfirmation:5}],4)).toEqual([p]);
  expect(filterConfirmedImpulse([{pattern:p,atrAtBConfirmation:5}],4.1)).toEqual([]);
 });
 test('Неизвестный ATR не создаёт ложную модель',()=>{
  expect(filterConfirmedImpulse([{pattern:p,atrAtBConfirmation:null}],1)).toEqual([]);
 });
 test('Не меняет подтверждение и исходные координаты',()=>{
  const result=filterConfirmedImpulse([{pattern:p,atrAtBConfirmation:2}],1);
  expect(result[0]).toBe(p);
 });
 test('Дубли и некорректные значения отвергаются',()=>{
  expect(()=>filterConfirmedImpulse([{pattern:p,atrAtBConfirmation:2},{pattern:p,atrAtBConfirmation:2}],1)).toThrow();
  expect(()=>filterConfirmedImpulse([{pattern:p,atrAtBConfirmation:0}],1)).toThrow();
 });
});
