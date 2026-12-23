import { scanFixedRadius } from '../src/gorynych/scan-fixed-radius';
import { scanATRAdaptive } from '../src/gorynych/atr-adaptive';
import type { PivotBar } from '../src/gorynych/scan-fixed-radius';
import type { ATRBar } from '../src/gorynych/atr-adaptive';
import { describe, expect, test } from 'bun:test';
const high=[5,10,7,6,7,9,8,7,8,12,8,7,11,7,6,13,9,7,12,8];
const low =[4,8,5,1,5,7,6,5,6,10,6,5,9,5,4,11,7,5,10,6];
const bars: PivotBar[]=high.map((h,index)=>({index,high:h,low:low[index],closed:true,availableAt:index+1}));
const atr: ATRBar[]=bars.map(b=>({...b,atr:1}));
describe('Горыныч: инвариантность подтверждённой истории при поступлении свечей',()=>{
  test('Фиксированный радиус: ни одна ранее подтверждённая модель не исчезает',()=>{
    const all=scanFixedRadius(bars,1);
    for(let n=3;n<=bars.length;n++){
      const previous=scanFixedRadius(bars.slice(0,n),1);
      const current=scanFixedRadius(bars.slice(0,Math.min(n+1,bars.length)),1);
      for(const p of previous.patterns) expect(current.patterns).toContainEqual(p);
      for(const pivot of previous.pivots) expect(current.pivots).toContainEqual(pivot);
    }
    expect(all.patterns.length).toBeGreaterThan(0);
  });
  test('ATR-вариант: подтверждённые события остаются при продлении истории',()=>{
    for(let n=3;n<atr.length;n++){
      const previous=scanATRAdaptive(atr.slice(0,n),1,0.5);
      const current=scanATRAdaptive(atr.slice(0,n+1),1,0.5);
      for(const p of previous.patterns) expect(current.patterns).toContainEqual(p);
      for(const pivot of previous.pivots) expect(current.pivots).toContainEqual(pivot);
    }
  });
});
