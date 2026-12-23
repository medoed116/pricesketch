import {describe,expect,test} from 'bun:test';
import {splitConfirmedModels} from '../src/gorynych/model-split';
import type {ConfirmedABC} from '../src/gorynych/abc';
const model=(id:string,confirmedIndex:number,firstDecisionIndex=confirmedIndex+1):ConfirmedABC=>({
 id,anchors:{direction:'bearish',a:{index:1,price:10},b:{index:2,price:5},c:{index:3,price:8}},
 confirmedIndex,firstDecisionIndex,availableAt:firstDecisionIndex,
});
describe('Горыныч: хронологическое разделение подтверждённых моделей',()=>{
 test('Модель, подтверждённая до границы, но доступная после неё, исключается',()=>{
  const x=splitConfirmedModels([model('dev',50),model('cross',59,60),model('val',60),model('cross2',79,80),model('final',80)],0,100);
  expect(x.development).toEqual(['dev']);
  expect(x.validation).toEqual(['val']);
  expect(x.final).toEqual(['final']);
  expect(x.excluded).toEqual(['cross','cross2']);
 });
 test('Модель на последней свече исключается: будущей свечи решения нет',()=>{
  const x=splitConfirmedModels([model('last',99,100),model('valid',90,91)],0,100);
  expect(x.excluded).toContain('last');
  expect(x.final).toContain('valid');
 });
 test('Запрещены повторные ID и невозможные моменты подтверждения',()=>{
  expect(()=>splitConfirmedModels([model('a',10),model('a',20)],0,100)).toThrow();
  expect(()=>splitConfirmedModels([model('x',10,10)],0,100)).toThrow();
 });
});
