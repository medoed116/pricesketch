'use strict';
const fs=require('node:fs');
const codes=['IMOEXF','CNYRUBF','USDRUBF'];

// Дедупликация только автоматических запусков. Ручная проверка всегда доступна.
function shouldCollect(event,db,now){
 if(!['workflow_run','schedule'].includes(event))return true;
 const age=now-Date.parse(db?.checkedAt);
 if(!(age>=0&&age<45*60000)||db?.version!==1||!Array.isArray(db.errors)||db.errors.length)return true;
 return codes.some(code=>{
  const s=db.history?.[code]?.at(-1);
  return s?.code!==code||s.status!=='open'||!s.bins?.length||!(s.base>0);
 });
}
module.exports={shouldCollect};
if(require.main===module){
 const path='oi-state/archive.json';
 const db=fs.existsSync(path)?JSON.parse(fs.readFileSync(path,'utf8')):null;
 const collect=shouldCollect(process.env.GITHUB_EVENT_NAME,db,Date.now());
 fs.appendFileSync(process.env.GITHUB_OUTPUT,'collect='+collect+'\n');
 console.log(collect?'Собираем M5':'Свежий срез всех трёх контрактов уже сохранён');
}
