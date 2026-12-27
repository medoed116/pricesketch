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
async function collect(code,fetcher=download,now=Date.now(),extra=false){
 const fields=columns.slice();
 if(!codes.includes(code))throw Error('Неизвестный код');
 const day=offset=>new Date(now+10800000-86400000*offset).toISOString().slice(0,10);
 const out=[],seen=new Set();
 let start=0,total=null;
 for(let page=0;page<12;page++){
  const u=new URL('https://iss.moex.com/iss/history/engines/futures/markets/forts/securities/'+code+'.json');
  u.search=new URLSearchParams({from:day(725),till:day(1),'history.columns':columns.join(','),'iss.meta':'off',start:String(start)});
  if(extra)u.searchParams.delete("history.columns");
  let j;
  for(let attempt=1;attempt<=3;attempt++){
    try{j=await fetcher(u);break}catch(err){if(attempt===3)throw err;await new Promise(r=>setTimeout(r,attempt*1200))}
  }
  const rows=unpack(j.history);
  if(extra&&page===0){
   console.log('Итоги ISS',code,j.history.columns.join(','));
   for(const key of j.history.columns.map(k=>k.toUpperCase())){
    if(/DIV|SWAP|SETTLEPRICE/.test(key)&&!fields.includes(key))fields.push(key);
   }
  }
  if(j['history.cursor']){
    const cur=unpack(j['history.cursor'])[0];
    if(cur?.INDEX!==start||!Number.isInteger(cur.TOTAL)||(total!==null&&cur.TOTAL!==total)||cur.TOTAL<start+rows.length)throw Error('Несогласованные страницы');
    total=cur.TOTAL;
  }
  if(!rows.length){if(total!==null&&start<total)throw Error('Неполная история');break}
  for(const r of rows){
    if(r.BOARDID!=='RFUD')continue;
    if(r.SECID!==code||!/^\d{4}-\d{2}-\d{2}$/.test(r.TRADEDATE)||r.TRADEDATE<day(725)||r.TRADEDATE>day(1)||seen.has(r.TRADEDATE))throw Error('Неверная дата, дубликат или код');
    seen.add(r.TRADEDATE);
    if(r.VOLUME===0||[r.OPEN,r.LOW,r.HIGH,r.CLOSE].every(x=>x===null))continue;
    if(![r.OPEN,r.LOW,r.HIGH,r.CLOSE].every(x=>Number.isFinite(x)&&x>0)||r.LOW>Math.min(r.OPEN,r.CLOSE)||r.HIGH<Math.max(r.OPEN,r.CLOSE)||!Number.isSafeInteger(r.OPENPOSITION)||r.OPENPOSITION<0||!(r.VOLUME>0))throw Error('Некорректные данные за '+r.TRADEDATE);
    out.push(fields.map(k=>r[k]??null));
  }
  start+=rows.length;
  if(start===total)break;
  if(page===11)throw Error('Слишком много страниц');
 }
 out.sort((a,b)=>a[2].localeCompare(b[2]));
 if(out.length<90)throw Error('Менее 90 торговых дней');
 return {columns:fields,data:out};
}
async function run(){
 const result={format:'moex-daily-v1',history:{}};
 for(const code of codes){
  try{
   const hist=await collect(code,download,Date.now(),true);result.history[code]=hist;
   console.log(code,hist.data.length,hist.data[0][2],hist.data.at(-1)[2]);
  }catch(e){console.error(code,e.message);process.exitCode=1}
 }
 if(Object.keys(result.history).length>0){
   const path='MOEX-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';
   fs.writeFileSync(path,JSON.stringify(result),{flag:'wx'});console.log('Файл:',path);
 }
}
module.exports={collect,columns};if(require.main===module)run().catch(e=>{console.error(e.message);process.exitCode=1});
