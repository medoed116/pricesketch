// Read-only public MOEX sources audit. Not a production calendar and never consumed by chart code.
import {mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';

const root='artifacts/moex-public-evidence';
const scheduleOnly=process.argv.includes('--schedule-only');
const allTargets=[
 ['annual-calendar','https://www.moex.com/ru/tradingcalendar?year=2026'],
 ['weekend-original','https://www.moex.com/n95564'],
 ['weekend-amendment','https://www.moex.com/n103931?nt=111'],
 ['december-notice','https://www.moex.com/n105719?nt=111'],
 ['sessions','https://www.moex.com/torgovye-sessii-na-srochnom-rynke'],
 ['derivatives','https://www.moex.com/en/derivatives'],
 ...['20261218','20261219','20261220','20261221','20261222'].map(d=>[
  'archive-'+d,'https://www.moex.com/ru/archive/fortsmarketresults.aspx?day1='+d+'&def=2&ns=F',d
 ])
];
const targets=scheduleOnly?allTargets.filter(([id])=>['annual-calendar','sessions','derivatives'].includes(id)):allTargets;
const plain=s=>s.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,' ').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi,' ').replace(/<[^>]+>/g,' ').replace(/&nbsp;|&#160;/gi,' ').replace(/\s+/g,' ').trim();
const excerpt=(s,rx)=>[...s.matchAll(rx)].slice(0,8).map(m=>s.slice(Math.max(0,m.index-35),m.index+m[0].length+90));
await mkdir(root,{recursive:true});
const reports=[];
for(const [id,url,date] of targets){
 const entry={id,url,requestedDate:date??null,checkedAt:new Date().toISOString(),status:'unverified'};
 try {
  let response;
  const attempts=[];
  entry.attempts=attempts;
  for(let attempt=1;attempt<=(scheduleOnly?3:1);attempt++){
   try{
    response=await fetch(url,{headers:{'User-Agent':'PriceSketch-public-evidence-audit/1.0','Accept':'text/html,application/xhtml+xml'},signal:AbortSignal.timeout(20000)});
    attempts.push({attempt,status:response.status});
    if(response.ok||![408,429,500,502,503,504].includes(response.status)||attempt===(scheduleOnly?3:1))break;
    await response.body?.cancel();
   }catch(e){
    attempts.push({attempt,error:String(e),causeCode:e.cause?.code??null});
    if(attempt===(scheduleOnly?3:1))throw e;
   }
   await new Promise(resolve=>setTimeout(resolve,attempt*1500));
  }
  entry.httpStatus=response.status;entry.responseUrl=response.url;
  entry.contentType=response.headers.get('content-type');
  if(!response.ok) throw Error('HTTP '+response.status);
  const reader=response.body.getReader();const chunks=[];let length=0;
  while(true){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>8*1024*1024){await reader.cancel();throw Error('response exceeds diagnostic budget');}chunks.push(Buffer.from(value));}
  const bytes=Buffer.concat(chunks);entry.sha256=createHash('sha256').update(bytes).digest('hex');
  await writeFile(root+'/'+id+'.html',bytes);
  const charset=(entry.contentType?.match(/charset\s*=\s*["']?([\w-]+)/i)?.[1]??'utf-8');
  const body=new TextDecoder(charset).decode(bytes);
  const page=plain(body);
  entry.title=plain(body.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1]??'');
  entry.subscriptionNotice=/доступна только\s+подписчикам|available only to\s+subscribers/i.test(page);
  entry.dateEvidence=excerpt(page,/\b(?:19|20|21|22)\.12\.2026\b|(?:5|6|28|29)\s+(?:декабря|ноября)\s+2026/gi);
  entry.scheduleEvidence=excerpt(page,/торговый день\s+21\.12\.2026|дополнительная торговая сессия выходного дня|Saturday,\s*19\.12\.2026|Sunday,\s*20\.12\.2026|5 и 6 декабря|28 и 29 ноября/gi);
  if(date){
   // The legacy page may silently select the latest session for holidays or bad query parameters.
   // Inspect the date printed in the report, never trust the URL or treat a missing row as no trades.
   entry.displayDates=[...page.matchAll(/(?:Дата|Date)\s*:\s*(\d{2}\.\d{2}\.\d{4})(?:\s+(\d{2}:\d{2}))?/gi)].slice(0,8).map(m=>({date:m[1],time:m[2]??null}));
   const expected=date.slice(6,8)+'.'+date.slice(4,6)+'.'+date.slice(0,4);
   entry.exactDate=entry.displayDates.length>0&&entry.displayDates.every(x=>x.date===expected);
   entry.contractRows=[...body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(m=>plain(m[1])).filter(s=>/^(?:MMM7|MMH7)(?:\s|$)/.test(s)).slice(0,20);
   entry.status=entry.subscriptionNotice?'subscription-required':entry.exactDate&&entry.contractRows.length?'candidate-contract-evidence':'unverified';
  }else entry.status=entry.subscriptionNotice?'subscription-required':entry.scheduleEvidence.length||entry.dateEvidence.length?'candidate-schedule-evidence':'unverified';
 }catch(e){entry.error=String(e);entry.status='fetch-or-parse-failed';}
 reports.push(entry);
 console.log(JSON.stringify(entry));
 await writeFile(root+'/report.json',JSON.stringify({qualification:'Diagnostic candidates only; no calendar or candle coverage asserted',reports},null,2)+'\n');
}
const usable=reports.some(r=>r.status==='candidate-schedule-evidence')&&reports.some(r=>r.status==='candidate-contract-evidence');
console.log('Schedule and contract candidates both observed: '+usable);
if(scheduleOnly){
 const {verifyPublicFuturesCalendar}=await import('./moex-public-calendar.mjs');
 const {readFile}=await import('node:fs/promises');
 const data=await Promise.all(['annual-calendar','sessions','derivatives'].map(async id=>{
  const report=reports.find(r=>r.id===id);
  if(!report?.sha256||report.error||report.subscriptionNotice)throw Error('Unusable fresh public response: '+id);
  return readFile(root+'/'+id+'.html','utf8');
 }));
 const verified=verifyPublicFuturesCalendar(...data,2026,4);
 await writeFile(root+'/verified-calendar.json',JSON.stringify(verified,null,2)+'\n');
 console.log('Market schedule verified: '+verified.annualDays+' annual dates, '+verified.quarterDays+' quarter dates, '+verified.assignments.length+' mappings; contract and publisher independence not verified');
}else if(!usable)process.exitCode=1;
