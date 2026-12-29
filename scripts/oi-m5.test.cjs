const assert=require('node:assert/strict');
const {readTape,reconcile,describe}=require('./oi-m5.cjs');
const code='IMOEXF',session='2026-12-28';
const trade=i=>({TRADEDATE:'2026-12-26',TRADE_SESSION_DATE:session,TRADETIME:i<1000?'10:04:59':'10:05:00',
 TRADENO:String(2033126918223560700n+BigInt(i)),SECID:code,PRICE:i<1000?11:10,QUANTITY:1,OPENPOSITION:i===1?990:1000});
const rows=Array.from({length:1002},(_,i)=>trade(i));
const read=(input,old,requested=[])=>readTape(code,old,async start=>{requested.push(start);return input.slice(start,start+1000)},Infinity);
async function check(){
 const s=await read(rows);
 assert.equal(s.session,session);assert.equal(s.count,1002);assert.equal(s.bins.length,2);
 assert.deepEqual(s.bins[0].oi,[1000,1000,990,1000]);assert.equal(s.volume,1002);
 assert.equal(s.bins[1].start,'2026-12-26 10:05');
 const offsets=[];
 assert.deepEqual(await read(rows,await read(rows.slice(0,995)),offsets),s);
 assert.deepEqual(offsets,[994]);
 assert.deepEqual(await read(rows,s),s);
 const paused={...await read(rows.slice(0,1000)),status:'catching-up'};
 const resumed=await read(rows,paused);
 assert.equal(resumed.resumedAt,1000);
 assert.deepEqual(resumed,s);
 assert.deepEqual(await read(rows,{...s,id:'1'}),s);
 const next={...trade(1),TRADEDATE:'2026-12-29',TRADE_SESSION_DATE:'2026-12-29'};
 assert.equal((await read([next],s)).count,1);
 for(const bad of [trade(0),next,{...trade(1),PRICE:0},{...trade(1),OPENPOSITION:null}])
  await assert.rejects(read([trade(0),bad]));
 const h=[{TRADEDATE:'2026-12-25',OPENPOSITION:1000},{TRADEDATE:session,OPENPOSITION:1000,VOLUME:1002,CLOSE:10}];
 reconcile(s,h,session);describe(s);
 assert.equal(s.observation.hiddenAtClose,null);
 assert(s.bins[0].drop1&&s.bins[0].recovered);
 reconcile(s,h,'2026-12-29');describe(s);
 assert.equal(s.status,'verified');assert.equal(s.observation.hiddenAtClose,true);
 h[1].VOLUME++;reconcile(s,h,'2026-12-29');describe(s);
 assert.equal(s.status,'mismatch');assert.equal(s.observation.hiddenAtClose,null);
 assert.deepEqual(s.reconciliation.checks.volume,{trades:1002,rfud:1003,delta:-1,match:false});
 assert.equal(s.reconciliation.checks.openPosition.match,true);
 assert.equal(s.reconciliation.checks.close.match,true);
 console.log('Проверены OHLC, смена торговой даты, повторы, разрывы и сверка');
}
check().catch(e=>{console.error(e);process.exitCode=1});

async function ledger(){
 const {accumulate}=require('./oi-m5.cjs');
 const s=await read(rows);
 const current={code,session:'2026-12-29',status:'open'};
 const db=(...items)=>({history:{[code]:[...items,current]}});
 const empty=accumulate({},db());
 assert.equal(empty.summary[code].drops,null);
 assert.equal(empty.history[code].length,0);
 const verified={...s,status:'verified',base:1000,prevDate:'2026-12-25'};
 const a=accumulate({},db(verified));
 assert.equal(a.summary[code].hidden,1);
 assert.deepEqual(accumulate(a.history,db(verified)),a);
 assert.deepEqual(accumulate(a.history,{history:{}}),a);
 const b=accumulate(a.history,db({...verified,status:'mismatch'}));
 assert.equal(b.summary[code].verified,0);
 assert.equal(b.summary[code].hidden,null);
 assert.equal(b.summary[code].mismatch,1);
 assert.deepEqual(accumulate(b.history,db(verified)),a);
 const prior=Array.from({length:64},(_,i)=>({code,session:new Date(Date.UTC(2026,0,i+1)).toISOString().slice(0,10),status:'pending'}));
 const c=accumulate({[code]:prior},db(verified));
 assert.equal(c.history[code].length,60);
 assert.equal(c.summary[code].excluded,59);
 assert.equal(c.summary[code].from,prior[5].session);
 assert.equal(c.summary[code].drops,1);
 console.log('Проверены накопление, повторная сверка и лимит истории');
}
ledger().catch(e=>{console.error(e);process.exitCode=1});

async function boundaries(){
 const offsets=[];
 const all=Array.from({length:1999},(_,i)=>trade(i));
 const result=await read(all,null,offsets);
 assert.deepEqual(offsets,[0,999,1998]);
 assert.equal(result.volume,1999);
 const missing=await read(all.filter((_,i)=>i!==42&&i!==43));
 assert.equal(missing.id,result.id);
 assert.deepEqual(await read(all,missing),result);
 const attempts=[];
 const repaired=await readTape(code,null,async start=>{
  attempts.push(start);
  if(attempts.length===2)return all.slice(start+1);
  return all.slice(start,start+1000);
 },Infinity);
 assert.deepEqual(attempts,[0,999,0,999,1998]);
 assert.deepEqual(repaired,result);
 await assert.rejects(readTape(code,null,async start=>start?all.slice(start+1):all.slice(0,1000),Infinity),/Сдвиг страницы/);
 await assert.rejects(read([trade(0),trade(0)]),/Порядок сделок после 1/);
}
boundaries().catch(e=>{console.error(e);process.exitCode=1});
