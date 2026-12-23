import { describe, expect, test } from 'bun:test';
import { scanATRAdaptive } from '../src/gorynych/atr-adaptive';
const high=[5,10,7,6,7,9,8,7,8], low=[4,8,5,1,5,7,6,5,6];
const bars=high.map((h,index)=>({index,high:h,low:low[index],atr:1,closed:true as const,availableAt:index+1}));
describe('Горыныч: ATR-адаптивный поиск ABC',()=>{
  test('Подтверждение не использует ещё не закрытые правые свечи',()=>{
    const before=scanATRAdaptive(bars.slice(0,6),1,0.5);
    const after=scanATRAdaptive(bars.slice(0,7),1,0.5);
    expect(before.patterns).toHaveLength(0);
    expect(after.patterns.some(p=>p.anchors.c.index===5)).toBe(true);
  });
  test('Повышение порога не увеличивает число локальных кандидатов',()=>{
    const loose=scanATRAdaptive(bars,1,0.5);
    const strict=scanATRAdaptive(bars,1,4);
    expect(strict.pivots.length).toBeLessThanOrEqual(loose.pivots.length);
  });
  test('Не подменяет отсутствующий ATR нулём',()=>{
    const missing=bars.map(b=>({...b,atr:null}));
    expect(scanATRAdaptive(missing,1,0.5).patterns).toHaveLength(0);
  });
  test('Невалидные ATR и параметры отвергаются',()=>{
    expect(()=>scanATRAdaptive(bars,0,1)).toThrow();
    expect(()=>scanATRAdaptive(bars,1,0)).toThrow();
    expect(()=>scanATRAdaptive([{...bars[0],atr:-1},...bars.slice(1)],1,1)).toThrow();
  });
});
