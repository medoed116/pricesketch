// MOEX derivatives session gate. Moscow is UTC+3 year-round.
// Source: MOEX 2026/2027 trading calendar; keep dates explicit, fail open for unknown years.
const closedWeekends2027 = new Set('01-02 01-03 02-06 03-20 03-21 04-17 04-18 05-01 05-02 05-08 05-09 06-19 06-20 07-17 07-18 08-07 08-08 09-11 09-12 10-09 10-10 12-04 12-05'.split(' '));
const closedWeekends2026 = new Set('01-03 01-04 01-10 01-11 02-14 02-15 03-07 03-08 03-21 03-22 05-09 05-10 06-20 06-21 08-01 08-02 08-15 08-16 09-12 09-13 10-24 10-25 12-05 12-06'.split(' '));
const specialFull2027 = new Set('01-04 01-05 01-06 01-08 02-20 02-22 05-03 05-10 06-14 11-05'.split(' '));
const specialLong2027 = new Set('01-07 02-23 03-08 11-04'.split(' '));
export function sessionType(date) {
  const year=date.slice(0,4), md=date.slice(5);
  if(year==='2027') {
    if(md==='01-01'||md==='12-31')return 'closed';
    if(specialFull2027.has(md))return 'full';
    if(specialLong2027.has(md))return 'long';
    const day=new Date(date+'T12:00:00Z').getUTCDay();
    if(day===0||day===6)return closedWeekends2027.has(md)?'closed':'weekend';
    return 'full';
  }
  if(year==='2026') {
    if(md==='12-31')return 'closed';
    const day=new Date(date+'T12:00:00Z').getUTCDay();
    if(day===0||day===6)return closedWeekends2026.has(md)?'closed':'weekend';
    return 'full';
  }
  return 'unknown'; // never silently discard data for a future unverified calendar
}
export function shouldCollectAt(instant) {
  const msk=new Date(instant.getTime()+3*3600000);
  const date=msk.toISOString().slice(0,10);
  const minutes=msk.getUTCHours()*60+msk.getUTCMinutes();
  // One final collection after midnight for previous day's final candles.
  if(minutes>=1&&minutes<=14) {
    const previous=new Date(msk.getTime()-86400000).toISOString().slice(0,10);
    return sessionType(previous)!=='closed';
  }
  const type=sessionType(date);
  if(type==='closed')return false;
  if(type==='unknown')return true;
  if(type==='weekend')return minutes>=10*60+1&&minutes<=19*60+14;
  if(type==='long')return minutes>=10*60+1&&minutes<=23*60+59;
  return minutes>=7*60+1&&minutes<=23*60+59;
}
if(process.argv[1]&&import.meta.url===new URL('file://'+process.argv[1]).href) {
  const {appendFile}=await import('node:fs/promises');
  const allowed=shouldCollectAt(new Date());
  await appendFile(process.env.GITHUB_OUTPUT,'should_collect='+(allowed?'true':'false')+'\n');
  console.log('MOEX trading calendar:',allowed?'collection allowed':'night/closed session, collection skipped');
}
