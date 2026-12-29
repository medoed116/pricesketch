// Проверка внутридневного ОИ от MOEX ISS. Только публичная история. Node.js 20+.
// Не меняет хранилище сертификатов ОС. Дополнительный корень действует лишь для запросов к iss.moex.com.
const https=require('node:https'),tls=require('node:tls'),fs=require('node:fs');
const {X509Certificate}=require('node:crypto');
const root=fs.readFileSync('scripts/certificates/russian-trusted-root.crt','utf8');
const pin='D2:6D:2D:02:31:B7:C3:9F:92:CC:73:85:12:BA:54:10:35:19:E4:40:5D:68:B5:BD:70:3E:97:88:CA:8E:CF:31';
if(new X509Certificate(root).fingerprint256!==pin)throw Error('Неверный сертификат');
const codes=['IMOEXF','CNYRUBF','USDRUBF'];
function download(url){
 return new Promise((ok,fail)=>{
   if(url.origin!=='https://iss.moex.com')return fail(Error('Неизвестный адрес'));
   const req=https.get(url,{ca:[...tls.rootCertificates,root],rejectUnauthorized:true,agent:false,signal:AbortSignal.timeout(17000)},res=>{
     if(res.statusCode!==200){res.resume();return fail(Error('HTTP '+res.statusCode))}
     let text='';res.setEncoding('utf8');res.on('data',s=>{text+=s;if(text.length>3000000)res.destroy(Error('Слишком большой ответ'))});res.on('error',fail);
     res.on('end',()=>{try{ok(JSON.parse(text,(key,value,ctx)=>typeof value==='number'&&Number.isInteger(value)&&!Number.isSafeInteger(value)?ctx.source:value))}catch{fail(Error('Некорректный ответ ISS'))}});
   });req.on('error',fail);
 });
}
function unpack(x){
 if(!Array.isArray(x?.columns)||!Array.isArray(x?.data))throw Error('Неизвестный формат ISS');
 return x.data.map(row=>Object.fromEntries(x.columns.map((name,i)=>[name.toUpperCase(),row[i]])));
}

async function request(path,params){
 const url=new URL('https://iss.moex.com/iss/'+path+'.json');
 url.search=new URLSearchParams({'iss.meta':'off',...params});
 for(let i=0;i<2;i++){
  try{return await download(url)}catch(e){
   if(i===1||/^HTTP 4/.test(e.message))throw e;
   await new Promise(ok=>setTimeout(ok,1200*(i+1)));
  }
 }
}

// Сохраняем только агрегаты. Дата сессии ISS может отличаться от календарной.
// Один контракт обрабатывается последовательно, время сделок — московское.
const assert=require('node:assert/strict');
const day=d=>typeof d==='string'&&/^\d{4}-\d\d-\d\d$/.test(d)&&
 Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
