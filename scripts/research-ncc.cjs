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
 const ref=await download(new URL('https://iss.moex.com/iss/engines/futures/markets/forts/securities.json?iss.meta=off&iss.only=securities'));
 const list=unpack(ref.securities).filter(x=>codes.includes(x.SECID));
 for(const x of list)console.log('НКЦ',x.SECID,x.ASSETCODE,x.INITIALMARGIN,x.SHORTNAME);
 const today=unpack((await rates('',{from:date,till:date})).limits);
 for(const asset of ['IMOEX','CNYRUBTOM','USDRUBTOM']){
   console.log('НКЦ',JSON.stringify(today.find(r=>r.ASSETCODE===asset)));
   const x=await rates(asset,{from:'2025-01-03',till:date});
   console.log('НКЦ',asset,x.limits?.data.length,JSON.stringify(x['limits.cursor']?.data),JSON.stringify(x.limits?.data[0])?.slice(0,180));
 }
}
run().catch(e=>{console.error('НКЦ',e.message);process.exitCode=1});
