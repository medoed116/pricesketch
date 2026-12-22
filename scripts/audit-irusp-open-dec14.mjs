// Read-only diagnostic; no production integration.
import {mkdir,writeFile} from 'node:fs/promises';
const root='artifacts/irusp-dec14';await mkdir(root,{recursive:true});
const report={period:'2026-12-12..2026-12-14',reference:{priceSketchOpen:2222,tradingViewOpen:2219},instruments:[]};
for(const symbol of ['MMZ6','MMH7','MMM7','IMOEXF']){
 const url=new URL('https://iss.moex.com/iss/engines/futures/markets/forts/boards/RFUD/securities/'+symbol+'/candles.json');
 for(const [k,v] of Object.entries({from:'2026-12-12',till:'2026-12-16',interval:'1','iss.meta':'off'}))url.searchParams.set(k,v);
 const item={symbol,count:0,first:[],matches2219:[],matches2222:[],error:null};
 try{
  const all=[],seen=new Set();
  for(let start=0;start<10000;){
   url.searchParams.set('start',String(start));
   const response=await fetch(url,{signal:AbortSignal.timeout(20000)});
   if(!response.ok)throw Error('HTTP '+response.status);
   const raw=await response.text();
   if(raw.trimStart().startsWith('<'))throw Error('HTML instead of JSON');
   const table=JSON.parse(raw)?.candles;
   if(!Array.isArray(table?.columns)||!Array.isArray(table?.data))throw Error('Invalid candle table');
   const ix=Object.fromEntries(table.columns.map((k,i)=>[k,i]));
   if(['begin','open','high','low','close','volume'].some(k=>ix[k]===undefined))throw Error('Missing OHLCV');
   if(!table.data.length)break;
   const signature=JSON.stringify(table.data);
   if(seen.has(signature))throw Error('Repeated page');
   seen.add(signature);
   all.push(...table.data.map(row=>Object.fromEntries(['begin','open','high','low','close','volume'].map(k=>[k,row[ix[k]]]))));
   start+=table.data.length;
  }
  all.sort((a,b)=>a.begin.localeCompare(b.begin));
  item.count=all.length;item.first=all.slice(0,15);
  // Candidate openings are evidence, not a TradingView session rule.
  const day14=all.filter(x=>x.begin.startsWith('2026-12-14 '));
  const openAt=minute=>day14.find(x=>x.begin==='2026-12-14 '+minute+':00')?.open??null;
  item.openCandidates={
   firstObserved:day14[0]?{minute:day14[0].begin,open:day14[0].open}:null,
   at0659:openAt('06:59'),at0700:openAt('07:00'),
   at0959:openAt('09:59'),at1000:openAt('10:00'),
   targetTradingView:2219,
   exactMatch:Object.entries({at0659:openAt('06:59'),at0700:openAt('07:00'),at0959:openAt('09:59'),at1000:openAt('10:00')})
    .filter(([,value])=>value===2219).map(([name])=>name)
  };
  item.sessionBoundaries=Object.fromEntries(['2026-12-12','2026-12-13','2026-12-14'].map(date=>{
   const day=all.filter(x=>x.begin.startsWith(date));
   return [date,{count:day.length,first:day.slice(0,5),last:day.slice(-3),
    selected:day.filter(x=>/ (06:59|07:00|09:59|10:00|10:01|10:02):00$/.test(x.begin))}];
  }));
  item.matches2219=all.filter(x=>['open','high','low','close'].some(k=>x[k]===2219)).slice(0,30);
  item.matches2222=all.filter(x=>['open','high','low','close'].some(k=>x[k]===2222)).slice(0,30);
  await writeFile(root+'/'+symbol+'.json',JSON.stringify(all));
 }catch(e){item.error=String(e);}
 report.instruments.push(item);
}
// Independently request native ISS daily candles for the same continuous security.
// These are source observations, not a claim about TradingView's daily bar rules.
report.nativeDaily={symbol:'IMOEXF',url:null,rows:[],error:null};
try{
 const url=new URL('https://iss.moex.com/iss/engines/futures/markets/forts/boards/RFUD/securities/IMOEXF/candles.json');
 for(const [k,v] of Object.entries({from:'2026-12-09',till:'2026-12-16',interval:'24','iss.meta':'off'}))url.searchParams.set(k,v);
 report.nativeDaily.url=url.href;
 const response=await fetch(url,{signal:AbortSignal.timeout(20000)});
 if(!response.ok)throw Error('HTTP '+response.status);
 const raw=await response.text();
 if(raw.trimStart().startsWith('<'))throw Error('HTML instead of JSON');
 const table=JSON.parse(raw)?.candles;
 if(!Array.isArray(table?.columns)||!Array.isArray(table?.data))throw Error('Invalid daily table');
 const ix=Object.fromEntries(table.columns.map((k,i)=>[k,i]));
 if(['begin','open','high','low','close','volume'].some(k=>ix[k]===undefined))throw Error('Missing daily OHLCV');
 report.nativeDaily.rows=table.data.map(row=>Object.fromEntries(['begin','open','high','low','close','volume'].map(k=>[k,row[ix[k]]])));
}catch(e){report.nativeDaily.error=String(e);}
// Fail closed if official daily Open and first source minute disagree.
// A TradingView difference is informational, not a reason to rewrite MOEX OHLC.
report.officialDailyOpenCheck={status:'unverified',date:'2026-12-14',officialOpen:null,firstMinuteOpen:null};
const official=report.nativeDaily.rows.find(x=>x.begin==='2026-12-14 00:00:00');
const minute=report.instruments.find(x=>x.symbol==='IMOEXF')?.sessionBoundaries?.['2026-12-14']?.first?.[0];
if(official && minute && Number.isFinite(official.open) && Number.isFinite(minute.open)){
 report.officialDailyOpenCheck={status:official.open===minute.open?'confirmed':'mismatch',date:'2026-12-14',
  officialOpen:official.open,firstMinuteOpen:minute.open,firstMinuteAt:minute.begin,
  tradingViewReference:2219,source:'MOEX ISS RFUD native daily and native minute'};
}
// Cross-check OHLCV across multiple dates. Minute calendar-day grouping is a
// diagnostic candidate, not an assertion of MOEX's trading-date assignment.
report.dailyOhlcvComparison=[];
const minuteRows=report.instruments.find(x=>x.symbol==='IMOEXF');
if(minuteRows?.count && !minuteRows.error){
 const raw=JSON.parse(await (await import('node:fs/promises')).readFile(root+'/IMOEXF.json','utf8'));
 for(const daily of report.nativeDaily.rows){
  const date=daily.begin.slice(0,10);
  const rows=raw.filter(x=>x.begin.startsWith(date+' '));
  if(!rows.length)continue;
  const derived={open:rows[0].open,high:Math.max(...rows.map(x=>x.high)),
   low:Math.min(...rows.map(x=>x.low)),close:rows.at(-1).close,
   volume:rows.reduce((sum,x)=>sum+x.volume,0)};
  const fields=Object.fromEntries(['open','high','low','close','volume'].map(k=>[k,{
   official:daily[k],calendarMinute:derived[k],match:daily[k]===derived[k]}]));
  report.dailyOhlcvComparison.push({date,observations:rows.length,
   firstMinute:rows[0].begin,lastMinute:rows.at(-1).begin,
   fields,allMatch:Object.values(fields).every(x=>x.match),
   interpretation:'Calendar-date minute aggregation only; gaps and assigned trading dates not verified'});
 }
}
// Test whether weekend sessions account for the daily volume and low.
// This is a hypothesis check, not a hardcoded trading-calendar assignment.
report.weekendAssignmentHypothesis=null;
if(report.nativeDaily.rows.length && minuteRows?.count && !minuteRows.error){
 const raw=JSON.parse(await (await import('node:fs/promises')).readFile(root+'/IMOEXF.json','utf8'));
 const weekend=raw.filter(x=>x.begin.startsWith('2026-12-12 ')||x.begin.startsWith('2026-12-13 '));
 const monday=raw.filter(x=>x.begin.startsWith('2026-12-14 '));
 const official=report.nativeDaily.rows.find(x=>x.begin==='2026-12-14 00:00:00');
 if(official && weekend.length && monday.length){
  const weekendVolume=weekend.reduce((sum,x)=>sum+x.volume,0);
  const mondayVolume=monday.reduce((sum,x)=>sum+x.volume,0);
  const weekendLow=Math.min(...weekend.map(x=>x.low));
  const mondayLow=Math.min(...monday.map(x=>x.low));
  report.weekendAssignmentHypothesis={
   weekendMinutes:weekend.length,weekendVolume,weekendLow,
   mondayMinutes:monday.length,mondayVolume,mondayLow,
   combinedVolume:weekendVolume+mondayVolume,
   combinedLow:Math.min(weekendLow,mondayLow),
   officialVolume:official.volume,officialLow:official.low,
   volumeMatches:weekendVolume+mondayVolume===official.volume,
   lowMatches:Math.min(weekendLow,mondayLow)===official.low,
   caution:'Candidate weekend-to-Monday assignment; MOEX trading-date calendar must confirm'
  };
 }
}
// Historical-only regression: test all five fields over the observed weekend and Monday.
report.historicalReconciliation={status:'unverified',reason:'Missing minute or daily source data'};
const officialDec14=report.nativeDaily.rows.find(x=>x.begin==='2026-12-14 00:00:00');
if(officialDec14 && report.weekendAssignmentHypothesis && minuteRows?.count && !minuteRows.error){
 const raw=JSON.parse(await (await import('node:fs/promises')).readFile(root+'/IMOEXF.json','utf8'));
 const combined=raw.filter(x=>x.begin>='2026-12-12 '&&x.begin<'2026-12-15 ');
 if(combined.length){
  const derived={open:combined[0].open,high:Math.max(...combined.map(x=>x.high)),
   low:Math.min(...combined.map(x=>x.low)),close:combined.at(-1).close,
   volume:combined.reduce((sum,x)=>sum+x.volume,0)};
  const mismatches=['open','high','low','close','volume'].filter(k=>derived[k]!==officialDec14[k]);
  report.historicalReconciliation={status:mismatches.length?'mismatch':'confirmed',
   date:'2026-12-14',observations:combined.length,official:officialDec14,derived,mismatches,
   caution:'Historical evidence only; not a general trading-date rule'};
 }
}
// Extend the evidence window independently of the December 14 regression gate.
// No assumption is made about whether a weekend is assigned to Monday.
report.additionalSessions={from:'2026-12-01',till:'2026-12-22',daily:[],weekends:[],error:null};
try{
 const request=async(interval)=>{
  const all=[],seen=new Set();
  const url=new URL('https://iss.moex.com/iss/engines/futures/markets/forts/boards/RFUD/securities/IMOEXF/candles.json');
  for(const [k,v] of Object.entries({from:'2026-12-01',till:'2026-12-22',interval:String(interval),'iss.meta':'off'}))url.searchParams.set(k,v);
  for(let start=0;start<20000;){
   url.searchParams.set('start',String(start));
   let response;
   for(let attempt=0;attempt<3;attempt++){
    try{
     response=await fetch(url,{signal:AbortSignal.timeout(30000)});
     if(response.ok||response.status<500)break;
    }catch(error){
     if(attempt===2)throw error;
    }
    await new Promise(resolve=>setTimeout(resolve,500*(attempt+1)));
   }
   if(!response)throw Error('No response for interval '+interval);
   if(!response.ok)throw Error('HTTP '+response.status+' for interval '+interval);
   const raw=await response.text();
   if(raw.trimStart().startsWith('<'))throw Error('HTML for interval '+interval);
   const table=JSON.parse(raw)?.candles;
   if(!Array.isArray(table?.columns)||!Array.isArray(table?.data))throw Error('Invalid table for interval '+interval);
   if(!table.data.length)break;
   const signature=JSON.stringify(table.data);
   if(seen.has(signature))throw Error('Repeated page for interval '+interval);
   seen.add(signature);
   const ix=Object.fromEntries(table.columns.map((k,i)=>[k,i]));
   if(['begin','open','high','low','close','volume'].some(k=>ix[k]===undefined))throw Error('Missing OHLCV for interval '+interval);
   all.push(...table.data.map(row=>Object.fromEntries(['begin','open','high','low','close','volume'].map(k=>[k,row[ix[k]]]))));
   start+=table.data.length;
  }
  return all.sort((a,b)=>a.begin.localeCompare(b.begin));
 };
 const daily=await request(24);
 const minutes=await request(1);
 report.additionalSessions.daily=daily;
 const byDate=Object.groupBy(minutes,x=>x.begin.slice(0,10));
 report.additionalSessions.weekends=Object.entries(byDate).filter(([date])=>{
  const weekday=new Date(date+'T12:00:00Z').getUTCDay();
  return weekday===0||weekday===6;
 }).map(([date,rows])=>({
  date,count:rows.length,first:rows[0].begin,last:rows.at(-1).begin,
  open:rows[0].open,high:Math.max(...rows.map(x=>x.high)),
  low:Math.min(...rows.map(x=>x.low)),close:rows.at(-1).close,
  volume:rows.reduce((sum,x)=>sum+x.volume,0),
  nextMonday:new Date(Date.parse(date+'T12:00:00Z')+((8-new Date(date+'T12:00:00Z').getUTCDay())%7)*86400000).toISOString().slice(0,10)
 }));
 const mondays=['2026-12-07','2026-12-14','2026-12-21'];
 report.additionalSessions.mondayReconciliation=mondays.map(date=>{
  const day=new Date(date+'T12:00:00Z');
  const saturday=new Date(day.getTime()-2*86400000).toISOString().slice(0,10);
  const rows=minutes.filter(x=>x.begin.slice(0,10)>=saturday&&x.begin.slice(0,10)<=date);
  const official=daily.find(x=>x.begin.slice(0,10)===date);
  if(!official||!rows.length)return {date,status:'unverified',observations:rows.length};
  const derived={open:rows[0].open,high:Math.max(...rows.map(x=>x.high)),low:Math.min(...rows.map(x=>x.low)),close:rows.at(-1).close,volume:rows.reduce((sum,x)=>sum+x.volume,0)};
  const mismatches=['open','high','low','close','volume'].filter(k=>official[k]!==derived[k]);
  return {date,status:mismatches.length?'mismatch':'confirmed',observations:rows.length,official,derived,mismatches};
 });
 await writeFile(root+'/additional-sessions.json',JSON.stringify(report.additionalSessions,null,2));
}catch(e){report.additionalSessions.error=String(e);}
if(report.additionalSessions.error || report.additionalSessions.mondayReconciliation?.some(x=>x.status!=='confirmed'))process.exitCode=1;
await writeFile(root+'/report.json',JSON.stringify(report,null,2));
console.log(JSON.stringify(report,null,2));
if(report.instruments.every(x=>!x.count)||report.officialDailyOpenCheck.status!=='confirmed'||report.historicalReconciliation.status!=='confirmed')process.exitCode=1;
