'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const html=fs.readFileSync('public/moex-margin-map-v3/index.html','utf8');
assert.match(html,/Liquidation Heatmap/);
assert.match(html,/margin\.json/);
assert.match(html,/data-code="IMOEXF"/);
assert.match(html,/data-code="CNYRUBF"/);
assert.match(html,/data-code="USDRUBF"/);
assert.match(html,/FIFO/);
const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
assert.equal(scripts.length,1);
new vm.Script(scripts[0][1],{filename:'moex-liquidation-map-v3-3.js'});
const ids=['status','price','margin','move','history','heading','heat','below','above','cohort','side','period','foot'];
class El{
 constructor(id='',dataset={}){this.id=id;this.dataset=dataset;this.textContent='';this.innerHTML='';this.value='';this.listeners={};this.classList={toggle:()=>{}}}
 addEventListener(k,fn){this.listeners[k]=fn}
 dispatch(k){assert.equal(typeof this.listeners[k],'function');return this.listeners[k]()}
}
const elements=Object.fromEntries(ids.map(id=>[id,new El(id)]));
elements.cohort.value='all';elements.side.value='all';elements.period.value='252';
const buttons=['IMOEXF','CNYRUBF','USDRUBF'].map(code=>new El('button',{code}));
const document={getElementById:id=>elements[id]||(elements[id]=new El(id)),querySelectorAll:s=>s==='.instrument'?buttons:[]};
const margin={version:1,retrievedAt:'2026-12-30T00:00:00.000Z',instruments:{
 IMOEXF:{buy:2210.35,sell:2211.56,asOf:'2026-12-26',concentrationLevel:1},
 CNYRUBF:{buy:982.85,sell:983.39,asOf:'2026-12-26',concentrationLevel:1},
 USDRUBF:{buy:12297.05,sell:12301.09,asOf:'2026-12-26',concentrationLevel:1}
}};
const calls=[];
const fetchMock=async url=>{
 calls.push(url);
 if(url==='./margin.json')return {ok:true,json:async()=>margin};
 if(url.includes('/candles.json')){const code=['IMOEXF','CNYRUBF','USDRUBF'].find(x=>url.includes('/securities/'+x+'/')),base=code==='IMOEXF'?2170:code==='CNYRUBF'?12.3:82;return {ok:true,json:async()=>({candles:{
  columns:['begin','open','high','low','close','volume'],
  data:[['2026-12-28 18:45:00',base,base+1,base-1,base,100],['2026-12-29 18:45:00',base+1,base+2,base,base+1,110]]
 }})}};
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
 console.log('runtime-debug',{price:elements.price.textContent,margin:elements.margin.textContent,move:elements.move.textContent,history:elements.history.textContent,below:elements.below.innerHTML,above:elements.above.innerHTML,calls});
 assert.match(elements.below.innerHTML,/Физлица/);
 assert.match(elements.above.innerHTML,/Физлица/);
 assert.match(elements.heading.textContent,/IMOEXF/);
 assert(calls.some(x=>x==='./margin.json'));
 await buttons[1].dispatch('click');await settle();
 assert.match(elements.heading.textContent,/CNYRUBF/);
 await buttons[2].dispatch('click');await settle();
 assert.match(elements.heading.textContent,/USDRUBF/);
 assert.match(elements.margin.textContent,/12.?297/);
 console.log('MOEX V3.3 page runtime tests passed');
}
main().catch(e=>{console.error(e);process.exitCode=1});
