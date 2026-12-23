import {afterEach,describe,expect,test} from 'bun:test';
import {loadGorynychPublishedPages} from '../src/gorynych/market-history-loader';
import {instruments} from '../src/data/instruments';
const originalFetch=globalThis.fetch;
afterEach(()=>{globalThis.fetch=originalFetch;});
const candle=(time:number)=>({time,open:10,high:12,low:9,close:11,volume:1});
function install(pages:number,versionAfter=7,changedDate=false){
 let manifestReads=0;
 globalThis.fetch=(async (input:RequestInfo|URL)=>{
  const url=String(input);
  if(url.includes('manifest.json')){
   manifestReads++;
   return new Response(JSON.stringify({dataVersion:manifestReads===1?7:versionAfter}),{status:200});
  }
  const match=url.match(/\/(\d+)\.json$/);
  const i=match?Number(match[1]):-1;
  if(i<0||i>=pages)return new Response('',{status:404});
  return new Response(JSON.stringify({dataVersion:7,updatedAt:changedDate&&i===1?'2026-12-22T00:00:00Z':'2026-12-23T00:00:00Z',
   pages,candles:[candle(100+(pages-1-i)*60)]}),{status:200});
 }) as typeof fetch;
}
describe('Горыныч: чтение опубликованной истории',()=>{
 test('Загружает все страницы одной версии',async()=>{
  install(3);
  const x=await loadGorynychPublishedPages(instruments[0],'1m');
  expect(x).toHaveLength(3);
  expect(x.map(p=>p.candles[0].time)).toEqual([100,160,220]);
 });
 test('Отвергает смену версии посреди загрузки',async()=>{
  install(2,8);
  await expect(loadGorynychPublishedPages(instruments[0],'1m')).rejects.toThrow();
 });
 test('Отвергает несогласованную дату снимка',async()=>{
  install(2,7,true);
  await expect(loadGorynychPublishedPages(instruments[0],'1m')).rejects.toThrow();
 });
});
