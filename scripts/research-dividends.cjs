// Дневные значения индекса дивидендов от MOEX ISS. Только публичная история. Node.js 20+.
// Не меняет хранилище сертификатов ОС. Дополнительный корень действует лишь для запросов к iss.moex.com.
const https=require('node:https'),tls=require('node:tls'),fs=require('node:fs');
const {X509Certificate}=require('node:crypto');
const root=fs.readFileSync('scripts/certificates/russian-trusted-root.crt','utf8');
const pin='D2:6D:2D:02:31:B7:C3:9F:92:CC:73:85:12:BA:54:10:35:19:E4:40:5D:68:B5:BD:70:3E:97:88:CA:8E:CF:31';
if(new X509Certificate(root).fingerprint256!==pin)throw Error('Неверный сертификат');
function download(url){
 return new Promise((ok,fail)=>{
   if(url.origin!=='https://iss.moex.com')return fail(Error('Неизвестный адрес'));
   const req=https.get(url,{ca:[...tls.rootCertificates,root],rejectUnauthorized:true,agent:false,signal:AbortSignal.timeout(30000)},res=>{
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

// Период исходного архива V1. Не интерполируем отсутствующие даты.
async function run(){
 const from='2025-01-03',till='2026-12-25',values={};
 let start=0,total=null;
 for(let page=0;page<12;page++){
  const u=new URL('https://iss.moex.com/iss/history/engines/stock/markets/index/securities/IMOEXDIV.json');
  u.search=new URLSearchParams({from,till,start:String(start),'iss.meta':'off'});
  let j;
  for(let attempt=1;attempt<=4;attempt++){
   try{j=await download(u);break}catch(e){if(attempt===4)throw e;await new Promise(ok=>setTimeout(ok,attempt*1500))}
  }
  const rows=unpack(j.history);
  if(page===0)console.log('Индекс',j.history.columns.join(','));
  const cursor=unpack(j['history.cursor'])[0];
  if(cursor?.INDEX!==start||!Number.isSafeInteger(cursor.TOTAL)||cursor.TOTAL<start+rows.length||
     (total!=null&&total!==cursor.TOTAL)||!rows.length)throw Error('Неполная история индекса');
  total=cursor.TOTAL;
  for(const x of rows){
   const d=x.TRADEDATE;
   if(x.SECID!=='IMOEXDIV'||!/^\d{4}-\d\d-\d\d$/.test(d)||d<from||d>till||Object.hasOwn(values,d)||!Number.isFinite(x.CLOSE)||x.CLOSE<0)throw Error('Проверить строку индекса '+d);
   values[d]=x.CLOSE;
  }
  start+=rows.length;
  if(start===total)break;
 }
 if(!start||start!==total)throw Error('Неполный ответ');
 console.log('Индекс',start,'дней, ненулевых',Object.values(values).filter(x=>x>0).length);
 fs.writeFileSync('MOEX-IMOEXDIV.json',JSON.stringify(values),{flag:'wx'});
}
run().catch(e=>{console.error('Индекс',e.message);process.exitCode=1});
