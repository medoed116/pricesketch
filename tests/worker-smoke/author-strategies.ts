import {createChart,CandlestickSeries} from 'lightweight-charts';
import markup from '../../index.html?raw';
import {mountWolfeOverlay} from '../../src/chart/wolfe-overlay';
import {findWolfeWaves,wolfeDefaults} from '../../src/chart/wolfe-waves';
import {harmonicOverlay} from '../../src/chart/harmonic-overlay';
import {project} from '../../src/harmonic/patterns';
import {forceIndex} from '../../src/chart/elder-signals';
const parsed=new DOMParser().parseFromString(markup,'text/html'),settings=parsed.querySelector('#wolfe-settings')!;
document.body.append(settings);(settings as HTMLElement).hidden=true;
(settings.querySelector('[name=enabled]') as HTMLInputElement).checked=true;
const make=()=>{const el=document.createElement('div');el.style.cssText='height:260px;width:100%';document.body.append(el);const chart=createChart(el,{autoSize:true}),series=chart.addSeries(CandlestickSeries);return{chart,series};};
const bar=(time:number,close:number)=>({time,open:close,low:close,high:close,close,volume:10});
try{
 const a=make(),data=[110,100,120,140,120,95,100,110,100,85,90,95,100].map((p,i)=>bar(i,p));
 a.series.setData(data as any);const wave=mountWolfeOverlay(a.chart,a.series);wave.setData(data,{...wolfeDefaults,length:1,minimumRR:.1},.01);a.chart.timeScale().fitContent();
 const b=make(),prices=[0,100,50,130],bars=Array.from({length:41},(_,i)=>{const leg=Math.min(2,Math.floor(i/10));return bar(i,prices[leg]+(prices[leg+1]-prices[leg])*(i-leg*10)/10);});
 b.series.setData(bars as any);const pattern=project(prices.map((price,i)=>({price,time:i*10,confirmedAt:i*10+3,high:i%2===1})),'Cypher',.01,2,0)!;
 if(pattern.d!==27.82)throw new Error('Cypher golden mismatch');
 harmonicOverlay(b.chart,b.series)(pattern,undefined,true,true,true);b.chart.timeScale().fitContent();
 if(findWolfeWaves(data,{...wolfeDefaults,length:1,minimumRR:.1},.01).length!==1)throw new Error('Wolfe fixture empty');
 if(forceIndex([100,102,99,103].map((p,i)=>bar(i,p)),2)[1].value!==25)throw new Error('FI golden mismatch');
 requestAnimationFrame(()=>requestAnimationFrame(()=>{document.querySelector('#result')!.textContent=JSON.stringify({ok:true,wolfe:1,cypherD:pattern.d,force:25,canvasCount:document.querySelectorAll('canvas').length});}));
}catch(e){document.querySelector('#result')!.textContent=JSON.stringify({ok:false,error:String(e)});}
