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
 const parts=js.split('***/ "./js/ncc/').filter(x=>x.includes('el: \'#derivativesMarketRatesApp\'')||x.includes('ratesVueMixin'));
 const lines=parts.join('\\n').split('\\n').map(s=>s.trim()).filter(s=>s.length<450&&/url|\.get\(|\.post\(|params[.[]|\.json|\.csv|assetcode|fetch\(|iss|\/futures|\/risk|rms|request\(|\/deriv/i.test(s)&&!s.includes('searchParams'));
 for(const line of [...new Set(lines)].slice(0,140))console.log('НКЦ',line.slice(0,240));
}
run().catch(e=>{console.error('НКЦ',e.message);process.exitCode=1});
