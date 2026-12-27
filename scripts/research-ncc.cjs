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
 const js=await get('/js/ncc/dbg/derivativesMarketRates.js');
 const lines=js.split('\\n').map(s=>s.trim()).filter(s=>s.length<550&&/\/iss\/|url:|\/rates\/|\.get\(|\.post\(|params\[|params\.|formatDateToISS\(|\.json|\.csv|\/rms\/|assetcode|fetch\(/i.test(s));
 for(const line of [...new Set(lines)].slice(-50))console.log('НКЦ',line.slice(0,195));
}
run().catch(e=>{console.error('НКЦ',e.message);process.exitCode=1});
