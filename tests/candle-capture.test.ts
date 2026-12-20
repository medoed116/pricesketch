import { expect, test } from 'bun:test';
import { captureCandles, captureThree, captureIndex, captureMatches, captureBounds } from '../src/drawings/candle-capture';
import type { Transform } from '../src/drawings/shapes';
const bars = Array.from({length: 25}, (_, i) => ({time: 1000 + i * 60, open: i+10.125, high: i+12.5, low: i+9.25, close: i+11.375, volume: 1}));
test('Захват трёх свечей сохраняет точные OHLC и порядок', () => {
  const result = captureThree(bars, 'TEST', '1m', 3)!;
  expect(result.bars).toEqual(bars.slice(2,5).map(({volume,...bar})=>({...bar, provisional:false})));
  expect(captureThree(bars,'TEST','1m',0)).toBeUndefined();
  expect(captureThree(bars,'TEST','1m',24)).toBeUndefined();
  expect(captureThree(bars,'TEST','1m',23)?.bars.at(-1)?.provisional).toBe(true);
});
test('Диапазон в обе стороны, границы истории, лимит и пустая область', () => {
  expect(captureCandles(bars,'TEST','1m',7,3)).toEqual(captureCandles(bars,'TEST','1m',3,7));
  expect(captureCandles(bars,'TEST','1m',3,7)?.bars.length).toBe(5);
  expect(captureCandles(bars,'TEST','1m',3,3)?.bars.length).toBe(1);
  expect(captureCandles(bars,'TEST','1m',0,19)?.bars.length).toBe(20);
  for(const [a,b] of [[-1,2],[0,20],[0,25],[1.5,3],[NaN,3]]) expect(captureCandles(bars,'TEST','1m',a,b)).toBeUndefined();
  expect(captureIndex(bars,'1m',bars[3].time+12)).toBe(3);
  expect(captureIndex(bars,'1m',bars[0].time-60)).toBeUndefined();
  expect(captureIndex(bars,'1m',bars.at(-1)!.time+60)).toBeUndefined();
});
test('Снимок не меняется при обновлении источника, несовпадение обнаруживается', () => {
  const source=bars.map(b=>({...b}));
  const snapshot=captureThree(source,'TEST','1m',3)!;
  expect(captureMatches(snapshot,source)).toBe(true);
  source[3].close+=.125;
  expect(snapshot.bars[1].close).toBe(bars[3].close);
  expect(captureMatches(snapshot,source)).toBe(false);
  expect(captureMatches(snapshot,bars.filter((_,i)=>i!==3))).toBe(false);
  expect(captureMatches(snapshot,bars.slice(1))).toBe(true);
  expect(captureCandles([{...bars[0],high:0}],'TEST','1m',0,0)).toBeUndefined();
});
test('Рамка следует за прежними свечами при зуме и панорамировании',()=>{
  const snapshot=captureThree(bars,'TEST','1m',3)!;
  for(const [spacing,scale,offset] of [[10,2,30],[40,5,-50],[5,1,100]]){
    const transform={bars,barSpacing:spacing,point:(p:{time:number;price:number})=>({x:(p.time-1000)/60*spacing+offset,y:200-p.price*scale})} as unknown as Transform;
    const bound=captureBounds(snapshot,transform)!;
    expect(bound.left).toBe(offset+1.5*spacing);
    expect(bound.right).toBe(offset+4.5*spacing);
    expect(bound.xs).toEqual([2,3,4].map(i=>offset+i*spacing));
  }
});
