// Диагностика: только чтение ISS и опубликованной истории, без изменения данных приложения.
import { mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const base = 'https://iss.moex.com/iss/engines/futures/markets/forts/boards/RFUD/securities';
const published = 'https://medoed116.github.io/pricesketch/data/market';
const out = 'reports/moex-daily-2026-12';
const from = '2026-12-01', till = '2026-12-22';
const fields = ['open', 'high', 'low', 'close', 'volume'];
const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit' });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
export function moscowDate(seconds) {
  if (!Number.isSafeInteger(seconds)) throw Error('Некорректное время опубликованной свечи');
  return formatter.format(new Date(seconds * 1000));
}
function endTime(candle) {
  if (typeof candle.end !== 'string' || !/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d:\d\d$/.test(candle.end)) throw Error('Некорректный конец свечи ISS');
  const ms = Date.parse(candle.end.replace(' ', 'T') + '+03:00');
  if (!Number.isFinite(ms)) throw Error('Некорректное время ISS');
  return ms;
}
function validOHLC(candle) {
  if (!fields.every(key => Number.isFinite(candle[key])) || candle.volume < 0 || candle.high < Math.max(candle.open, candle.close, candle.low) || candle.low > Math.min(candle.open, candle.close)) throw Error('Некорректный OHLCV');
}
function dateRows(candles, getDate, label) {
  const map = new Map();
  for (const candle of candles) {
    validOHLC(candle);
    const date = getDate(candle);
    if (!/^\d{4}-\d\d-\d\d$/.test(date) || !Number.isFinite(Date.parse(date))) throw Error('Некорректная торговая дата: '+label);
    if (map.has(date)) throw Error('Дубликат торговой даты: '+label+' '+date);
    map.set(date, candle);
  }
  return map;
}
export async function readPublished(fetchJson, url) {
  const first = await fetchJson(url+'/0.json');
  if (!Number.isSafeInteger(first.pages) || first.pages < 1 || !Number.isFinite(Date.parse(first.updatedAt)) || !Number.isSafeInteger(first.dataVersion)) throw Error('Некорректные метаданные снимка');
  const pages = [first];
  for (let i=1; i<first.pages; i++) pages.push(await fetchJson(url+'/'+i+'.json'));
  for (const [i, page] of pages.entries()) {
    if (page.pages!==first.pages || page.updatedAt!==first.updatedAt || page.dataVersion!==first.dataVersion) throw Error('Снимок изменился при чтении страниц');
    if (!Array.isArray(page.candles) || !page.candles.length || page.candles.length>500 || (i<pages.length-1 && page.candles.length!==500)) throw Error('Неполная страница '+i);
  }
  const candles = pages.slice().reverse().flatMap(page=>page.candles);
  for (let i=1;i<candles.length;i++) if (candles[i-1].time>=candles[i].time) throw Error('Нарушен порядок опубликованных свечей');
  dateRows(candles, c=>moscowDate(c.time), 'PriceSketch');
  return { pages, candles, updatedAt:first.updatedAt, dataVersion:first.dataVersion };
}
export function compareDaily(ticker, raw, snapshot, now, start=from, end=till) {
  const moex = dateRows(raw, c=>c.begin.slice(0,10), 'ISS');
  const local = dateRows(snapshot.candles, c=>moscowDate(c.time), 'PriceSketch');
  const today = moscowDate(Math.floor(now/1000));
  const dates = [...new Set([...moex.keys(), ...local.keys()])].filter(d=>d>=start&&d<=end).sort();
  return dates.map(date=>{
    const c=moex.get(date), p=local.get(date);
    const sourceEnd=c?endTime(c):undefined;
    const different=c&&p?fields.filter(key=>Math.abs(c[key]-p[key])>1e-8):[];
    // Торговая дата ISS может быть позже календарной даты (вечерняя/выходная сессия).
    // Для активной свечи end может обозначать последнее наблюдение, а не закрытие сессии.
    // Текущую и будущую торговые даты считаем предварительными независимо от end.
    const status=!c?(date>=today?'PROVISIONAL_PUBLISHED_ONLY':'PUBLISHED_ONLY'):date>=today||sourceEnd>now?'PROVISIONAL_ISS':sourceEnd>Date.parse(snapshot.updatedAt)?'SNAPSHOT_BEFORE_ISS_END':!p?'MISSING_IN_HISTORY':different.length?'DIFF_'+different.join('_'):'MATCH';
    return {ticker,date,begin:c?.begin,end:c?.end, ...Object.fromEntries(fields.map(k=>['moex_'+k,c?.[k]])), ...Object.fromEntries(fields.map(k=>['published_'+k,p?.[k]])), status, moex_color:c?(c.close>c.open?'green':c.close<c.open?'red':'doji'):'unknown'};
  });
}
async function json(url) {
  let last;
  for(let attempt=0;attempt<3;attempt++) {
    try {
      const response=await fetch(url,{signal:AbortSignal.timeout(15000),headers:{accept:'application/json'}});
      if(!response.ok) throw Error('HTTP '+response.status);
      return await response.json();
    } catch(e){last=e;if(attempt<2)await sleep(1200*(attempt+1));}
  }
  throw last;
}
function rows(table) {
  if (!Array.isArray(table?.columns)||!Array.isArray(table?.data)) throw Error('Некорректная таблица ISS');
  return table.data.map(row=>Object.fromEntries(table.columns.map((col,i)=>[col,row[i]])));
}
async function main() {
  await mkdir(out,{recursive:true});
  const records=[],failures=[],now=Date.now();
  for(const ticker of ['MMM7','MMH7']) {
    try {
      const raw=[];
      for(let start=0;;start+=100) {
        const url=new URL(base+'/'+ticker+'/candles.json');
        for(const [key,value] of Object.entries({'iss.meta':'off','iss.only':'candles',interval:'24',from,till,start:String(start)})) url.searchParams.set(key,value);
        const response=await json(url), page=rows(response.candles);
        await writeFile(`${out}/${ticker}-iss-${start}.json`,JSON.stringify(response,null,2)+'\n');
        raw.push(...page);
        dateRows(raw,c=>c.begin.slice(0,10),'ISS');
        if(page.length<100) break;
      }
      if(!raw.length) throw Error('Пустой ответ ISS');
      let snapshot;
      try {snapshot=await readPublished(json,published+'/'+ticker+'/D');}
      catch {snapshot=await readPublished(json,published+'/'+ticker+'/D');}
      for(const [i,page] of snapshot.pages.entries()) await writeFile(`${out}/${ticker}-published-${i}.json`,JSON.stringify(page,null,2)+'\n');
      const result=compareDaily(ticker,raw,snapshot,now);
      records.push(...result);
      console.log(JSON.stringify({ticker,updatedAt:snapshot.updatedAt,dataVersion:snapshot.dataVersion,pages:snapshot.pages.length,records:result},null,2));
    } catch(e){failures.push(ticker+': '+String(e));}
  }
  const columns=['ticker','date','begin','end',...fields.map(k=>'moex_'+k),...fields.map(k=>'published_'+k),'moex_color','status'];
  const csvEscape=x=>'"'+String(x??'').replaceAll('"','""')+'"';
  await writeFile(out+'/comparison.csv',[columns.join(','),...records.map(r=>columns.map(k=>csvEscape(r[k])).join(','))].join('\n')+'\n');
  const counts=Object.fromEntries([...new Set(records.map(r=>r.status))].map(status=>[status,records.filter(r=>r.status===status).length]));
  const summary={checkedAt:new Date(now).toISOString(),records:records.length,counts,failures};
  await writeFile(out+'/status.json',JSON.stringify(summary,null,2)+'\n');
  console.log(JSON.stringify(summary,null,2));
  if(failures.length||!records.length)process.exitCode=1;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) await main();
