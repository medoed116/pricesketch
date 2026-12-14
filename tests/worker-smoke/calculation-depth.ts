import { createChart, CandlestickSeries } from 'lightweight-charts';
import { mountSmc } from '../../src/chart/smc-integration';
import { mountPriceAction } from '../../src/chart/price-action-integration';
import { mountProfitunity } from '../../src/chart/profitunity-integration';
import { saveDrawings, readDrawings } from '../../src/storage/drawings';
import '../../src/ui/drawings.css';
import '../../src/ui/theme.css';
import '../../src/ui/indicator-menu.css';
for (const id of ['indicator-group-smc', 'indicator-group-price-action', 'strategy-group-profitunity']) {
    const el = document.createElement('section');
    el.id = id;
    document.body.append(el);
}
const box = document.createElement('div');
box.id = 'chart';
box.style.cssText = 'width:100%;height:400px';
document.body.append(box);
const chart = createChart(box, { autoSize: true }), series = chart.addSeries(CandlestickSeries), smc = mountSmc(chart, series), pa = mountPriceAction(chart, series), pf = mountProfitunity(chart, series);
let source: any[] = [];
function set(n: number, stress = false) {
    source = Array.from({ length: n }, (_, i) => { const close = 100 + Math.sin(i * (stress ? .21 : .05)) * 3; return { time: 1700000000 + i * 60, open: close - .05, high: close + (stress ? .2 : .5), low: close - (stress ? .2 : .5), close, volume: 100 }; });
    source[n - 3] = { ...source[n - 3], open: 100, high: 102, low: 98, close: 101 };
    source[n - 2] = { ...source[n - 2], open: 100, high: 101.5, low: 98.5, close: 101 };
    series.setData(source as any);
    smc.setData(source, 'TEST', '1m', .01);
    pa.setData(source, 'TEST', '1m', .01);
    pf.setData(source, 'TEST', '1m', .01);
    chart.timeScale().fitContent();
}
(window as any).depthTest = { set, info: () => ({ length: source.length, chartBars: series.data().length, first: source[0].time, lastClosed: source.at(-2).time, start500: source[source.length - 501].time }),
    async seedDrawing() { const doc: any = { lines: [{ id: 'owner-line', type: 'horizontal-line', points: [{ time: 1700000000, price: 100 }], style: { color: '#aabbcc', width: 1, dash: 'solid' }, locked: false }], undo: [], redo: [] }; if (!await saveDrawings('TEST', doc))
        throw new Error('Could not seed drawing'); return readDrawings('TEST'); }, drawing: () => readDrawings('TEST') };
set(1017);
document.querySelector('#result')!.textContent = 'ready';
