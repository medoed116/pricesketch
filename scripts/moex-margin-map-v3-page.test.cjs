'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync('public/moex-margin-map-v3/index.html', 'utf8');
assert.match(html, /Liquidation Heatmap/);
assert.match(html, /FIFO/);
assert.match(html, /moex-positioning-v3-3-history/);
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
const ids=['status','price','margin','move','history','heading','heat','below','above','cohort','side','period','foot'];
const elements=Object.fromEntries(ids.map(id=>[id,new FakeElement(id)]));
const buttons=['IMOEXF','CNYRUBF','USDRUBF'].map(code=>new FakeElement('button',{code}));
elements.cohort.value='all';elements.side.value='all';elements.period.value='252';
const documentListeners={};
const document={
  visibilityState:'visible',
  getElementById:id=>elements[id]||(elements[id]=new FakeElement(id)),
  querySelectorAll:selector=>selector==='.instrument'?buttons:[],
  addEventListener:(type,callback)=>{documentListeners[type]=callback;},
};

const fetchMock=async(url)=>{
 if(url.includes('/candles.json')){
  const begin='2026-12-28';
  return {ok:true,json:async()=>({candles:{columns:['begin','open','high','low','close','volume'],data:[[begin+' 18:45:00',100,102,99,101,100]]}})};
 }
 const code=url.includes('/IMOEXF/')?'IMOEXF':url.includes('/CNYRUBF/')?'CNYRUBF':'USDRUBF';
 const margin=code==='IMOEXF'?2210:code==='CNYRUBF'?982:12300;
 const records=[
 {date:'2026-12-26',secId:code,longFiz:100,shortFiz:100,longJur:100,shortJur:100,longTotal:200,shortTotal:200,openInterest:200,cohortsComplete:true,oiChangeLongFiz:0,oiChangeShortFiz:0,oiChangeLongJur:0,oiChangeShortJur:0},
 {date:'2026-12-28',secId:code,longFiz:110,shortFiz:110,longJur:100,shortJur:100,longTotal:210,shortTotal:210,openInterest:210,cohortsComplete:true,oiChangeLongFiz:10,oiChangeShortFiz:10,oiChangeLongJur:0,oiChangeShortJur:0}
 ];
 return {ok:true,json:async()=>({records})};
};
const document={visibilityState:'visible',getElementById:id=>elements[id]||(elements[id]=new FakeElement(id)),
 querySelectorAll:selector=>selector==='.instrument'?buttons:[],addEventListener:()=>{}};
async function settle(){for(let i=0;i<20;i++)await new Promise(resolve=>setImmediate(resolve));}
async function main(){
 vm.runInNewContext(source,{document,fetch:fetchMock,Date,setInterval:()=>1});
 await settle();
 assert.match(elements.status.textContent,/MOEX/);
 assert.match(elements.price.textContent,/101/);
 assert.match(elements.heat.innerHTML,/ТЕКУЩАЯ/);
 assert.match(elements.below.innerHTML,/Физлица/);
 assert.match(elements.above.innerHTML,/Физлица/);
 assert.match(elements.heading.textContent,/IMOEXF/);
 await buttons[1].dispatch('click');await settle();
 assert.match(elements.heading.textContent,/CNYRUBF/);
 await buttons[2].dispatch('click');await settle();
 assert.match(elements.heading.textContent,/USDRUBF/);
 console.log('MOEX liquidation map runtime test passed');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
