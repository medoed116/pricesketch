import { describe, expect, test } from 'bun:test';
import { scanMultipleScales, availableAtDecision } from '../src/gorynych/multi-scale';
const highs=[5,10,7,6,7,9,8,7,8,7,6,5];
const lows=[4,8,5,1,5,7,6,5,6,5,4,3];
const bars=highs.map((high,index)=>({index,high,low:lows[index],closed:true as const,availableAt:index+1}));
describe('Горыныч: независимые масштабы ABC',()=>{
  test('Каждый радиус рассчитывается отдельно, без склейки вершин',()=>{
    const scales=scanMultipleScales(bars,[1,2]);
    expect(scales.map(s=>s.radius)).toEqual([1,2]);
    expect(scales[0].patterns.length).toBeGreaterThan(0);
    expect(scales[1].patterns.length).toBeLessThanOrEqual(scales[0].patterns.length);
  });
  test('До подтверждения C модель недоступна',()=>{
    const scales=scanMultipleScales(bars,[1]);
    const p=scales[0].patterns[0];
    expect(availableAtDecision(scales,p.firstDecisionIndex-1,Infinity)[0].patterns).toHaveLength(0);
    expect(availableAtDecision(scales,p.firstDecisionIndex,p.availableAt)[0].patterns.some(x=>x.id===p.id)).toBe(true);
  });
  test('Повторные и некорректные масштабы отвергаются',()=>{
    expect(()=>scanMultipleScales(bars,[1,1])).toThrow();
    expect(()=>scanMultipleScales(bars,[])).toThrow();
    expect(()=>scanMultipleScales(bars,[0])).toThrow();
  });
});
