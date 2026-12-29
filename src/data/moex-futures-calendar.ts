/** Strict, offline decoder of official MOEX ISS futures calendar. No live integration.
 * Source: https://www.moex.com/files/4rkd3yjkghfhqz4h7g8rewetx4
 */
export interface FuturesSessionDate {
  calendarDate: string;
  assignedTradeDate: string | null;
  isTraded: boolean | null;
  reason: 'H' | 'W' | 'N' | 'T' | null;
  updatedAt: string | null;
}
const validDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)
  && !Number.isNaN(Date.parse(s+'T00:00:00Z'))
  && new Date(s+'T00:00:00Z').toISOString().slice(0,10) === s;
const nextDate = (s: string) => new Date(Date.parse(s+'T00:00:00Z')+86400000).toISOString().slice(0,10);
export function decodeFuturesCalendar(payload: unknown, from: string, till: string): FuturesSessionDate[] {
  if (!validDate(from) || !validDate(till) || from > till) throw Error('invalid calendar range');
  const table = (payload as {off_days?:{columns?:unknown;data?:unknown}}|null)?.off_days;
  if (!Array.isArray(table?.columns) || !Array.isArray(table?.data)
    || table.columns.some(x=>typeof x!=='string') || new Set(table.columns).size!==table.columns.length)
    throw Error('invalid off_days table');
  const columns=table.columns as string[];
  const fields=['tradedate','is_traded','trade_session_date','reason','updatetime'];
  const indices=fields.map(f=>columns.indexOf(f));
  if(indices.some(i=>i<0)) throw Error('missing off_days fields');
  const map=new Map<string,FuturesSessionDate>();
  for(const row of table.data as unknown[]){
    if(!Array.isArray(row)||row.length!==columns.length) throw Error('invalid off_days row');
    const [date,traded,assigned,reason,updated]=indices.map(i=>row[i]);
    if(!validDate(date)||date<from||date>till||map.has(date)) throw Error('invalid or duplicate calendar date');
    if(traded!==0&&traded!==1&&traded!==null) throw Error('invalid trading flag');
    if(reason!==null&&!['H','W','N','T'].includes(reason as string)) throw Error('invalid reason');
    if(assigned!==null&&!validDate(assigned)) throw Error('invalid assigned date');
    if(updated!==null&&(typeof updated!=='string'||!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(updated))) throw Error('invalid update timestamp');
    if(traded===null || reason===null) {
      if(traded!==null || reason!==null || assigned!==null) throw Error('ambiguous calendar row');
    } else if ((traded===1 && reason==='H') || (traded===0 && reason==='W')) throw Error('inconsistent trading flag');
    if(reason==='W' && (!validDate(assigned)||assigned<=date)) throw Error('invalid weekend assignment');
    if(reason!=='W'&&assigned!==null) throw Error('unexpected session assignment');
    map.set(date,{calendarDate:date,assignedTradeDate:traded===1?(assigned??date):null,isTraded:traded===null?null:traded===1,reason:reason as FuturesSessionDate['reason'],updatedAt:updated as string|null});
  }
  const out:FuturesSessionDate[]=[];
  for(let day=from;day<=till;day=nextDate(day)){
    const entry=map.get(day);
    if(!entry) throw Error('incomplete calendar response');
    out.push(entry);
  }
  return out;
}
/** Calendar-level trading dates, not proof that an individual contract traded. */
export function expectedMarketTradingDates(rows: readonly FuturesSessionDate[]): string[] {
  if(!rows.length || rows.some(r=>r.isTraded===null)) throw Error('unknown trading calendar');
  return [...new Set(rows.filter(r=>r.isTraded).map(r=>{
    if(!r.assignedTradeDate) throw Error('missing assigned trade date');
    return r.assignedTradeDate;
  }))].sort();
}
