'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync('public/moex-margin-map-v3/index.html', 'utf8');
assert.match(html, /MOEX Liquidation Heatmap/);
assert.match(html, /не являются реальные цены|не реальные цены|не являются фактическими ценами/);
assert.match(html, /data\/oi-m5-v3-live\/oi-v3-live\.json/);
assert.match(html, /id="heat"/);
assert.match(html, /data-code="IMOEXF"/);
assert.match(html, /data-code="CNYRUBF"/);
assert.match(html, /data-code="USDRUBF"/);
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
assert.equal(scripts.length, 1, 'expected one inline script');
const source = scripts[0][1];
new vm.Script(source, { filename: 'moex-margin-map-v3-page.js' });

const NOW = 1_798_543_200_000;
class FixedDate extends Date { static now() { return NOW; } }
class FakeElement {
  constructor(id = '', dataset = {}) {
    this.id=id; this.dataset=dataset; this.textContent=''; this.innerHTML='';
    this.value=''; this.style={}; this.children=[]; this.listeners={};
    this.classList={add:()=>{},remove:()=>{},toggle:()=>{}};
  }
  addEventListener(type, callback) { this.listeners[type]=callback; }
  append(...items) { this.children.push(...items); }
  replaceChildren(...items) { this.children=items; }
  dispatch(type,event={}) {
    assert.equal(typeof this.listeners[type],'function','expected event handler');
    return this.listeners[type](event);
  }
}
const ids=['status','reference','buffer','lastbar','session','chartTitle','heat','below','above',
  'q-IMOEXF','q-CNYRUBF','q-USDRUBF'];
const elements=Object.fromEntries(ids.map(id=>[id,new FakeElement(id)]));
const buttons=['IMOEXF','CNYRUBF','USDRUBF'].map(code=>new FakeElement('button',{code}));
const documentListeners={};
const document={
  visibilityState:'visible',
  getElementById:id=>elements[id]||(elements[id]=new FakeElement(id)),
  querySelectorAll:selector=>selector==='.instrument'?buttons:[],
  addEventListener:(type,callback)=>{documentListeners[type]=callback;},
};
function instrument(price,session='2026-12-29') {
  return {session,referencePrice:price,lastClosedBar:'2026-12-29 12:20',
    lastTrade:'2026-12-29 12:23:56',bars:12,scenarioOffsetPct:.2,
    zones:{below:[{price:price*.998,distancePct:.2,relativeWeight:100}],
      above:[{price:price*1.003,distancePct:.3,relativeWeight:65}]}};
}
function snapshot({checkedAt=new Date(NOW-5000).toISOString(),omit=null}={}) {
  const instruments={IMOEXF:instrument(2170),CNYRUBF:instrument(12.306),USDRUBF:instrument(82.38)};
  if(omit) delete instruments[omit];
  return {version:1,method:'oi-m5-v3.1-live-scenario',status:'provisional',checkedAt,instruments};
}
const requests=[];
let currentPayload=snapshot();
const fetchMock=async(url,options)=>{
  requests.push({url,options});
  if(currentPayload instanceof Error) throw currentPayload;
  return {ok:true,status:200,json:async()=>currentPayload};
};
let intervalCallback,intervalMs;
const setIntervalMock=(callback,ms)=>{intervalCallback=callback;intervalMs=ms;return 1;};
async function settle(){await new Promise(resolve=>setImmediate(resolve));}
async function main(){
  vm.runInNewContext(source,{document,fetch:fetchMock,Date:FixedDate,setInterval:setIntervalMock});
  await settle();
  assert.equal(requests.length,1,'page fetches live snapshot on startup');
  assert.match(requests[0].url,/oi-v3-live\.json\?t=1798543200000$/);
  assert.equal(requests[0].options.cache,'no-store');
  assert.match(elements.status.textContent,/Предварительные данные/);
  assert.match(elements.reference.textContent,/2.?170/);
  assert.match(elements.heat.innerHTML,/ОПОРНАЯ/);
  assert.match(elements.heat.innerHTML,/2170/);
  assert.match(elements.below.innerHTML,/2165/);
  assert.match(elements.above.innerHTML,/2176/);
  assert.match(elements.chartTitle.textContent,/IMOEXF/);

  currentPayload=snapshot(); currentPayload.instruments.IMOEXF=instrument(2171);
  await buttons[0].dispatch('click'); await settle();
  assert.equal(requests.length,1,'instrument selection does not refetch');
  assert.match(elements.reference.textContent,/2.?171/);

  await buttons[2].dispatch('click');
  assert.match(elements.chartTitle.textContent,/USDRUBF/);
  assert.match(elements.reference.textContent,/82,38/);

  currentPayload=snapshot({checkedAt:new Date(NOW-26*60*1000).toISOString()});
  await intervalCallback(); await settle();
  assert.match(elements.status.textContent,/Снимок устарел/);

  currentPayload=snapshot({omit:'USDRUBF'});
  await intervalCallback(); await settle();
  assert.match(elements.status.textContent,/Неполные данные USDRUBF/);

  currentPayload=new Error('network unavailable');
  await intervalCallback(); await settle();
  assert.match(elements.status.innerHTML,/network unavailable/);

  assert.equal(intervalMs,60000,'automatic refresh interval is 60 seconds');
  const beforeHiddenTick=requests.length;
  document.visibilityState='hidden'; intervalCallback(); await settle();
  assert.equal(requests.length,beforeHiddenTick,'hidden page does not poll');
  document.visibilityState='visible'; documentListeners.visibilitychange(); await settle();
  assert.equal(requests.length,beforeHiddenTick+1,'returning to visible page refreshes');
  assert.match(elements.status.innerHTML,/network unavailable/);
  console.log('MOEX V3.1 heatmap runtime test passed: live fetch, cache bypass, render, instrument selection, periodic/visibility refresh, stale/incomplete rejection and network errors');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
