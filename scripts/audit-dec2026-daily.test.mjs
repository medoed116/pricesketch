import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareDaily, moscowDate, readPublished } from './audit-dec2026-daily.mjs';

const prices={open:100,high:110,low:90,close:105,volume:12};
const seconds=date=>Date.parse(date+'T00:00:00+03:00')/1000;
const published=date=>({time:seconds(date),...prices});
const iss=date=>({begin:date+' 00:00:00',end:date+' 23:59:59',...prices});
const snapshot=(candles,updatedAt='2026-12-22T22:00:00Z')=>({candles,updatedAt});
test('Moscow date and complete history distinguish match, real missing and differences',()=>{
  assert.equal(moscowDate(seconds('2026-12-21')),'2026-12-21');
  const raw=['2026-12-18','2026-12-19','2026-12-21'].map(iss);
  const local=snapshot([published('2026-12-18'),{...published('2026-12-21'),close:104},published('2026-12-22')]);
  const result=compareDaily('TEST',raw,local,Date.parse('2026-12-23T00:00:00Z'));
  assert.deepEqual(result.map(r=>r.status),['MATCH','MISSING_IN_HISTORY','DIFF_close','PUBLISHED_ONLY']);
});
test('Future trading date and snapshot before end are not final discrepancies',()=>{
  const c=iss('2026-12-21'), old=snapshot([], '2026-12-19T21:00:00Z');
  assert.equal(compareDaily('TEST',[c],old,Date.parse('2026-12-19T21:00:00Z'))[0].status,'PROVISIONAL_ISS');
  assert.equal(compareDaily('TEST',[c],old,Date.parse('2026-12-22T03:00:00Z'))[0].status,'SNAPSHOT_BEFORE_ISS_END');
  const partial={...iss('2026-12-22'),end:'2026-12-22 17:52:37'};
  assert.equal(compareDaily('TEST',[partial],old,Date.parse('2026-12-22T14:54:27Z'))[0].status,'PROVISIONAL_ISS');
});
test('Reject duplicates and invalid OHLCV instead of yielding misleading matches',()=>{
  const c=iss('2026-12-21');
  assert.throws(()=>compareDaily('TEST',[c,c],snapshot([]),Date.now()),/Дубликат/);
  assert.throws(()=>compareDaily('TEST',[{...c,volume:null}],snapshot([]),Date.now()),/OHLCV/);
});
test('Reads latest and earlier pages in chronological order and refuses mixed snapshots',async()=>{
  const candles=Array.from({length:501},(_,i)=>({time:seconds('2025-01-01')+i*86400,...prices}));
  const meta={updatedAt:'2026-12-22T19:00:00Z',pages:2,dataVersion:5};
  const pages=[{...meta,candles:candles.slice(1)},{...meta,candles:candles.slice(0,1)}];
  const load=async url=>pages[Number(url.match(/(\d+)\.json$/)[1])];
  assert.deepEqual((await readPublished(load,'test')).candles,candles);
  pages[1].updatedAt='2026-12-22T19:10:00Z';
  await assert.rejects(readPublished(load,'test'),/Снимок изменился/);
});
