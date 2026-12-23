import { describe, expect, test } from 'bun:test';
import { compareSearchVariants } from '../src/gorynych/compare-search';
import type { ConfirmedABC } from '../src/gorynych/abc';
const pattern=(id:string,shift=0):ConfirmedABC=>({id,
  anchors:{direction:'bearish',a:{index:1+shift,price:10},b:{index:2+shift,price:1},c:{index:3+shift,price:8}},
  confirmedIndex:4+shift,firstDecisionIndex:5+shift,availableAt:6+shift});
describe('Горыныч: честное сравнение вариантов поиска',()=>{
  test('Одинаковая геометрия считается общей даже при разных ID',()=>{
    const x=compareSearchVariants([
      {name:'radius-1',patterns:[pattern('a'),pattern('b',2)]},
      {name:'radius-2',patterns:[pattern('different-id')]},
    ],0,20);
    expect(x[0]).toMatchObject({count:2,uniqueGeometry:2,sharedWithAll:1});
    expect(x[1]).toMatchObject({count:1,sharedWithAll:1});
  });
  test('Модель за пределами окна не попадает в статистику',()=>{
    const x=compareSearchVariants([{name:'r',patterns:[pattern('a'),pattern('b',30)]}],0,10);
    expect(x[0]).toMatchObject({count:1,firstDecisionIndex:5,lastDecisionIndex:5});
  });
  test('Не допускает дубли геометрии и названия',()=>{
    expect(()=>compareSearchVariants([{name:'r',patterns:[pattern('a'),pattern('b')]}],0,10)).toThrow();
    expect(()=>compareSearchVariants([{name:'r',patterns:[]},{name:'r',patterns:[]}],0,10)).toThrow();
  });
  test('Пустой набор моделей не превращается в нулевую эффективность',()=>{
    const x=compareSearchVariants([{name:'r',patterns:[]}],0,10);
    expect(x[0].firstDecisionIndex).toBeNull();
    expect(x[0].sharedWithAll).toBe(0);
  });
});
