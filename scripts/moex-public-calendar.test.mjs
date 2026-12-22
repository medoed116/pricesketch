import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyPublicFuturesCalendar as verify } from './moex-public-calendar.mjs';
const html = x => '<script id="__NEXT_DATA__" type="application/json">' +
  JSON.stringify({props:{pageProps:{recursiveComponentContentProps:{dynamic:{initData:x}}}}}) + '</script>';
function fixture() {
  const a = {}, q = {'10':{},'11':{},'12':{}};
  for (let t=Date.UTC(2026,0,1);t<Date.UTC(2027,0,1);t+=86400000) {
    const d = new Date(t).toISOString().slice(0,10);
    a[d] = {tradedate:d,is_traded:1,reason:'N'};
    const m = String(new Date(t).getUTCMonth()+1);
    if(q[m]) q[m][d] = {futuresMarketInfo:{additionalWeekendDates:[]}};
  }
  a['2026-11-28'] = {tradedate:'2026-11-28',is_traded:0,reason:'N'};
  a['2026-12-31'] = {tradedate:'2026-12-31',is_traded:0,reason:'H'};
  a['2026-11-04'].reason = 'W';
  q['11']['2026-11-04'].futuresMarketInfo.offDayTradeSession = '2026-11-05';
  q['11']['2026-11-05'].futuresMarketInfo.additionalWeekendDates = ['2026-11-04'];
  return {a,q,other:structuredClone(q)};
}
const run = ({a,q,other}) => verify(html({offDays:{futures:{2026:a}}}),html({quarterlyData:q}),
  html({quarterlyData:other}),2026,4);
test('complete schedule, closed N and H, weekday W and trade-date mapping',()=>{
  const x=run(fixture());
  assert.equal(x.annualDays,365); assert.equal(x.quarterDays,92);
  assert.deepEqual(x.assignments,[{sessionDate:'2026-11-04',tradeDate:'2026-11-05'}]);
  assert.equal(x.days.find(d=>d.date==='2026-11-28').tradeDate,null);
  assert.equal(x.contractArchiveVerified,false);
  assert.equal(x.independentPublisherVerified,false);
});
for (const [name,mutate] of [
  ['missing annual date',f=>delete f.a['2026-01-01']],
  ['unknown status',f=>f.a['2026-01-01'].reason='X'],
  ['unknown holiday status',f=>f.a['2026-12-31'].is_traded=1],
  ['missing quarter day',f=>delete f.q['11']['2026-11-04']],
  ['incorrect market',f=>delete f.q['11']['2026-11-04'].futuresMarketInfo],
  ['missing forward',f=>delete f.q['11']['2026-11-04'].futuresMarketInfo.offDayTradeSession],
  ['missing reverse',f=>f.q['11']['2026-11-05'].futuresMarketInfo.additionalWeekendDates=[]],
  ['duplicate reverse',f=>f.q['11']['2026-11-05'].futuresMarketInfo.additionalWeekendDates.push('2026-11-04')],
  ['closed destination',f=>f.a['2026-11-05'].is_traded=0],
  ['out-of-quarter destination',f=>f.q['11']['2026-11-04'].futuresMarketInfo.offDayTradeSession='2027-01-04'],
  ['two pages disagree',f=>{
    f.other['11']['2026-11-04'].futuresMarketInfo.offDayTradeSession='2026-11-06';
    f.other['11']['2026-11-05'].futuresMarketInfo.additionalWeekendDates=[];
    f.other['11']['2026-11-06'].futuresMarketInfo.additionalWeekendDates=['2026-11-04'];
  } ],
]) test('rejects '+name,()=>{const f=fixture();mutate(f);assert.throws(()=>run(f));});
test('rejects HTML without embedded calendar',()=>assert.throws(()=>verify('<html>Subscription</html>','','',2026,4)));

test('2027 New Year schedule maps extra sessions without duplicate daily trade dates',()=>{
 const annual={},quarter={'1':{},'2':{},'3':{}};
 for(let t=Date.UTC(2027,0,1);t<Date.UTC(2028,0,1);t+=86400000){
  const date=new Date(t).toISOString().slice(0,10);
  annual[date]={tradedate:date,is_traded:1,reason:'N'};
  const month=String(new Date(t).getUTCMonth()+1);
  if(quarter[month])quarter[month][date]={futuresMarketInfo:{additionalWeekendDates:[]}};
 }
 for(const date of ['2027-01-01','2027-01-02','2027-01-03'])annual[date]={tradedate:date,is_traded:0,reason:'N'};
 for(const [date,target] of [['2027-01-07','2027-01-08'],['2027-01-09','2027-01-11'],['2027-01-10','2027-01-11']]){
  annual[date].reason='W';
  quarter['1'][date].futuresMarketInfo.offDayTradeSession=target;
  quarter['1'][target].futuresMarketInfo.additionalWeekendDates.push(date);
 }
 const result=verify(html({offDays:{futures:{2027:annual}}}),html({quarterlyData:quarter}),
  html({quarterlyData:structuredClone(quarter)}),2027,1);
 assert.deepEqual(result.assignments,[
  {sessionDate:'2027-01-07',tradeDate:'2027-01-08'},
  {sessionDate:'2027-01-09',tradeDate:'2027-01-11'},
  {sessionDate:'2027-01-10',tradeDate:'2027-01-11'}
 ]);
 assert.equal(result.days.filter(x=>x.tradeDate==='2027-01-11').length,3);
 assert.equal(new Set(result.days.filter(x=>x.tradeDate).map(x=>x.tradeDate)).size,
  result.days.filter(x=>x.tradeDate).length-3);
});
