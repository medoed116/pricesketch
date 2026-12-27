const assert=require('node:assert/strict');
const {shouldCollect}=require('./oi-m5-gate.cjs');
const checkedAt='2026-12-27T16:12:00Z',now=Date.parse(checkedAt);
const history=Object.fromEntries(['IMOEXF','CNYRUBF','USDRUBF'].map(code=>[code,[{code,status:'open',base:1,bins:[{}]}]]));
const db={version:1,checkedAt,errors:[],history};
for(const event of ['schedule','workflow_run']){
 for(const [minutes,expected] of [[-1,true],[0,false],[5,false],[9,false],[10,true],[22,true],[44,true],[45,true],[60,true]])
  assert.equal(shouldCollect(event,db,now+minutes*60000),expected);
 for(const broken of [null,{...db,history:{}},{...db,errors:['ISS']},{...db,checkedAt:null},{...db,checkedAt:'bad'}])
  assert(shouldCollect(event,broken,now+1000));
 for(const patch of [{status:'catching-up'},{base:null},{bins:[]},{code:'OTHER'}]){
  const draft=structuredClone(db);
  Object.assign(draft.history.USDRUBF[0],patch);
  assert(shouldCollect(event,draft,now));
 }
}
for(const event of ['workflow_dispatch','push'])assert(shouldCollect(event,db,now));
console.log('M5: резерв, свежесть, неполный кэш и ручной запуск проверены');
