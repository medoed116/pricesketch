'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const html=fs.readFileSync('public/moex-margin-map-v3/index.html','utf8');
assert.match(html,/Liquidation Heatmap/);
assert.ok(html.includes('margin.json'));
assert.match(html,/CANDLES_ROOT/);
assert.match(html,/data-code="IMOEXF"/);
assert.match(html,/data-code="CNYRUBF"/);
assert.match(html,/data-code="USDRUBF"/);
assert.match(html,/FIFO/);
assert.match(html,/Браузер не подключается к MOEX ISS напрямую/);
const scriptStart=html.indexOf('<script>')+'<script>'.length;
const scriptEnd=html.indexOf('</script>',scriptStart);
assert.ok(scriptStart>=8&&scriptEnd>scriptStart);
const scripts=[html.slice(scriptStart,scriptEnd)];
new vm.Script(scripts[0],{filename:'moex-liquidation-map-v3-3.js'});
assert.equal(scripts[0].includes('https://iss.moex.com'),false);
const ids=['status','price','margin','move','history','heading','heat','below','above','cohort','side','period','zoom','foot'];
class El{
 constructor(id='',dataset={}){this.id=id;this.dataset=dataset;this.textContent='';this.innerHTML='';this.value='';this.listeners={};this.classList={toggle:()=>{}}}
 addEventListener(k,fn){this.listeners[k]=fn}
 dispatch(k){assert.equal(typeof this.listeners[k],'function');return this.listeners[k]()}
}
const elements=Object.fromEntries(ids.map(id=>[id,new El(id)]));
elements.cohort.value='all';elements.side.value='all';elements.period.value='365';elements.zoom.value='20';
const buttons=['IMOEXF','CNYRUBF','USDRUBF'].map(code=>new El('button',{code}));
const document={getElementById:id=>elements[id]||(elements[id]=new El(id)),querySelectorAll:s=>s==='.instrument'?buttons:[]};
const margin={version:1,retrievedAt:new Date().toISOString(),instruments:{
 IMOEXF:{buy:2172.15,sell:2173.34,asOf:'2026-12-29',concentrationLevel:1},
 CNYRUBF:{buy:983.94,sell:984.47,asOf:'2026-12-29',concentrationLevel:1},
 USDRUBF:{buy:12307.35,sell:12311.39,asOf:'2026-12-29',concentrationLevel:1}
}};
const calls=[];
const fetchMock=async url=>{
 calls.push(url);
 if(url.includes('/margin.json'))return {ok:true,json:async()=>margin};
 if(url.includes('/candles/')){
  const code=['IMOEXF','CNYRUBF','USDRUBF'].find(x=>url.endsWith('/'+x+'.json'));
  const base=code==='IMOEXF'?2170:code==='CNYRUBF'?12.3:82;
  return {ok:true,json:async()=>({version:1,secId:code,fetchedAt:new Date().toISOString(),candles:[
   {date:'2026-12-28',open:base,high:base+1,low:base-1,close:base,volume:100},
   {date:'2026-12-29',open:base+1,high:base+2,low:base,close:base+1,volume:110}
  ]})};
 }
 const code=['IMOEXF','CNYRUBF','USDRUBF'].find(x=>url.includes('/'+x+'/'));
 if(!code)throw Error('Unexpected fetch '+url);
 if(url.endsWith('/2025.json'))return {ok:true,json:async()=>({version:2,records:[]})};
 const records=[
  {date:'2026-12-28',secId:code,longFiz:100,shortFiz:100,longJur:50,shortJur:50,longTotal:150,shortTotal:150,openInterest:150,cohortsComplete:true,oiChangeLongFiz:0,oiChangeShortFiz:0,oiChangeLongJur:0,oiChangeShortJur:0},
  {date:'2026-12-29',secId:code,longFiz:110,shortFiz:107,longJur:52,shortJur:55,longTotal:162,shortTotal:162,openInterest:162,cohortsComplete:true,oiChangeLongFiz:10,oiChangeShortFiz:5,oiChangeLongJur:2,oiChangeShortJur:3}
 ];
 return {ok:true,json:async()=>({version:2,records})};
};
async function settle(){for(let i=0;i<20;i++)await new Promise(resolve=>setImmediate(resolve))}
async function main(){
 vm.runInNewContext(scripts[0][1],{document,fetch:fetchMock,Date});
 await settle();
 assert.match(elements.status.textContent,/MOEX/);
 assert.match(elements.price.textContent,/2.?171/);
 assert.match(elements.heat.innerHTML,/ТЕКУЩАЯ/);
 assert.match(elements.below.innerHTML,/Физлица/);
 assert.match(elements.below.innerHTML,/базовый остаток/);
 assert.match(elements.above.innerHTML,/Физлица/);
 assert.match(elements.heading.textContent,/IMOEXF/);
 elements.zoom.value='5';elements.zoom.dispatch('change');
 assert.match(elements.heat.innerHTML,/Нет уровней в выбранном ценовом диапазоне/);
 elements.zoom.value='20';elements.zoom.dispatch('change');
 assert(calls.some(x=>x.includes('/margin.json')));
 assert(calls.some(x=>x.includes('/candles/IMOEXF.json')));
 await buttons[1].dispatch('click');await settle();
 assert.match(elements.heading.textContent,/CNYRUBF/);
 await buttons[2].dispatch('click');await settle();
 assert.match(elements.heading.textContent,/USDRUBF/);
 assert.match(elements.margin.textContent,/12.?307/);
 console.log('MOEX V3.3 page runtime tests passed');
}
main().catch(e=>{console.error(e);process.exitCode=1});
