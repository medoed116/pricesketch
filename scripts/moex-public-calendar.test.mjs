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
