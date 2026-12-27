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
   const req=https.get(url,{ca:[...tls.rootCertificates,root],rejectUnauthorized:true,agent:false,signal:AbortSignal.timeout(15000)},res=>{
     if(res.statusCode!==200){res.resume();return fail(Error('HTTP '+res.statusCode))}
     let text='';res.setEncoding('utf8');res.on('data',s=>{text+=s;if(text.length>3000000)res.destroy(Error('Слишком большой ответ'))});res.on('error',fail);
     res.on('end',()=>{try{ok(JSON.parse(text))}catch{fail(Error('Формат '+res.headers['content-type']+' ('+text.length+' байт), '+(/passport|login|authentication|авторизац|подписк|sign in/i.test(text)?'признаки авторизации':/<html/i.test(text)?'HTML':'прочее')))}});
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
   if(e.message.startsWith("Формат")||i===1||/^HTTP 4/.test(e.message))throw e;
   await new Promise(ok=>setTimeout(ok,1200*(i+1)));
  }
 }
}
// Сравниваем минимум ОИ с предыдущим дневным итогом RFUD.
// Падение ≥ 1% считаем скрытым, если итог дня остался выше порога.
// Не смешиваем торговые и календарные даты. Не восстанавливаем пропуски.
function analyze(daily,days){
 const out={checked:0,dip:0,hidden:0,restored:0,excluded:0};
 for(let i=1;i<daily.length;i++){
  const d=daily[i],prev=daily[i-1],x=days.get(d.TRADEDATE);
  if(!x)continue;
  if(!(prev.OPENPOSITION>0)||x.last!==d.OPENPOSITION||!Number.isInteger(x.low)||x.low<0||x.low>x.last||x.volume!==d.VOLUME){
   out.excluded++;continue;
  }
  out.checked++;
  if(x.low*100<=prev.OPENPOSITION*99){
   out.dip++;
   if(x.last*100>prev.OPENPOSITION*99)out.hidden++;
   if(x.last>=prev.OPENPOSITION)out.restored++;
  }
 }
 return out;
}
function test(){
 const assert=require('node:assert/strict');
 const d=[1000,990,1000,1001,1002].map((n,i)=>({TRADEDATE:String(i),OPENPOSITION:n,VOLUME:100}));
 const days=new Map([['1',{low:990,last:990,volume:100}],['2',{low:980,last:1000,volume:100}],['3',{low:995,last:1001,volume:100}],['4',{low:970,last:1002,volume:99}]]);
 assert.deepEqual(analyze(d,days),{checked:3,dip:2,hidden:1,restored:1,excluded:1});
}
async function run(){
 test();
 const date='2026-12-24';
 const sample=async (code,kind,path,params)=>{
  try{
   const j=await request(path,params);
   for(const [key,x] of Object.entries(j)){
    const rows=unpack(x);
    console.log('Проверка',code,kind,key,rows.length,rows[0]?.TRADEDATE,rows.at(-1)?.TRADEDATE,x.columns.join(','));
   }
   return j;
  }catch(e){console.log('Проверка',code,kind,e.name,e.message);return null}
 };
 const daily=await sample('IMOEXF','День','history/engines/futures/markets/forts/securities/IMOEXF',{from:'2026-12-21',till:date});
 const samples=await Promise.all(codes.map(code=>sample(code,'М5','datashop/algopack/fo/tradestats/'+code,{from:date,till:date})));
 await Promise.all(codes.map(code=>sample(code,'Сделки','engines/futures/markets/forts/securities/'+code+'/trades',{limit:10})));
 if(!daily?.history?.data?.length)throw Error('Нет контрольного ответа RFUD');
 console.log('Проверка','Покрытие М5',samples.filter(x=>x?.data?.data?.length||x?.tradestats?.data?.length).length);
}
run().catch(e=>{console.error('Проверка',e.message);process.exitCode=1});
