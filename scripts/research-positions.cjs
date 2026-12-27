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

const assets={IMOEXF:'IMOEX',CNYRUBF:'CNYRUBTOM',USDRUBF:'USDRUBTOM'};
async function query(asset,start=0){
 const url=new URL('https://iss.moex.com/iss/statistics/engines/futures/markets/forts/openpositions/'+asset+'.json');
 url.search=new URLSearchParams({from:'2025-01-03',till:'2026-12-25',start:String(start),'iss.meta':'off'});
 for(let i=0;i<3;i++){
  try{return await download(url)}catch(e){if(i===2)throw e;await new Promise(r=>setTimeout(r,1300*(i+1)))}
 }
}
async function run(){
 for(const asset of Object.values(assets)){
  const j=await query(asset);
  for(const [name,t] of Object.entries(j)){
   console.log('ОИ',asset,name,t.columns.join(','),t.data.length,JSON.stringify(t.data[0])?.slice(0,220));
  }
 }
}
run().catch(e=>{console.error('ОИ',e.message);process.exitCode=1});
