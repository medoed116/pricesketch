import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decodeFuturesCalendar,expectedMarketTradingDates} from '../src/data/moex-futures-calendar';
const cols=['tradedate','is_traded','trade_session_date','reason','updatetime'];
const rows=[
 ['2026-12-19',1,'2026-12-21','W','2026-12-19 10:00:00'],
 ['2026-12-20',1,'2026-12-21','W','2026-12-20 10:00:00'],
 ['2026-12-21',1,null,'N','2026-12-21 10:00:00'],
 ['2026-12-22',1,null,'N','2026-12-22 10:00:00'],
];
const decode=(data:unknown[])=>decodeFuturesCalendar({off_days:{columns:cols,data}},'2026-12-19','2026-12-22');
test('weekend sessions are mapped to assigned Monday trading date, not separate daily candles',()=>{
 const dates=decode(rows);
 assert.deepEqual(expectedMarketTradingDates(dates),['2026-12-21','2026-12-22']);
 assert.equal(dates[0].assignedTradeDate,'2026-12-21');
});
test('missing calendar day, duplicate, unknown, and malformed sessions fail closed',()=>{
 assert.throws(()=>decode(rows.slice(1)));
 assert.throws(()=>decode([...rows,rows[0]]));
 assert.throws(()=>expectedMarketTradingDates(decode(rows.map((r,i)=>i===0?[r[0],null,null,null,r[4]]:r))));
 assert.throws(()=>decode(rows.map((r,i)=>i===0?[r[0],1,null,'W',r[4]]:r)));
 assert.throws(()=>decode(rows.map((r,i)=>i===0?[r[0],0,r[2],'H',r[4]]:r)));
 assert.throws(()=>decode(rows.map((r,i)=>i===0?[r[0],1,r[2],'N',r[4]]:r)));
});
test('invalid schema and date range are rejected',()=>{
 assert.throws(()=>decodeFuturesCalendar({},'2026-12-19','2026-12-22'));
 assert.throws(()=>decodeFuturesCalendar({off_days:{columns:cols,data:rows}},'2026-12-22','2026-12-19'));
 assert.throws(()=>decodeFuturesCalendar({off_days:{columns:cols,data:rows}},'2026-02-30','2026-12-22'));
});

test('official 0:N records are closed days, not ordinary trading days',()=>{
 const data=rows.map((r,i)=>i===0?[r[0],0,null,'N',r[4]]:r);
 const decoded=decode(data);
 assert.equal(decoded[0].isTraded,false);
 assert.equal(decoded[0].assignedTradeDate,null);
 assert.deepEqual(expectedMarketTradingDates(decoded),['2026-12-21','2026-12-22']);
});
test('2027 New Year weekend sessions deduplicate to their assigned trading dates',()=>{
 const jan=[
  ['2026-12-31',0,null,'N',null],['2027-01-01',0,null,'H',null],
  ['2027-01-02',0,null,'N',null],['2027-01-03',0,null,'N',null],
  ['2027-01-04',1,null,'N',null],['2027-01-05',1,null,'N',null],
  ['2027-01-06',1,null,'N',null],['2027-01-07',1,'2027-01-08','W',null],
  ['2027-01-08',1,null,'N',null],['2027-01-09',1,'2027-01-11','W',null],
  ['2027-01-10',1,'2027-01-11','W',null],['2027-01-11',1,null,'N',null]
 ];
 const decoded=decodeFuturesCalendar({off_days:{columns:cols,data:jan}},'2026-12-31','2027-01-11');
 assert.deepEqual(expectedMarketTradingDates(decoded),['2027-01-04','2027-01-05','2027-01-06','2027-01-08','2027-01-11']);
 assert.deepEqual(decoded.slice(7,11).map(r=>r.assignedTradeDate),['2027-01-08','2027-01-08','2027-01-11','2027-01-11']);
});

test('non-trading weekend-session records are rejected',()=>{
 assert.throws(()=>decode(rows.map((r,i)=>i===0?[r[0],0,r[2],'W',r[4]]:r)));
});
