import { mkdir, writeFile } from 'node:fs/promises';
import { getCandles } from '../src/data/moex';
import { aggregateCandles } from '../src/data/aggregate';
import { disputedTenMinuteWindows, verifiedFibonacciCandles } from './fibonacci-integrity';
import { shiftDate } from './market-moex';

const today = new Date().toISOString().slice(0, 10);
const from = shiftDate(today, -7);
const [minuteRaw, tenRaw] = await Promise.all([
  getCandles('SBER', '1m', from, today, 'shares'),
  getCandles('SBER', '10m', from, today, 'shares'),
]);
const minutes = [...new Map(minuteRaw.map(c => [c.time, c])).values()].sort((a,b)=>a.time-b.time);
const native = [...new Map(tenRaw.map(c => [c.time, c])).values()].sort((a,b)=>a.time-b.time);
if (minutes.length < 100 || native.length < 10) throw new Error('Insufficient independent MOEX 1m/10m observations');
const disputes = disputedTenMinuteWindows(minutes, native);
const comparable = native.filter(c => c.time >= minutes[0].time && c.time + 540 <= minutes.at(-1)!.time);
const frames = ['2m','3m','8m','13m','21m','34m','55m','89m','144m','233m','377m','610m','987m'] as const;
const results = frames.map(frame => {
  const bars = verifiedFibonacciCandles(minutes,native,frame,disputes,true);
  const reference = new Map(aggregateCandles(minutes,frame).map(c=>[c.time,c]));
  const bad = bars.filter(c=>JSON.stringify(c)!==JSON.stringify(reference.get(c.time)));
  return {frame, bars:bars.length, invalid:bad.length, latest:bars.at(-1)?.time ?? null};
});
const report={instrument:'SBER',source:'independently fetched MOEX ISS 1m and 10m',from,today,
  minutes:minutes.length,nativeTen:native.length,comparableTen:comparable.length,
  disputedTen:disputes.size,disputedExamples:[...disputes].slice(0,20),results};
await mkdir('reports/fibonacci-live',{recursive:true});
await writeFile('reports/fibonacci-live/moex-audit.json',JSON.stringify(report,null,2));
console.log(JSON.stringify(report,null,2));
if(comparable.length<10 || disputes.size>0 || results.some(r=>r.invalid>0 || r.bars===0))
  throw new Error('Live MOEX audit did not pass; see report artifact');
