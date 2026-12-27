// Дневные позиции по активу от MOEX ISS. Только публичная история. Node.js 20+.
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
   const req=https.get(url,{ca:[...tls.rootCertificates,root],rejectUnauthorized:true,agent:false,signal:AbortSignal.timeout(40000)},res=>{
     if(res.statusCode!==200){res.resume();return fail(Error('HTTP '+res.statusCode))}
     let text='';res.setEncoding('utf8');res.on('data',s=>{text+=s;if(text.length>3000000)res.destroy(Error('Слишком большой ответ'))});res.on('error',fail);
     res.on('end',()=>{try{ok(JSON.parse(text))}catch{fail(Error('Некорректный ответ ISS'))}});
   });req.on('error',fail);
 });
}
function unpack(x){
 if(!Array.isArray(x?.columns)||!Array.isArray(x?.data))throw Error('Неизвестный формат ISS');
 return x.data.map(row=>Object.fromEntries(x.columns.map((name,i)=>[name.toUpperCase(),row[i]])));
}

const assets={IMOEXF:'IMOEX',CNYRUBF:'CNYRUBTOM',USDRUBF:'USDRUBTOM'};
async function query(asset,start=0){
 const url=new URL('https://iss.moex.com/iss/statistics/engines/futures/markets/forts/openpositions/'+asset+'.json');
 url.search=new URLSearchParams({from:'2025-01-03',till:'2026-12-25',start:String(start),'iss.meta':'off'});
 for(let i=0;i<5;i++){
  try{return await download(url)}catch(e){if(i===4)throw e;await new Promise(r=>setTimeout(r,1300*(i+1)))}
 }
}
// Позиции указаны в контрактах по активу. Проверяем баланс сторон.
// Дневные итоги не используем для прогнозирования внутри той же сессии.
const assert=require('node:assert/strict');
function group(rows,asset){
 const byDate=new Map();
 for(const r of rows){
  const {TRADEDATE:d,IS_FIZ:k,OPEN_POSITION_LONG:l,OPEN_POSITION_SHORT:s}=r;
  assert(r.ASSET===asset&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&d>='2025-01-03'&&d<='2026-12-25');
  assert((k===0||k===1)&&[l,s].every(n=>Number.isSafeInteger(n)&&n>=0));
  const pair=byDate.get(d)??[];
  assert(!pair[k],'Повтор категории');
  pair[k]=[l,s];byDate.set(d,pair);
 }
 return [...byDate.keys()].sort().map(d=>{
  const [org,individual]=byDate.get(d);
  assert(org&&individual,'Нет категории');
  assert.equal(org[0]+individual[0],org[1]+individual[1],'Нарушен баланс сторон');
  return [d,...org,...individual];
 });
}
// Сравниваем два периода без перехода через границу. Сигнал доступен
// лишь после публикации итогов. Это описание связи, не доходность стратегии.
function study(rows,positions,lo,hi){
 const groups=Array.from({length:2},()=>({n:0,highVolume:0,down:0,absPct:0,nextAbsPct:0,
  decreases:[0,0,0,0],same:0,opposite:0,nextSame:0,nextOpposite:0}));
 for(let i=lo;i+1<hi;i++){
  const x=rows[i],prev=rows[i-1],next=rows[i+1];
  const volumes=rows.slice(i-20,i).map(r=>r.VOLUME).sort((a,b)=>a-b);
  const g=groups[+(100*x.OPENPOSITION<=99*prev.OPENPOSITION)];
  const d=positions[i].slice(1).map((v,k)=>v-positions[i-1][k+1]);
  const net=d[2]-d[3],r=x.CLOSE-prev.CLOSE,f=next.CLOSE-x.CLOSE;
  g.n++;g.down+=+(r<0);
  g.highVolume+=+(x.VOLUME>=1.5*(volumes[9]+volumes[10])/2);
  g.absPct+=Math.abs(r/prev.CLOSE)*100;g.nextAbsPct+=Math.abs(f/x.CLOSE)*100;
  d.forEach((v,k)=>{if(v<0)g.decreases[k]++});
  g.same+=+(net*r>0);g.opposite+=+(net*r<0);
  g.nextSame+=+(net*f>0);g.nextOpposite+=+(net*f<0);
 }
 for(const g of groups)if(g.n){g.absPct/=g.n;g.nextAbsPct/=g.n}
 return {other:groups[0],drop:groups[1]};
}
async function compare(code,data){
 const {collect}=require('./research-moex-margin.cjs');
 // Фиксированная дата среза для воспроизводимости исходной выборки.
 // Повторяем только страницу с сетевой ошибкой, не всю серию.
 async function fetchPage(url){
  try{return await download(url)}
  catch(e){
   if(e.name!=='AbortError'&&!['ETIMEDOUT','ECONNRESET'].includes(e.code))throw e;
   console.warn('ОИ',code,'Повтор страницы',url.searchParams.get('start'));
   await new Promise(r=>setTimeout(r,2500));
   return download(url);
  }
 }
 const rows=unpack(await collect(code,fetchPage,Date.parse('2026-12-27T08:00:00Z')));
 assert.equal(rows.length,data.length);
 rows.forEach((x,i)=>{
  assert.equal(x.TRADEDATE,data[i][0]);
  assert.equal(x.OPENPOSITION,data[i].slice(1).reduce((a,b)=>a+b,0),code+' '+x.TRADEDATE);
 });
 const split=Math.floor(rows.length*2/3);
 const report={first:study(rows,data,20,split),last:study(rows,data,split,rows.length)};
 assert.equal(report.last.drop.n+report.last.other.n,167);
 console.log('ОИ',code,JSON.stringify(report.last));
 return report;
}
async function run(){
 const a={ASSET:'X',TRADEDATE:'2025-01-03',IS_FIZ:0,OPEN_POSITION_LONG:1,OPEN_POSITION_SHORT:2};
 const b={...a,IS_FIZ:1,OPEN_POSITION_LONG:2,OPEN_POSITION_SHORT:1};
 assert.deepEqual(group([b,a],'X'),[['2025-01-03',1,2,2,1]]);
 assert.throws(()=>group([a],'X'));assert.throws(()=>group([a,a],'X'));
 assert.throws(()=>group([a,{...b,OPEN_POSITION_SHORT:0}],'X'));
 const result={columns:['date','orgLong','orgShort','personLong','personShort'],history:{}};
 for(const code of codes){
  const asset=assets[code],j=await query(asset);
  const data=group(unpack(j.open_positions),asset);
  assert.equal(data.length,504,'Неполный период исследования');
  console.log('ОИ',code,asset,data.length,data[0][0],data.at(-1)[0]);
  result.history[code]={asset,data,report:await compare(code,data)};
 }
 fs.writeFileSync('MOEX-OI.json',JSON.stringify(result),{flag:'wx'});
}
run().catch(e=>{console.error('ОИ',e.message);process.exitCode=1});
