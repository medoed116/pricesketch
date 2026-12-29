'use strict';
const fs = require('node:fs');
const path = require('node:path');
const CONTRACTS = Object.freeze(['IMOEXF','CNYRUBF','USDRUBF']);
const SOURCE = 'https://www.moex.com/ru/derivatives/perpetual-futures/';
const clean = value => String(value).replace(/<[^>]*>/g,' ').replace(/&nbsp;|&#160;/gi,' ').replace(/&amp;/gi,'&').replace(/\s+/g,' ').trim();
function parseNumber(value) {
  const normalized=String(value).replace(/[\s\u00a0]/g,'').replace(',','.');
  const n=Number(normalized);
  if(!Number.isFinite(n)||n<=0)throw Error('Invalid positive MOEX margin value: '+value);
  return n;
}
function extractMargin(html, code) {
  const text=clean(html);
  const buyLabel='ГО на покупку, руб./контракт';
  const sellLabel='ГО на продажу, руб./контракт';
  const dateLabel='Данные по ГО на';
  const number='([0-9][0-9\\s\\u00a0]*[,.][0-9]{2})';
  const buy=text.match(new RegExp(buyLabel+'\\s*\\*?\\s*'+number,'i'));
  const sell=text.match(new RegExp(sellLabel+'\\s*\\*?\\s*'+number,'i'));
  const date=text.match(new RegExp(dateLabel+'\\s*(\\d{2}\\.\\d{2}\\.\\d{4})','i'));
  if(!buy||!sell||!date)throw Error(code+': official MOEX margin fields were not found');
  const [day,month,year]=date[1].split('.');
  const asOf=year+'-'+month+'-'+day;
  const buyValue=parseNumber(buy[1]),sellValue=parseNumber(sell[1]);
  if(!Number.isFinite(Date.parse(asOf+'T00:00:00Z')))throw Error(code+': invalid margin date');
  return {buy:buyValue,sell:sellValue,asOf,concentrationLevel:1};
}
async function collect(fetchImpl=fetch, now=new Date()) {
  const instruments={};
  for(const code of CONTRACTS) {
    const response=await fetchImpl(SOURCE+code.toLowerCase(),{headers:{'user-agent':'PriceSketch-MOEX-margin-collector/1.0'}});
    if(!response.ok)throw Error('MOEX '+code+' HTTP '+response.status);
    instruments[code]=extractMargin(await response.text(),code);
  }
  return {version:1,source:'MOEX official perpetual-futures instrument cards',
    sourceUrlTemplate:SOURCE+'{code}',retrievedAt:now.toISOString(),instruments};
}
if(require.main===module){
  const output=process.argv[2]||'public/moex-margin-map-v3/margin.json';
  collect().then(data=>{
    fs.mkdirSync(path.dirname(output),{recursive:true});
    fs.writeFileSync(output,JSON.stringify(data,null,2)+'\n');
    console.log(JSON.stringify(data,null,2));
  }).catch(error=>{console.error(error.message);process.exitCode=1});
}
module.exports={CONTRACTS,parseNumber,extractMargin,collect};
