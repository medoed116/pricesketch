import {describe,expect,test} from 'bun:test';
import {scanConfirmedZigZag} from '../src/gorynych/confirmed-zigzag';
const values=[5,10,8,3,6,11,8,2,6,12,8,3];
const bars=values.map((v,index)=>({index,high:v+0.5,low:v-0.5,closed:true as const,availableAt:index+1}));
describe('Горыныч: подтверждённый ZigZag',()=>{
 test('Публикует только подтверждённые вершины и ABC',()=>{
  const x=scanConfirmedZigZag(bars,4);
  expect(x.pivots.length).toBeGreaterThanOrEqual(3);
  for(const p of x.pivots) expect(p.confirmationIndex).toBeGreaterThan(p.index);
  for(const p of x.patterns) expect(p.firstDecisionIndex).toBeGreaterThan(p.confirmedIndex);
 });
 test('При добавлении свечей опубликованные вершины и модели не исчезают',()=>{
  for(let n=2;n<bars.length;n++){
   const before=scanConfirmedZigZag(bars.slice(0,n),4);
   const after=scanConfirmedZigZag(bars.slice(0,n+1),4);
   for(const p of before.pivots) expect(after.pivots).toContainEqual(p);
   for(const p of before.patterns) expect(after.patterns).toContainEqual(p);
  }
 });
 test('Нет разворота — нет подтверждённой вершины',()=>{
  const monotone=[1,2,3,4,5].map((v,index)=>({index,high:v,low:v,closed:true as const,availableAt:index+1}));
  expect(scanConfirmedZigZag(monotone,2).pivots).toHaveLength(0);
 });
 test('Отвергает невалидные параметры и свечи',()=>{
  expect(()=>scanConfirmedZigZag(bars,0)).toThrow();
  expect(()=>scanConfirmedZigZag([bars[1],bars[0]],4)).toThrow();
 });
});
