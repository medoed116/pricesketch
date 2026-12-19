// Read-only December 2026 MOEX daily-candle audit. No portfolio data or production writes.
import { mkdir, writeFile } from 'node:fs/promises';
const base = 'https://iss.moex.com/iss/engines/futures/markets/forts/boards/RFUD/securities';
const published = 'https://medoed116.github.io/pricesketch/data/market';
const out = 'reports/moex-daily-2026-12';
await mkdir(out, { recursive: true });
const records = [];
const failures = [];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function json(url) {
  let last;
  for (let attempt=0;attempt<3;attempt++) {
    try {
      const response=await fetch(url,{signal:AbortSignal.timeout(15000),headers:{'accept':'application/json'}});
      if (!response.ok) throw Error('HTTP '+response.status);
      return await response.json();
    } catch(e) {last=e; if(attempt<2) await sleep(1200*(attempt+1));}
  }
  throw last;
}
function rows(table) {
  if (!table || !Array.isArray(table.columns) || !Array.isArray(table.data)) throw Error('invalid table');
  return table.data.map(row=>Object.fromEntries(table.columns.map((col,i)=>[col,row[i]])));
}
const field=['open','high','low','close','volume'];
const fmt=x=>x==null?'':String(x);
const csvEscape=x=>'"'+fmt(x).replaceAll('"','""')+'"';
for(const ticker of ['MMM7','MMH7']) {
  try {
    const raw=[];
    for(let start=0;start<1000;start+=100) {
      const url=new URL(base+'/'+ticker+'/candles.json');
      for(const [key,val] of Object.entries({'iss.meta':'off','iss.only':'candles',interval:'24',from:'2026-12-01',till:'2026-12-22',start:String(start)})) url.searchParams.set(key,val);
      const page=rows((await json(url)).candles);
      raw.push(...page);
      if(page.length<100) break;
    }
    await writeFile(out+'/'+ticker+'-moex.json',JSON.stringify(raw,null,2)+'\n');
    let local=[];
    try {
      const data=await json(published+'/'+ticker+'/D/tail.json');
      if(!Array.isArray(data.candles)) throw Error('invalid published candles');
      local=data.candles.map(c=>({...c,date:new Date(c.time*1000).toLocaleDateString('en-CA',{timeZone:'Europe/Moscow'})}));
      await writeFile(out+'/'+ticker+'-published-metadata.json',JSON.stringify({dataVersion:data.dataVersion,updatedAt:data.updatedAt,pages:data.pages,lastMinute:data.lastMinute,tailCount:local.length},null,2)+'\n');
    }catch(e){failures.push(ticker+' published tail: '+String(e));}
    const byDate=new Map(local.map(c=>[c.date,c]));
    for(const c of raw) {
      const date=c.begin.slice(0,10);
      const p=byDate.get(date);
      const different=p?field.filter(k=>Math.abs(Number(c[k])-Number(p[k]))>1e-8):[];
      records.push({ticker,date,begin:c.begin,end:c.end,...Object.fromEntries(field.map(k=>['moex_'+k,c[k]])),...Object.fromEntries(field.map(k=>['published_'+k,p?.[k]])),status:!p?'MISSING_IN_TAIL':different.length?'DIFF_'+different.join('_'):'MATCH',moex_color:c.close>c.open?'green':c.close<c.open?'red':'doji'});
    }
  }catch(e){failures.push(ticker+' MOEX: '+String(e));}
}
const columns=['ticker','date','begin','end',...field.map(x=>'moex_'+x),...field.map(x=>'published_'+x),'moex_color','status'];
await writeFile(out+'/comparison.csv',[columns.join(','),...records.map(r=>columns.map(k=>csvEscape(r[k])).join(','))].join('\n')+'\n');
await writeFile(out+'/status.json',JSON.stringify({records:records.length,failures,disclaimer:'Published tail may omit earlier history. Compare exact trading date; no values invented.'},null,2)+'\n');
console.log(JSON.stringify({records:records.length,failures,discrepancies:records.filter(r=>r.status!=='MATCH')},null,2));
if(failures.length || !records.length) process.exitCode=1;
