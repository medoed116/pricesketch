// Ставки риска НКЦ по активам. MR1–MR3 в долях, не ставки маржи брокера.
// Сохраняем все версии. Для проверки на начало даты оставляем только предшествующие обновления.
// Даты без доступной версии пропускаем, перенос с соседних дат запрещён.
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
   const req=https.get(url,{ca:[...tls.rootCertificates,root],rejectUnauthorized:true,agent:false,signal:AbortSignal.timeout(16000)},res=>{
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
const base='https://iss.moex.com/iss/rms/engines/futures/objects/limits';
async function rates(asset='',params={}){
 const u=new URL(base+(asset?'/'+asset:'')+'.json');
 u.search=new URLSearchParams({'iss.meta':'off',...params});
 for(let i=1;i<=3;i++){
  try{return await download(u)}catch(e){if(i===3)throw e;await new Promise(r=>setTimeout(r,1200*i))}
 }
}
const assets={IMOEXF:'IMOEX',CNYRUBF:'CNYRUBTOM',USDRUBF:'USDRUBTOM'};
function beforeDay(rows,date){
 const prev=rows.filter(x=>x.TRADEDATE===date&&x.UPDATETIME.slice(0,10)<date).sort((a,b)=>b.UPDATETIME.localeCompare(a.UPDATETIME));
 if(prev.length>1&&prev[0].UPDATETIME===prev[1].UPDATETIME)throw Error('Неоднозначная ставка');
 return prev[0]??null;
}
async function run(){
 const assert=require('node:assert/strict');
 const a={TRADEDATE:'2025-01-03',UPDATETIME:'2024-12-30 11:00:00'};
 const b={...a,UPDATETIME:'2025-01-03 00:00:00'};
 assert.equal(beforeDay([b,a],a.TRADEDATE),a);
 assert.equal(beforeDay([b],a.TRADEDATE),null);
 assert.equal(beforeDay([a],'2025-01-04'),null);
 assert.throws(()=>beforeDay([a,a],a.TRADEDATE));
 const ref=await download(new URL('https://iss.moex.com/iss/engines/futures/markets/forts/securities.json?iss.meta=off&iss.only=securities'));
 const list=unpack(ref.securities);
 const from='2025-01-03',till='2026-12-25',history={};
 for(const code of codes){
   const asset=assets[code];
   assert.equal(list.find(x=>x.SECID===code&&x.BOARDID==='RFUD')?.ASSETCODE,asset);
   const x=await rates(asset,{from,till});
   const rows=unpack(x.limits);
   assert(rows.length>0&&rows.length===unpack(x['limits.cursor'])[0].TOTAL);
   for(const r of rows){
     assert(r.ASSETCODE===asset&&r.TRADEDATE>=from&&r.TRADEDATE<=till);
     assert(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(r.UPDATETIME));
     assert([r.MR1,r.MR2,r.MR3].every(v=>Number.isFinite(v)&&v>0)&&r.MR1<=r.MR2&&r.MR2<=r.MR3);
   }
   const dates=[...new Set(rows.map(r=>r.TRADEDATE))].sort();
   const prior=dates.map(d=>beforeDay(rows,d)).filter(Boolean);
   console.log('НКЦ',code,asset,rows.length,dates.length,prior.length,JSON.stringify([...new Set(prior.map(r=>r.MR1))]));
   history[code]=rows;
 }
 fs.writeFileSync('MOEX-NCC.json',JSON.stringify({from,till,history}),{flag:'wx'});
}
run().catch(e=>{console.error('НКЦ',e.message);process.exitCode=1});
