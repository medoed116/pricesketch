import {mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {decodeFuturesCalendar,expectedMarketTradingDates} from '../src/data/moex-futures-calendar.ts';

const from='2026-12-19',till='2026-12-22';
const url=new URL('https://iss.moex.com/iss/calendars/futures.json');
for(const [k,v] of Object.entries({show_all_days:'1',from,till,'iss.only':'off_days','iss.meta':'off'})) url.searchParams.set(k,v);
const report={checkedAt:new Date().toISOString(),source:url.href,sourceStatus:'not-fetched',sha256:null,tableColumns:[],tableRows:0,rows:[],assignedTradingDates:[],errors:[]};
try {
 const response=await fetch(url,{headers:{'User-Agent':'PriceSketch-calendar-audit/1.0','Accept':'application/json'},signal:AbortSignal.timeout(25000)});
 report.httpStatus=response.status;
 if(!response.ok) throw Error('HTTP '+response.status);
 const body=await response.text();
 await mkdir('artifacts',{recursive:true});
 await writeFile('artifacts/moex-calendar-response.json',body);
 report.sourceStatus='fetched';
 report.sha256=createHash('sha256').update(body).digest('hex');
 const contentType=response.headers.get('content-type')??'';
 report.contentType=contentType;
 report.responseKind=body.trimStart().startsWith('<')?'html':(['{','['].includes(body.trimStart()[0])?'json-candidate':'unexpected');
 report.responseKind=body.trimStart().startsWith('<')?'html':(['{','['].includes(body.trimStart()[0])?'json-candidate':'unexpected');
  report.sourceStatus='subscription-or-html-response';
  throw Error('ISS calendar endpoint returned HTML instead of JSON; source unavailable for verification');
 }
 if(!(contentType.toLowerCase().includes('application/json') || contentType.toLowerCase().includes('+json'))) throw Error('unexpected calendar content type: '+contentType);
 const json=JSON.parse(body);
 report.tableColumns=json?.off_days?.columns??[];
 report.tableRows=json?.off_days?.data?.length??0;
 report.rawTable=json?.off_days??null;
 report.sourceStatus='fetched';
 const rows=decodeFuturesCalendar(json,from,till);
 report.rows=rows;
 report.assignedTradingDates=expectedMarketTradingDates(rows);
 report.sourceStatus='validated';
} catch(error) {
 report.errors.push(String(error));
 report.sourceStatus=report.sourceStatus==='subscription-or-html-response'?'subscription-or-html-response':report.sourceStatus==='fetched'?'schema-rejected':'fetch-failed';
 process.exitCode=1;
} finally {
 await mkdir('artifacts',{recursive:true});
 await writeFile('artifacts/moex-calendar-audit.json',JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify(report,null,2));
}