const positive=x=>Number.isSafeInteger(x)&&x>0;
const orderId=r=>String(r.TRADENO);
function append(s,r){
 const d=r.TRADEDATE,t=r.TRADETIME,oi=r.OPENPOSITION,p=r.PRICE,id=orderId(r);
 assert(s.code===r.SECID&&s.session===r.TRADE_SESSION_DATE&&day(s.session));
 assert(day(d)&&d<=s.session&&/^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(t));
 const stamp=d+' '+t;
 assert(/^\d+$/.test(id)&&BigInt(id)>BigInt(s.id)&&stamp>=s.last,`Порядок сделок после ${s.count}: ${s.last} #${s.id} → ${stamp} #${id}`);
 assert(positive(oi)&&positive(r.QUANTITY)&&Number.isFinite(p)&&p>0,'Поля сделки');
 const start=stamp.slice(0,14)+String(5*Math.floor(+t.slice(3,5)/5)).padStart(2,'0');
 if(s.bins.at(-1)?.start!==start)s.bins.push({start,oi:[oi,oi,oi,oi],price:[p,p,p,p],volume:0,count:0});
 const b=s.bins.at(-1);
 for(const [a,x] of [[b.oi,oi],[b.price,p]]){
  a[1]=Math.max(a[1],x);a[2]=Math.min(a[2],x);a[3]=x;
 }
 b.volume+=r.QUANTITY;b.count++;s.volume+=r.QUANTITY;s.count++;
 s.first??=stamp;s.last=stamp;s.id=id;
}
// Повторное чтение одной строки защищает от сдвига начала ленты.
// После смены сессии либо несовпадения якоря собираем заново с начала.
function anchor(old,r){
 return r&&r.SECID===old.code&&r.TRADE_SESSION_DATE===old.session&&orderId(r)===old.id&&
   r.TRADEDATE+' '+r.TRADETIME===old.last&&r.OPENPOSITION===old.bins.at(-1).oi[3]&&r.PRICE===old.bins.at(-1).price[3];
}
async function readTape(code,old,fetchPage,deadline){
 try{return await readOnce(code,old,fetchPage,deadline)}
 catch(e){
  // При несовместимых страницах не склеиваем результаты разных попыток.
  if(!/^(Сдвиг страницы|Порядок сделок)/.test(e.message)||Date.now()>=deadline)throw e;
  if(require.main===module)console.warn(code,e.message,'— одна повторная загрузка с начала');
  return readOnce(code,null,fetchPage,deadline);
 }
}
async function readOnce(code,old,fetchPage,deadline){
 let s;
 if(old){
  const page=await fetchPage(old.count-1);
  const r=page[0];
  if(anchor(old,r)){
   s=structuredClone(old);
   Object.defineProperty(s,'resumedAt',{value:old.count});
   for(const row of page.slice(1))append(s,row);
   if(page.length<1000){s.status='open';return s}
  }
 }
 while(Date.now()<deadline){
  const rows=await fetchPage(s?s.count-1:0);
  if(s)assert(anchor(s,rows[0]),'Сдвиг страницы после '+s.count);
  const first=s?1:0;
  if(!rows.length&&!s)throw Error('Пустая лента');
  s??={code,session:rows[0].TRADE_SESSION_DATE,id:'0',last:'',count:0,volume:0,bins:[],status:'open'};
  for(const r of rows.slice(first))append(s,r);
  if(rows.length<1000){s.status='open';return s}
 }
 assert(s&&s.count);
 s.status='catching-up';
 return s;
}
function reconcile(s,history,latest){
 const prev=history.filter(r=>r.TRADEDATE<s.session).at(-1);
 const close=history.find(r=>r.TRADEDATE===s.session);
 if(prev&&positive(prev.OPENPOSITION)){
  s.prevDate=prev.TRADEDATE;s.base=prev.OPENPOSITION;
 }
 if(s.session>=latest||!close||!s.base||s.status==='catching-up')return;
 const last=s.bins.at(-1);
 // Сохраняем исходные величины сверки, чтобы mismatch можно было объяснить
 // по каждому полю, не ослабляя и не меняя критерии verified.
 const checks={
  volume:{trades:s.volume,rfud:close.VOLUME,delta:s.volume-close.VOLUME,match:s.volume===close.VOLUME},
  openPosition:{trades:last.oi[3],rfud:close.OPENPOSITION,delta:last.oi[3]-close.OPENPOSITION,match:last.oi[3]===close.OPENPOSITION},
  close:{trades:last.price[3],rfud:close.CLOSE,delta:last.price[3]-close.CLOSE,match:last.price[3]===close.CLOSE}
 };
 s.reconciliation={board:'RFUD',tradeDate:s.session,lastTrade:s.last,checks};
 const complete=checks.volume.match&&checks.openPosition.match&&checks.close.match;
 s.status=complete?'verified':'mismatch';
}
// Только наблюдаемая последовательность интервалов. Внутри одного бара
// порядок экстремумов цены и ОИ по OHLC восстановить нельзя.
function describe(s){
 // Снижение от первой сделки интервала до его минимума.
 for(const b of s.bins){
  b.drop1=b.oi[2]*100<=b.oi[0]*99;
  b.recovered=b.drop1&&b.oi[3]>=b.oi[0];
 }
 if(!s.base)return;
 const hit=s.bins.findIndex(b=>b.oi[2]*100<=s.base*99);
 const last=s.bins.at(-1).oi[3];
 s.observation={low:Math.min(...s.bins.map(b=>b.oi[2])),last,
  firstDrop:hit<0?null:s.bins[hit].start,
  firstRecoveredClose:hit<0?null:s.bins.slice(hit).find(b=>b.oi[3]>=s.base)?.start??null,
  hiddenAtClose:s.status==='verified'?hit>=0&&last*100>s.base*99:null};
}
async function update(code,prior,deadline){
 const path='engines/futures/markets/forts/securities/'+code;
 const page=async start=>unpack((await request(path+'/trades',{start,limit:1000,'iss.only':'trades'})).trades);
 const old=prior.at(-1);
 const s=await readTape(code,old,page,deadline);
 if(old)assert(s.session>=old.session&&(s.session!==old.session||s.count>=old.count),'Откат ленты');

 const days=structuredClone(prior.filter(x=>x.session<s.session));
 days.push(s);
 const from=new Date(Date.parse(s.session)-21*86400000).toISOString().slice(0,10);
 let issue;
 try{
  const j=await request('history/'+path,{from,till:s.session,'history.columns':'SECID,BOARDID,TRADEDATE,VOLUME,OPENPOSITION,CLOSE'});
  const hist=unpack(j.history).filter(r=>r.SECID===code&&r.BOARDID==='RFUD'&&r.VOLUME>0).sort((a,b)=>a.TRADEDATE.localeCompare(b.TRADEDATE));
  assert(hist.length&&new Set(hist.map(x=>x.TRADEDATE)).size===hist.length);
  for(const x of days){
   reconcile(x,hist,s.session);
   if(x.status==='mismatch'&&x.reconciliation)
    console.log('Сверка RFUD',code,x.session,JSON.stringify(x.reconciliation));
   if(x.session<s.session&&x.status==='open')x.status='pending';
  }
 }catch(e){issue='Не выполнена сверка RFUD: '+e.message}
 for(const x of days)describe(x);
 return {days:days.slice(-5),issue};
}
// Короткий archive.json остаётся совместимым с картой. В длинной истории
// храним также пропуски сверки, но не учитываем их в частотах.
function accumulate(previous,db){
 const history={},summary={};
 for(const code of codes){
  const index=new Map();
  for(const s of [...(previous[code]??[]),...(db.history[code]??[])]){
   assert(day(s.session)&&s.code===code);
   index.set(s.session,s);
  }
  const latest=db.history[code]?.at(-1)?.session;
  const days=[...index.values()].filter(x=>!latest||x.session<latest)
   .sort((a,b)=>a.session.localeCompare(b.session)).slice(-60);
  history[code]=days;
  const ok=days.filter(x=>x.status==='verified'&&positive(x.base)&&day(x.prevDate)&&x.prevDate<x.session);
  for(const s of ok)describe(s);
  summary[code]={from:days[0]?.session??null,to:days.at(-1)?.session??null,
   verified:ok.length,excluded:days.length-ok.length,
   mismatch:days.filter(x=>x.status==='mismatch').length,
   drops:ok.length?ok.filter(x=>x.observation.firstDrop).length:null,
   hidden:ok.length?ok.filter(x=>x.observation.hiddenAtClose).length:null};
 }
 return {history,summary};
}
function saveHistory(db){
 const path='oi-state/history.json';
 const prior=fs.existsSync(path)?JSON.parse(fs.readFileSync(path,'utf8')):{version:1,history:{}};
 assert.equal(prior.version,1);
 const {history,summary}=accumulate(prior.history,db);
 const changed=JSON.stringify(history)!==JSON.stringify(prior.history);
 const report={version:1,checkedAt:db.checkedAt,summary,errors:db.errors};
 fs.writeFileSync('oi-state/summary.json',JSON.stringify(report));
 if(changed&&Object.values(history).some(days=>days.length)){
  const raw=JSON.stringify({...report,history});
  fs.writeFileSync(path,raw);
  fs.writeFileSync('oi-history.json',raw);
 }
 const lines=['### Открытый интерес M5 · до 60 завершённых дат',
  'Контракт | Сверено | Исключено | Из них расхождений | Снижение ≥1% | Отскок выше порога к закрытию',
  '---|---:|---:|---:|---:|---:'];
 for(const [code,r] of Object.entries(summary))
  lines.push([code,r.verified,r.excluded,r.mismatch,r.drops??'—',r.hidden??'—'].join(' | '));
 lines.push('База — ОИ предыдущего закрытия. Текущая дата исключена. Уровни V2 здесь не проверяются.');
 if(db.errors.length)lines.push('Есть ошибки сбора. Часть данных могла остаться от предыдущего запуска.');
 if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,lines.join('\n')+'\n');
}
async function main(){
 const file='oi-state/archive.json';
 const db=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{version:1,history:{}};
 assert.equal(db.version,1);
 const deadline=Date.now()+300000;
 const errors=[];
 await Promise.all(codes.map(async code=>{
  try{
   const {days,issue}=await update(code,db.history[code]??[],deadline);
   db.history[code]=days;
   const s=days.at(-1);
   console.log('Срез',code,s.session,s.count,s.bins.length,s.last,s.status,'продолжено с',s.resumedAt??0,'прошлая',days.at(-2)?.status);
   if(issue)errors.push(code+' '+issue);
  }catch(e){errors.push(code+' '+e.message)}
 }));
 if(!Object.keys(db.history).length)throw Error(errors.join(', '));
 fs.mkdirSync('oi-state',{recursive:true});
 db.errors=errors;db.checkedAt=new Date().toISOString();
 fs.writeFileSync(file,JSON.stringify(db));
 saveHistory(db);
 if(errors.length){console.error('Ошибка',errors);process.exitCode=1}
}
module.exports={readTape,reconcile,describe,append,accumulate};
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1});
