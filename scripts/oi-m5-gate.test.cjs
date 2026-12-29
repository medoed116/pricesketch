'use strict';
const assert=require('node:assert/strict');
const {shouldCollect,contiguousClosedBars}=require('./oi-m5-gate.cjs');
const checkedAt='2026-12-27T16:02:00Z',now=Date.parse(checkedAt);
function bins(count=12){
 const first=Date.parse('2026-12-27T18:00:00+03:00');
 return Array.from({length:count},(_,i)=>({start:new Date(first+i*300000+3*60*60*1000).toISOString().slice(0,16).replace('T',' ')}));
}
const history=Object.fromEntries(['IMOEXF','CNYRUBF','USDRUBF'].map(code=>[code,[{code,status:'open',base:1,last:'2026-12-27 18:59:00',bins:bins()}]]));
const db={version:1,checkedAt,errors:[],history};
assert.equal(contiguousClosedBars(db.history.IMOEXF[0],now,now),12);
for(const event of ['schedule','workflow_run']){
 for(const [minutes,expected] of [[-1,true],[0,false],[5,false],[9,false],[10,true],[22,true],[44,true],[45,true],[60,true]])
  assert.equal(shouldCollect(event,db,now+minutes*60000),expected);
 for(const broken of [null,{...db,history:{}},{...db,errors:['ISS']},{...db,checkedAt:null},{...db,checkedAt:'bad'}])
  assert(shouldCollect(event,broken,now+1000));
 for(const patch of [{status:'catching-up'},{base:null},{bins:[]},{code:'OTHER'}]){
  const draft=structuredClone(db);Object.assign(draft.history.USDRUBF[0],patch);
  assert(shouldCollect(event,draft,now));
 }
 const gap=structuredClone(db);gap.history.USDRUBF[0].bins.splice(5,1);
 assert.equal(contiguousClosedBars(gap.history.USDRUBF[0],now,now),6);
 assert(shouldCollect(event,gap,now));
 const incomplete=structuredClone(db);incomplete.history.IMOEXF[0].bins.push({start:'2026-12-27 19:00'});
 assert.equal(contiguousClosedBars(incomplete.history.IMOEXF[0],now,now),12);
 const stale=structuredClone(db);stale.history.CNYRUBF[0].last='2026-12-27 18:20:00';
 assert(shouldCollect(event,stale,now),'stale trade tape must force collection');
 const future=structuredClone(db);future.history.CNYRUBF[0].last='2026-12-27 19:05:00';
 assert(shouldCollect(event,future,now),'future-dated trade must force collection');
}
for(const event of ['workflow_dispatch','push'])assert(shouldCollect(event,db,now));
console.log('M5: резерв, свежесть, 12 закрытых непрерывных баров, гэпы и ручной запуск проверены');
