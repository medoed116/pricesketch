import { expect, test } from 'bun:test';
import { selectCapture } from '../src/drawings/auxiliary-capture';
import { captureMatches } from '../src/drawings/candle-capture';
import type { MoexCandle } from '../src/data/moex';
const bars:MoexCandle[]=Array.from({length:25},(_,i)=>({time:1700000000+i*300,open:100+i,high:104+i,low:98+i,close:102+i,volume:10}));
test('three candle capture uses the actual pane data and copies OHLC',()=>{
  const result=selectCapture({tool:'capture-three'},bars,'SBER','5m',bars[23].time);
  expect(result.kind).toBe('complete');
  if(result.kind!=='complete')throw Error('capture missing');
  expect(result.snapshot.ticker).toBe('SBER');
  expect(result.snapshot.frame).toBe('5m');
  expect(result.snapshot.bars.map(b=>b.time)).toEqual(bars.slice(22).map(b=>b.time));
  expect(result.snapshot.bars[2].provisional).toBe(true);
  expect(result.snapshot.bars[1].open).toBe(bars[23].open);
  expect(captureMatches(result.snapshot,bars)).toBe(true);
  expect(captureMatches(result.snapshot,bars.map((b,i)=>i===23?{...b,close:b.close+1}:b))).toBe(false);
  expect(selectCapture({tool:'capture-three'},bars,'SBER','5m',bars[0].time).kind).toBe('invalid');
});
test('range survives history prepend by exact timestamp; reverse endpoints and limits',()=>{
  const a=selectCapture({tool:'capture-range'},bars,'SBER','5m',bars[10].time);
  if(a.kind!=='pending')throw Error('missing pending selection');
  const earlier={...bars[0],time:bars[0].time-300};
  const b=selectCapture(a.selection,[earlier,...bars],'SBER','5m',bars[7].time);
  if(b.kind!=='complete')throw Error('missing capture');
  expect(b.snapshot.bars.map(b=>b.time)).toEqual(bars.slice(7,11).map(b=>b.time));
  expect(selectCapture(a.selection,bars.slice(11),'SBER','5m',bars[15].time).kind).toBe('invalid');
  expect(selectCapture({tool:'capture-range',firstTime:bars[0].time},bars,'SBER','5m',bars[20].time).kind).toBe('invalid');
});
