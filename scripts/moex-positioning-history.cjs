'use strict';

const fs = require('node:fs');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const execFileAsync = promisify(execFile);
const INSTRUMENTS = Object.freeze([
  { secId: 'IMOEXF', assetCode: 'IMOEX', label: 'Индекс МосБиржи' },
  { secId: 'CNYRUBF', assetCode: 'CNY', label: 'Юань / рубль' },
  { secId: 'USDRUBF', assetCode: 'Si', label: 'Доллар / рубль' }
]);
const BASE = 'https://web.moex.com/moex-web-iss-api/api/v1/open-position/F/';
const MAX_BYTES = 256 * 1024;
const TIMEOUT_MS = 15000;
const isInt = n => Number.isSafeInteger(n) && n >= 0;
function section(payload,key) {
  if (Array.isArray(payload)) return payload.find(x=>x&&!Array.isArray(x)&&typeof x==='object'&&x[key]!==undefined)??null;
  return payload&&typeof payload==='object'&&payload[key]!==undefined?payload:null;
}
function normalizeDaily(meta,date,payload) {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||Number.isNaN(Date.parse(date+'T00:00:00Z')))throw Error('Некорректная дата запроса');
  const rows=section(payload,'openpositions')?.openpositions;
  if(!Array.isArray(rows))throw Error(meta.secId+': нет массива openpositions');
  if(rows.length===0)return null;
  if(rows.length!==4)throw Error(meta.secId+': ожидались четыре строки');
  const stamps=new Set(rows.map(r=>String(r.tradedate||'')));
  if(stamps.size!==1)throw Error(meta.secId+': несовпадающие даты строк');
  const [stamp]=stamps;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(stamp)||stamp!==date)throw Error(meta.secId+': дата ответа не совпадает с запросом');
  const row=rows.find(r=>r.title==='Кол-во контрактов, шт.'&&r.type==='F');
  if(!row||row.asset!==meta.assetCode)throw Error(meta.secId+': неверный актив');
  for(const k of ['long_fiz','short_fiz','long_jur','short_jur','total'])if(!isInt(row[k]))throw Error(meta.secId+': некорректное поле '+k);
  const long=row.long_fiz+row.long_jur,short=row.short_fiz+row.short_jur;
  if(long!==short||row.total!==long+short)throw Error(meta.secId+': нарушен баланс Long/Short');
  return {date,tradedAt:stamp,secId:meta.secId,assetCode:meta.assetCode,longFiz:row.long_fiz,shortFiz:row.short_fiz,longJur:row.long_jur,shortJur:row.short_jur,longTotal:long,shortTotal:short,grossSides:row.total,openInterest:long};
}
async function fetchDaily(meta,date,fetchImpl=null) {
 const url=BASE+encodeURIComponent(meta.assetCode)+'?lang=ru&date='+encodeURIComponent(date);
 let last;
 for(let attempt=1;attempt<=3;attempt++){
  try{
   let text,finalUrl;
   if(fetchImpl){
    const r=await fetchImpl(new URL(url),{redirect:'follow',signal:AbortSignal.timeout(TIMEOUT_MS),headers:{accept:'application/json','user-agent':'PriceSketch-MOEX-positioning-history/1.0'}});
    finalUrl=r.url||url;
    if(!r.ok)throw Error('HTTP '+r.status);
    if(!r.body)throw Error('Пустой ответ');
    const reader=r.body.getReader(),chunks=[];let size=0;
    while(true){const p=await reader.read();if(p.done)break;size+=p.value.byteLength;if(size>MAX_BYTES){await reader.cancel();throw Error('Ответ превышает лимит');}chunks.push(Buffer.from(p.value));}
    text=Buffer.concat(chunks).toString('utf8');
   } else {
    // Node's built-in fetch does not use the HTTPS proxy configured on GitHub-hosted
    // runners. curl does, while retaining normal TLS verification and proxy settings.
    const args=['--fail','--show-error','--silent','--location','--connect-timeout','20','--max-time','45','--retry','5','--retry-all-errors','--retry-delay','2','--max-filesize',String(MAX_BYTES),'--write-out','\\n__PS_META__%{http_code} %{url_effective}'];
    if(process.env.MOEX_CURL_CA_BUNDLE)args.push('--cacert',process.env.MOEX_CURL_CA_BUNDLE);
    args.push(url);
    const result=await execFileAsync('curl',args,{encoding:'utf8',timeout:240000,maxBuffer:MAX_BYTES+4096,windowsHide:true});
    const marker=result.stdout.lastIndexOf('\\n__PS_META__');
    if(marker<0)throw Error('curl не вернул метаданные ответа');
    text=result.stdout.slice(0,marker);
    const metaLine=result.stdout.slice(marker+'\\n__PS_META__'.length).trim();
    const match=metaLine.match(/^(\\d{3}) (https:.+)$/);
    if(!match)throw Error('Некорректные метаданные curl');
    if(Number(match[1])<200||Number(match[1])>=300)throw Error('HTTP '+match[1]);
    finalUrl=match[2];
   }
   const final=new URL(finalUrl);
   if(final.protocol!=='https:'||!(final.hostname==='moex.com'||final.hostname.endsWith('.moex.com')))throw Error('Недопустимый redirect origin');
   if(Buffer.byteLength(text,'utf8')>MAX_BYTES)throw Error('Ответ превышает лимит');
   let json;try{json=JSON.parse(text);}catch{throw Error('Некорректный JSON');}
   return normalizeDaily(meta,date,json);
  }catch(e){last=e;if(attempt<3)await new Promise(r=>setTimeout(r,500*attempt));}
 }
 const cause=last?.cause;const detail=[last?.message,cause?.code,cause?.message].filter(Boolean).join(' | ');
 throw Error(meta.secId+' '+date+': '+detail.slice(0,500));
}
function mergeHistory(previous,records,checkedAt=new Date().toISOString()){
 const existing=previous&&previous.version===1&&previous.method==='moex-open-position-daily-history-v1'&&Array.isArray(previous.records)?previous.records:[];
 const map=new Map();
 for(const item of [...existing,...records]){
  if(!item||!/^\d{4}-\d{2}-\d{2}$/.test(item.date)||!INSTRUMENTS.some(x=>x.secId===item.secId))throw Error('Некорректная запись истории');
  map.set(item.date+'|'+item.secId,item);
 }
 return {version:1,method:'moex-open-position-daily-history-v1',checkedAt,source:'MOEX official open-position historical API',granularity:'daily',records:[...map.values()].sort((a,b)=>a.date.localeCompare(b.date)||a.secId.localeCompare(b.secId))};
}
async function collectHistory({dates,previous=null,fetchImpl=fetch,now=new Date()}){
 const records=[];
 for(const date of dates)for(const meta of INSTRUMENTS){const item=await fetchDaily(meta,date,fetchImpl);if(item)records.push(item);}
 return mergeHistory(previous,records,now.toISOString());
}
if(require.main===module){
 const output=process.argv[2]||'moex-positioning-history.json',dates=process.argv.slice(3);
 if(!dates.length){console.error('Usage: node scripts/moex-positioning-history.cjs OUTPUT YYYY-MM-DD [...]');process.exitCode=2;}
 else{
  let previous=null;try{previous=JSON.parse(fs.readFileSync(output,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
  collectHistory({dates,previous}).then(data=>{fs.writeFileSync(output,JSON.stringify(data,null,2)+'\n');console.log('MOEX daily history:',data.records.length,'records');}).catch(e=>{console.error(e.message);process.exitCode=1;});
 }
}
module.exports={INSTRUMENTS,section,normalizeDaily,fetchDaily,mergeHistory,collectHistory};
