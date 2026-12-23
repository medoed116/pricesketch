import {describe,expect,test} from 'bun:test';
import {curveFactors,indexAt,priceAt,rectangularZone,ZONES} from '../src/gorynych/math';
import type {ABC} from '../src/gorynych/math';

/** Зафиксированная реконструкция; НЕ доказательство авторской формулы. */
const bearish:ABC={a:{index:10,price:110},b:{index:20,price:90},c:{index:30,price:105},direction:'bearish'};
const bullish:ABC={a:{index:10,price:90},b:{index:20,price:110},c:{index:30,price:95},direction:'bullish'};
describe('Горыныч: эталонная геометрия реконструкции',()=>{
 test('Цена и время независимы, зеркальные модели симметричны',()=>{
  for(const k of [0.618,0.786,1,1.382]){
   expect(priceAt(bearish,k)).toBeCloseTo(105-20*k,10);
   expect(priceAt(bullish,k)).toBeCloseTo(95+20*k,10);
   expect(priceAt(bearish,k)+priceAt(bullish,k)).toBeCloseTo(200,10);
  }
  for(const q of [0.382,0.618,1,1.618]){
   expect(indexAt(bearish,q)).toBeCloseTo(30+10*q,10);
   expect(indexAt(bullish,q)).toBeCloseTo(30+10*q,10);
  }
 });
 test('Кривые проходят три опорных узла с округлением исходных коэффициентов',()=>{
  const nodes=[[0.382,1,1.382],[1,0.786,1],[1.618,0.618,0.786]];
  for(const [q,green,red] of nodes){
   const actual=curveFactors(q);
   expect(actual.green).toBeCloseTo(green,2);
   expect(actual.red).toBeCloseTo(red,2);
  }
 });
 test('Промежуточная точка отличается от линейной интерполяции',()=>{
  const k=curveFactors(0.691);
  expect(k.green).toBeCloseTo(0.88725,3);
  expect(k.red).toBeCloseTo(1.17,2);
 });
 test('Граница q=0.618 относится только ко второй зоне',()=>{
  expect(rectangularZone(bearish,0.618)?.zone).toBe(2);
  expect(rectangularZone(bearish,1)?.zone).toBe(3);
  expect(rectangularZone(bearish,1.618)?.zone).toBe(3);
  expect(rectangularZone(bearish,0.3819)).toBeNull();
  expect(ZONES).toHaveLength(3);
 });
});
