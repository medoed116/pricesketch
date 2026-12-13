import {installElderPanel} from '../../src/ui/elder-panel';
import type {ChartMarketState} from '../../src/chart/candlesticks';
const origin=1700000000;
const candles=Array.from({length:260},(_,i)=>{const close=100+i*.15;return {time:origin+i*3600,open:close,high:close+.08,low:close-.08,close,volume:1000};});
for(const [i,price] of [[256,138.2],[257,137.9],[258,138.2]])candles[i]={time:origin+i*3600,open:price,high:price+.06,low:price-.06,close:price,volume:1000};
document.body.insertAdjacentHTML('beforeend','<button id="elder-open">Элдер</button><dialog id="strategies"></dialog>');
localStorage.setItem('pricesketch.elder.oscillator','force');localStorage.setItem('pricesketch.elder.flat-filter','false');localStorage.setItem('pricesketch.elder.chart-markers','true');localStorage.setItem('pricesketch.elder.author-options',JSON.stringify({showForce:true,showImpulse:true}));
let state:ChartMarketState={ticker:'SBER',timeframe:'1h',candles,dataVersion:3};
let notify:(s:ChartMarketState)=>void;
let markers:unknown[]=[],force:unknown[]|undefined,impulse:unknown[]=[];
const chart={subscribeMarketState(fn:(s:ChartMarketState)=>void){notify=fn;fn(state);return()=>{};},setElderMarkers(m:unknown[]){markers=m;},setElderAnalysis(f?:unknown[],i:unknown[]=[]){force=f;impulse=i;},focusCandle(){return true;}};
installElderPanel(chart as any,async()=>{});
(window as any).elderHtfTest={
 update(ticker:'SBER'|'IRUS'='SBER',version:number|undefined=3){state={...state,ticker,dataVersion:version};notify(state);},
 frame(value:string){const f=document.querySelector<HTMLSelectElement>('[data-option=higherFrame]')!;f.value=value;f.dispatchEvent(new Event('change'));},
 view(){return {markers:markers.length,force:force?.length??0,impulse:impulse.length,history:document.querySelectorAll('.elder-history-list li').length,diagnostics:document.querySelector('.elder-diagnostics')?.textContent,summary:document.querySelector('.elder-summary')?.textContent,rows:[...document.querySelectorAll('.elder-row')].map(e=>e.textContent)};}
};
document.querySelector('#result')!.textContent='ready';
