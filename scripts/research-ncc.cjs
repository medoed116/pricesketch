// Проверяем публичный источник НКЦ. Ставки по активу и момент обновления
// сохраняются отдельно от ГО контракта. До проверки единиц и времени
// действия в расчёт карты не передаём. Пропуски не заполняем.
const https=require('node:https'),tls=require('node:tls'),fs=require('node:fs');
const host='https://www.nationalclearingcentre.ru';
const root=fs.readFileSync('scripts/certificates/russian-trusted-root.crt','utf8');
async function get(path){
 const url=new URL(path,host);
 if(url.origin!==host)throw Error('Неизвестный источник');
 return new Promise((ok,fail)=>{
  https.get(url,{ca:[...tls.rootCertificates,root],agent:false,signal:AbortSignal.timeout(20000)},r=>{
   if(r.statusCode!==200){r.resume();return fail(Error('HTTP '+r.statusCode))}
   let s='';r.setEncoding('utf8');r.on('error',fail);
   r.on('data',x=>{s+=x;if(s.length>7000000)r.destroy(Error('Превышен размер ответа'))});
   r.on('end',()=>ok(s));
  }).on('error',fail);
 });
}
async function run(){
 const html=await get('/rates/derivativesMarketRates');
 const paths=[...html.matchAll(/<script[^>]*\bsrc=["']([^"']+)["']/gi)].map(x=>x[1]).filter(p=>p.startsWith('/')&&!p.startsWith('//'));
 console.log('НКЦ',html.length,paths.map(p=>p.split('?')[0]).join(' ').slice(-1400));
 function inspect(s){
  for(const x of [...s.matchAll(/.{0,100}(?:derivativesMarketRates|derivatives_market_rates|mr1\b).{0,145}/ig)].slice(0,10))console.log('НКЦ',x[0]);
 }
 inspect(html);
 for(const p of paths.filter(p=>/rates|derivatives|bundle|app[.-]|main[.-]/i.test(p)).slice(-7))inspect(await get(p));
}
run().catch(e=>{console.error('НКЦ',e.message);process.exitCode=1});
