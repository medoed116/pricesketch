'use strict';
const fs=require('node:fs');
const codes=['IMOEXF','CNYRUBF','USDRUBF'];
const BAR_MS=5*60*1000, TRAIN=12;
const MAX_LAST_TRADE_AGE_MS=30*60*1000, MAX_FUTURE_SKEW_MS=60*1000;
function freshLastTrade(s,checkedAt){
 if(typeof s?.last!=='string'||!/^\\d{4}-\\d\\d-\\d\\d \\d\\d:\\d\\d:\\d\\d$/.test(s.last))return false;
 const t=Date.parse(s.last.replace(' ','T')+'+03:00');
 return Number.isFinite(t)&&t<=checkedAt+MAX_FUTURE_SKEW_MS&&checkedAt-t<=MAX_LAST_TRADE_AGE_MS;
}
function contiguousClosedBars(s,checkedAt,now){
 if(!Array.isArray(s?.bins))return 0;
 let run=0,previous=NaN;
 for(const b of s.bins){
  const start=typeof b?.start==='string'&&/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(b.start)
   ?Date.parse(b.start.replace(' ','T')+':00+03:00'):NaN;
  if(!Number.isFinite(start)){run=0;previous=NaN;continue;}
  // Пропускаем только следующий непрерывный, ещё не закрытый интервал; разрыв всё равно обнуляет серию.
  if(start+BAR_MS>checkedAt||start+BAR_MS>now){
   if(Number.isFinite(previous)&&start-previous!==BAR_MS){run=0;previous=NaN;}
   continue;
  }
  run=Number.isFinite(previous)&&start-previous===BAR_MS?run+1:1;
  previous=start;
 }
 return run;
}
function shouldCollect(event,db,now){
 if(!['workflow_run','schedule'].includes(event))return true;
 const checkedAt=Date.parse(db?.checkedAt),age=now-checkedAt;
 if(!(age>=0&&age<10*60000)||db?.version!==1||!Array.isArray(db.errors)||db.errors.length)return true;
 return codes.some(code=>{
  const s=db.history?.[code]?.at(-1);
  return s?.code!==code||s.status!=='open'||!s.bins?.length||!(s.base>0)||
   !freshLastTrade(s,checkedAt)||contiguousClosedBars(s,checkedAt,now)<TRAIN;
 });
}
module.exports={shouldCollect,contiguousClosedBars,freshLastTrade};
if(require.main===module){
 const path='oi-state/archive.json';
 const db=fs.existsSync(path)?JSON.parse(fs.readFileSync(path,'utf8')):null;
 const collect=shouldCollect(process.env.GITHUB_EVENT_NAME,db,Date.now());
 fs.appendFileSync(process.env.GITHUB_OUTPUT,'collect='+collect+'\n');
 console.log(collect?'Собираем M5: архив устарел, неполон или не содержит 12 непрерывных закрытых M5':'Свежий срез всех трёх контрактов содержит 12 непрерывных закрытых M5');
}
