import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeSettlementArchive, projectSettlementHistory } from '../src/data/settlement-projection';
import { moscowTimeToUnixSeconds } from '../src/data/moscow-time';
const now = Date.parse('2026-12-22T17:00:00Z');
const days = ['2026-12-02','2026-12-04','2026-12-11','2026-12-21'];
const prices = [2402.4,2362.85,2322.35,2238.8];
const base = [
  [2394.35,2412.7,2384.15,2386,442],
  [2393.25,2395.35,2355.9,2363.55,321],
  [2349.5,2355,2316.75,2334.35,1010],
  [2278.65,2281.25,2232,2232.1,3017],
];
const raw = days.map((day,i)=>Object.freeze({time:moscowTimeToUnixSeconds(day+' 00:00:00'), open:base[i][0], high:base[i][1], low:base[i][2], close:base[i][3], volume:base[i][4]}));
const cols = ['TRADEDATE','SECID','BOARDID','CLOSE','SETTLEPRICE'];
const rows = days.map((day,i)=>[day,'MMM7','RFUD',base[i][3],prices[i]]);
const archive = (data: unknown[] = rows, columns = cols) => decodeSettlementArchive({history:{columns,data}},'MMM7','2026-12-01','2026-12-22',now);

test('actual MMM7 samples: only close changes to exchange settlement; original OHLCV is untouched', ()=>{
 const before=JSON.stringify(raw); const p=projectSettlementHistory(raw,archive(),'MMM7','D',now);
 assert.equal(p.status,'ready'); if(p.status!=='ready') throw Error(p.reason);
 assert.deepEqual(p.candles.map(c=>c.close),prices);
 assert.deepEqual(p.candles.map(({close,...other})=>other),raw.map(({close,...other})=>other));
 assert.equal(JSON.stringify(raw),before); assert.equal(p.provisionalRaw,false);
 assert.ok(raw[0].close<raw[0].open && p.candles[0].close>p.candles[0].open);
});
test('four-day fixture leaves 21 December open and volume unchanged, not falsely identical to TV',()=>{
 const p=projectSettlementHistory(raw,archive(),'MMM7','D',now);
 assert.equal(p.status,'ready'); if(p.status!=='ready') throw Error(p.reason);
 assert.equal(p.candles[3].open,2278.65); assert.equal(p.candles[3].volume,3017);
});
test('weekly/monthly use settlement of last date, preserve observed extrema and summed volume',()=>{
 const a=archive(), w=projectSettlementHistory(raw,a,'MMM7','W',now), m=projectSettlementHistory(raw,a,'MMM7','M',now);
 if(w.status!=='ready'||m.status!=='ready') throw Error('projection unavailable');
 assert.equal(w.candles[0].close,2362.85); assert.equal(m.candles[0].close,2238.8);
 assert.equal(m.candles[0].high,2412.7); assert.equal(m.candles[0].low,2232); assert.equal(m.candles[0].volume,4790);
});
test('current day raw close retained with explicit provisional status; settlement not used yet',()=>{
 const current={...raw[3],time:moscowTimeToUnixSeconds('2026-12-22 00:00:00')};
 const a=archive([...rows,['2026-12-22','MMM7','RFUD',2232.1,2238.8]]);
 assert.equal(a.prices.has('2026-12-22'),false);
 const p=projectSettlementHistory([...raw,current],a,'MMM7','D',now);
 if(p.status!=='ready') throw Error(p.reason);
 assert.equal(p.provisionalRaw,true); assert.equal(p.candles.at(-1)?.close,current.close);
});
test('missing/null, wrong identity, future archive, out-of-range settlement block projection',()=>{
 assert.equal(projectSettlementHistory(raw,archive(rows.slice(1)),'MMM7','D',now).status,'unavailable');
 assert.equal(projectSettlementHistory(raw,archive([[...rows[0].slice(0,4),null],...rows.slice(1)]),'MMM7','D',now).status,'unavailable');
 assert.equal(projectSettlementHistory(raw,archive(),'MMH7','D',now).status,'unavailable');
 assert.equal(projectSettlementHistory(raw,{...archive(),observedAt:now+1},'MMM7','D',now).status,'unavailable');
 assert.equal(projectSettlementHistory(raw,archive([[...rows[0].slice(0,4),2500],...rows.slice(1)]),'MMM7','D',now).status,'unavailable');
});
test('duplicate, invalid date, wrong contract/board and missing schema are rejected',()=>{
 for(const data of [[...rows,rows[0]],[['2026-12-32','MMM7','RFUD',1,1]],[['2026-12-02','MMH7','RFUD',1,1]],[['2026-12-02','MMM7','OTHER',1,1]],[['2026-12-02','MMM7','RFUD',1,-1]]]) assert.throws(()=>archive(data));
 assert.throws(()=>archive(rows,cols.slice(0,4)));
});
test('unsorted, intraday, future and all-provisional input cannot pass',()=>{
 const a=archive();
 for(const input of [[raw[1],raw[0]],[{...raw[0],time:raw[0].time+60}],[{...raw[0],time:moscowTimeToUnixSeconds('2026-12-23 00:00:00')}],[{...raw[0],time:moscowTimeToUnixSeconds('2026-12-22 00:00:00')}]]){
  assert.equal(projectSettlementHistory(input,a,'MMM7','D',now).status,'unavailable');
 }
});
