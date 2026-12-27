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
   const req=https.get(url,{ca:[...tls.rootCertificates,root],rejectUnauthorized:true,agent:false,signal:AbortSignal.timeout(25000)},res=>{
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
 for(let i=0;i<3;i++){
  try{return await download(url)}catch(e){
   if(i===2||/^HTTP 4/.test(e.message))throw e;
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

// Номера сделок ISS длиннее безопасного целого JS. Читаем без округления.
// Время интервала — московское, левая граница включена. Пустые интервалы не достраиваем.
const assert=require('node:assert/strict');
function aggregate(rows,code){
 const bins=[];
 let session,prior='',id=0n;
 for(const r of rows){
  const date=r.TRADEDATE,time=r.TRADETIME,oi=r.OPENPOSITION,n=r.QUANTITY;
  assert.equal(r.SECID,code);
  assert(/^\d{4}-\d\d-\d\d$/.test(date)&&/^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(time));
  session??=r.TRADE_SESSION_DATE;
  assert(session&&session===r.TRADE_SESSION_DATE&&date<=session);
  assert(date+time>=prior,'Нарушен порядок времени');
  assert(BigInt(r.TRADENO)>id,'Нарушен порядок номеров сделок');
  id=BigInt(r.TRADENO);prior=date+time;
  assert(Number.isSafeInteger(oi)&&oi>0&&Number.isSafeInteger(n)&&n>0);
  const key=date+' '+time.slice(0,3)+String(Math.floor(Number(time.slice(3,5))/5)*5).padStart(2,'0');
  if(bins.at(-1)?.start!==key)bins.push({start:key,open:oi,high:oi,low:oi,close:oi,volume:0,count:0});
  const b=bins.at(-1);
  b.high=Math.max(b.high,oi);b.low=Math.min(b.low,oi);b.close=oi;b.volume+=n;b.count++;
 }
 assert(bins.length);
 return {session,bins,lastTime:prior.slice(0,10)+' '+prior.slice(10),lastId:String(id)};
}
function testBars(){
 const r={SECID:'X',TRADEDATE:'2026-12-26',TRADE_SESSION_DATE:'2026-12-28',TRADETIME:'10:04:59',OPENPOSITION:500,QUANTITY:2,TRADENO:'2000000000000000001'};
 const t={...r,TRADENO:'2000000000000000002',OPENPOSITION:498};
 const u={...t,TRADETIME:'10:05:00',TRADENO:'2000000000000000003'};
 const a=aggregate([r,t,u],'X');
 assert.equal(a.bins.length,2);assert.equal(a.bins[0].low,498);assert.equal(a.bins[0].volume,4);
 assert.throws(()=>aggregate([r,r],'X'));assert.throws(()=>aggregate([r,{...t,OPENPOSITION:null}],'X'));
 assert.throws(()=>aggregate([r,{...t,TRADE_SESSION_DATE:'2026-12-29'}],'X'));
}
async function snapshot(code){
 const rows=[];
 for(let start=0;start<100000;start+=1000){
  const j=await request('engines/futures/markets/forts/securities/'+code+'/trades',{start,limit:1000});
  const page=unpack(j.trades);
  rows.push(...page);
  if(page.length<1000)break;
 }
 assert(rows.length<100000,'Достигнут лимит пилота, неполная лента');
 const snap=aggregate(rows,code);
 const from=new Date(Date.parse(snap.session)-15*86400000).toISOString().slice(0,10);
 const hist=await request('history/engines/futures/markets/forts/securities/'+code,{from,till:snap.session});
 const prev=unpack(hist.history).filter(x=>x.SECID===code&&x.BOARDID==='RFUD'&&x.TRADEDATE<snap.session&&x.VOLUME>0).sort((a,b)=>a.TRADEDATE.localeCompare(b.TRADEDATE)).at(-1);
 assert(prev?.OPENPOSITION>0&&prev.TRADEDATE<rows[0].TRADEDATE);
 const minimum=Math.min(...snap.bins.map(b=>b.low));
 const summary={code,session:snap.session,previous:prev.TRADEDATE,base:prev.OPENPOSITION,rows:rows.length,bins:snap.bins.length,minimum,last:snap.bins.at(-1).close,time:snap.lastTime};
 console.log('Проверка',JSON.stringify(summary));
 return {...snap,summary,provisional:true};
}
async function run(){
 test();testBars();
 const results=await Promise.all(codes.map(snapshot));
 assert.equal(new Set(results.map(x=>x.session)).size,1);
 fs.writeFileSync('MOEX-M5.json',JSON.stringify(results),{flag:'wx'});
}
if(require.main===module)run().catch(e=>{console.error('Проверка',e.stack);process.exitCode=1});
module.exports={aggregate,analyze,test,testBars};
