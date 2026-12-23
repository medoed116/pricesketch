import {describe,expect,test} from 'bun:test';
import {projectGorynychChart} from '../src/gorynych/chart-projection';
import type {CombinedABC} from '../src/gorynych/combined-search';
const model:CombinedABC={
 id:'abc-1',geometry:{direction:'bearish',a:{index:0,price:120},b:{index:10,price:80},c:{index:20,price:110}},
 sourceMethods:['fixed-radius','confirmed-zigzag'],confirmedIndex:23,firstDecisionIndex:24,availableAt:2400,
};
describe('Горыныч: геометрия графика',()=>{
 test('Не показывает модель до первого разрешённого решения',()=>{
  expect(projectGorynychChart([model],23,2500)).toEqual([]);
  expect(projectGorynychChart([model],24,2399)).toEqual([]);
  expect(projectGorynychChart([model],24,2400)).toHaveLength(1);
 });
 test('Строит уровни, зоны и кривые по исходным индексам',()=>{
  const [p]=projectGorynychChart([model],24,2400);
  [85.28,78.56,70,54.72].forEach((expected,i)=>expect(p.levels[i].price).toBeCloseTo(expected,10));
  [23.82,26.18,30,36.18].forEach((expected,i)=>expect(p.timeMarkers[i].index).toBeCloseTo(expected,10));
  expect(p.zones.map(z=>z.zone)).toEqual([1,2,3]);
  expect(p.curves).toHaveLength(33);
  expect(p.curves[0].index).toBeCloseTo(23.82);
  expect(p.curves.at(-1)!.index).toBeCloseTo(36.18);
  for(const point of p.curves)expect(Number.isFinite(point.green)&&Number.isFinite(point.red)).toBe(true);
  expect(projectGorynychChart([model],24,2400,2)[0].curves).toHaveLength(2);
  expect(projectGorynychChart([model],24,2400,256)[0].curves).toHaveLength(256);
 });
 test('Не мутирует вход и отклоняет дубли и неверную дискретизацию',()=>{
  const before=JSON.stringify(model);
  expect(()=>projectGorynychChart([model,model],24,2400)).toThrow();
  expect(()=>projectGorynychChart([model],24,2400,1)).toThrow();
  expect(JSON.stringify(model)).toBe(before);
 });
});
