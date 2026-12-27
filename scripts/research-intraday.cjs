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

async function request(path,params){
 const url=new URL('https://iss.moex.com/iss/'+path+'.json');
 url.search=new URLSearchParams({'iss.meta':'off',...params});
 for(let i=0;i<3;i++){
  try{return await download(url)}catch(e){
   if(i===2||/^HTTP 4/.test(e.message))throw e;
   await new Promise(ok=>setTimeout(ok,1200*(i+1)));
  }
 }
}
async function run(){
 for(const [name,path,params] of [
  ['Срез','datashop/algopack/fo/tradestats/IMOEXF',{from:'2026-12-21',till:'2026-12-25',limit:1000}],
  ['Сделки','engines/futures/markets/forts/securities/IMOEXF/trades',{limit:5}],
  ['Свечи','engines/futures/markets/forts/securities/IMOEXF/candles',{from:'2026-12-25',till:'2026-12-25',interval:10}]
 ]){
  try{
   const j=await request(path,params);
   for(const [key,x] of Object.entries(j)){
    const rows=unpack(x);
    console.log('Проверка',name,key,x.columns.join(','),rows.length,rows[0]?.TRADEDATE,rows.at(-1)?.TRADEDATE);
   }
  }catch(e){console.log('Проверка',name,e.message)}
 }
}
run().catch(e=>{console.error(e.message);process.exitCode=1});
