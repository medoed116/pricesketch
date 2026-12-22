// Diagnostic only: public MOEX market schedule, not evidence of contract trades.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';

function requireThat(ok, message) {
  if (!ok) throw new Error(message);
}
const record = x => x !== null && typeof x === 'object' && !Array.isArray(x);
function dates(year, month) {
  const start = Date.UTC(year, month - 1, 1);
  const end = Date.UTC(year, month, 1);
  const result = [];
  for (let t = start; t < end; t += 86400000) result.push(new Date(t).toISOString().slice(0, 10));
  return result;
}
function exactKeys(obj, expected, label) {
  requireThat(record(obj) && Object.keys(obj).length === expected.length &&
    expected.every(k => Object.hasOwn(obj, k)), 'Incomplete or unexpected ' + label);
}
function findData(html, pick, label) {
  const scripts = [...html.matchAll(/<script\b[^>]*\bid=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script\s*>/gi)];
  requireThat(scripts.length === 1, 'Missing or ambiguous NEXT_DATA: ' + label);
  const props = JSON.parse(scripts[0][1])?.props?.pageProps?.recursiveComponentContentProps;
  requireThat(record(props), 'Missing component props: ' + label);
  const hits = Object.values(props).map(x => pick(x?.initData)).filter(record);
  requireThat(hits.length === 1, 'Missing or ambiguous calendar: ' + label);
  return hits[0];
}
export function verifyPublicFuturesCalendar(annualHtml, sessionsHtml, derivativesHtml, year, quarter) {
  requireThat(Number.isInteger(year) && year >= 2000 && year <= 2099 &&
    Number.isInteger(quarter) && quarter >= 1 && quarter <= 4, 'Explicit year and quarter required');
  const all = Array.from({length:12}, (_, i) => dates(year, i + 1)).flat();
  const annual = findData(annualHtml, x => x?.offDays?.futures?.[year], 'annual futures');
  exactKeys(annual, all, 'annual futures days');
  const counts = {};
  for (const d of all) {
    const r = annual[d];
    requireThat(record(r) && r.tradedate === d &&
      [0,1].includes(r.is_traded) &&
      ['0:N','0:H','1:N','1:W'].includes(r.is_traded + ':' + r.reason), 'Unknown annual date/type: ' + d);
    const key = r.is_traded + ':' + r.reason;
    counts[key] = (counts[key] || 0) + 1;
  }
  const months = [quarter*3-2, quarter*3-1, quarter*3];
  const covered = months.flatMap(m => dates(year,m));
  function quarterly(html, label) {
    const q = findData(html, x => x?.quarterlyData, label);
    exactKeys(q, months.map(String), label + ' months');
    const result = {};
    for (const m of months) {
      exactKeys(q[m], dates(year,m), label + ' dates');
      for (const d of dates(year,m)) {
        const info = q[m][d]?.futuresMarketInfo;
        requireThat(record(info) && Array.isArray(info.additionalWeekendDates),
          'Missing futures session info: ' + d);
        const rev = info.additionalWeekendDates;
        requireThat(rev.every(v => typeof v === 'string' && covered.includes(v)) &&
          new Set(rev).size === rev.length, 'Invalid reverse dates: ' + d);
        const target = Object.hasOwn(info,'offDayTradeSession') ? info.offDayTradeSession : null;
        requireThat((annual[d].reason === 'W' && typeof target === 'string' &&
          covered.includes(target) && target > d &&
          annual[target].is_traded === 1 && annual[target].reason === 'N') ||
          (annual[d].reason !== 'W' && target === null), 'Invalid forward session: ' + d);
        requireThat(!rev.length || (annual[d].is_traded === 1 && annual[d].reason === 'N'),
          'Invalid reverse session owner: ' + d);
        result[d] = {target, reverse:[...rev].sort()};
      }
    }
    for (const d of covered) {
      const {target,reverse} = result[d];
      requireThat(!target || result[target].reverse.includes(d), 'Missing reciprocal assignment: ' + d);
      requireThat(reverse.every(v => result[v].target === d), 'Conflicting reciprocal assignment: ' + d);
    }
    return result;
  }
  const first = quarterly(sessionsHtml,'sessions');
  const second = quarterly(derivativesHtml,'derivatives');
  requireThat(JSON.stringify(first) === JSON.stringify(second), 'Public pages disagree');
  const assignments = covered.filter(d => first[d].target).map(d => ({sessionDate:d, tradeDate:first[d].target}));
  return {kind:'public-market-schedule-only', year, quarter, annualDays:all.length, annualCounts:counts,
    quarterDays:covered.length, assignments, days:covered.map(d => ({date:d, isTraded:annual[d].is_traded===1,
      reason:annual[d].reason, tradeDate:first[d].target ?? (annual[d].is_traded===1 ? d : null)})),
    contractArchiveVerified:false, independentPublisherVerified:false};
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [dir, year, quarter] = process.argv.slice(2);
  if (!dir) throw new Error('Usage: node script.mjs evidence-directory year quarter');
  const result = verifyPublicFuturesCalendar(...['annual-calendar','sessions','derivatives'].map(
    n => readFileSync(join(dir,n+'.html'),'utf8')), Number(year), Number(quarter));
  console.log(JSON.stringify(result,null,2));
}
