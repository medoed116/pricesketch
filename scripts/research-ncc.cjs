// Дневные сессии RFUD от MOEX ISS. Только публичная история. Node.js 20+.
// Не меняет хранилище сертификатов ОС. Дополнительный корень действует лишь для запросов к iss.moex.com.
const https=require('node:https'),tls=require('node:tls'),fs=require('node:fs');
const {X509Certificate}=require('node:crypto');
const root=fs.readFileSync('scripts/certificates/russian-trusted-root.crt','utf8');
const pin='D2:6D:2D:02:31:B7:C3:9F:92:CC:73:85:12:BA:54:10:35:19:E4:40:5D:68:B5:BD:70:3E:97:88:CA:8E:CF:31';
if(new X509Certificate(root).fingerprint256!==pin)throw Error('Неверный сертификат');
const columns='SECID,BOARDID,TRADEDATE,OPEN,HIGH,LOW,CLOSE,OPENPOSITION,VOLUME,WAPRICE,SWAPRATE'.split(',');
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
async function run(){
 const date='2026-12-25';
 const j=await rates('',{from:date,till:date});
 for(const [k,v] of Object.entries(j)){
  console.log('НКЦ',k,v.columns,v.data.length);
  if(k==='limits'){
   const rows=unpack(v);
   console.log('НКЦ',JSON.stringify(Object.keys(rows[0]||{})),rows.map(x=>x.ASSETCODE).join(',').slice(0,1400));
  }else console.log('НКЦ',JSON.stringify(v.data[0]).slice(0,180));
 }
 for(const code of codes){
   const x=await rates(code,{from:'2025-01-03',till:date});
   console.log('НКЦ',code,x.limits?.data.length,JSON.stringify(x['limits.cursor']?.data),JSON.stringify(x.limits?.data[0]).slice(0,180));
 }
}
run().catch(e=>{console.error('НКЦ',e.message);process.exitCode=1});
