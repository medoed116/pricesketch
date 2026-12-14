import { createChart, CandlestickSeries } from 'lightweight-charts';
import { mountSmc } from '../../src/chart/smc-integration';
import { diagnosticWorkload } from '../../src/trading-intelligence/diagnostics/workload';
import { calculationDepthKey } from '../../src/ui/calculation-depth';
import { smcDefaultParameters } from '../../src/chart/smc-defaults';
import '../../src/ui/drawings.css';
const names = ['bpr', 'liquidity', 'dealing-range', 'order-block'] as const, colors = ['#8a2134', '#217b48', '#53398e', '#ba8031'];
const drawCounts: Record<string, number> = {}, responses: Record<string, any> = {};
for (const method of ['fillRect', 'stroke'] as const) {
    const original = CanvasRenderingContext2D.prototype[method];
    (CanvasRenderingContext2D.prototype as any)[method] = function (...args: any[]) {
        const color = String(method === 'stroke' ? this.strokeStyle : this.fillStyle);
        if (colors.includes(color))
            drawCounts[color] = (drawCounts[color] ?? 0) + 1;
        return (original as any).apply(this, args);
    };
}
const NativeWorker = window.Worker;
(window as any).Worker = class extends NativeWorker {
    constructor(url: any, options: any) {
        super(url, options);
        this.addEventListener('message', e => {
            if (e.data?.protocol === 'smc-chart-v1' && e.data.ok && e.data.payload)
                responses[e.data.adapter] = e.data.payload;
        });
    }
};
for (const [i, a] of names.entries())
    if (!localStorage.getItem('pricesketch.smc.' + a))
        localStorage.setItem('pricesketch.smc.' + a, JSON.stringify({ enabled: false, color: colors[i], opacity: .2, active: true, history: true, labels: false, parameters: diagnosticWorkload(a, 10, 'formations').command.options ?? smcDefaultParameters(a) }));
const root = document.createElement('div');
root.id = 'indicator-group-smc';
document.body.append(root);
const host = document.createElement('div');
host.id = 'chart';
host.style.cssText = 'height:400px;width:100%';
document.body.append(host);
const chart = createChart(host, { autoSize: true }), series = chart.addSeries(CandlestickSeries), ui = mountSmc(chart, series);
let candles = diagnosticWorkload('order-block', 3265, 'formations').input.bars.map(b => ({ ...b })), symbol = 'CAPACITY', frame = '1m';
function publish() { series.setData(candles as any); ui.setData(candles, symbol, frame, .1); chart.timeScale().fitContent(); }
publish();
(window as any).capacityTest = { responses, drawCounts, names, colors,
    use(a: typeof names[number]) { candles = diagnosticWorkload(a, 3265, 'formations').input.bars.map(b => ({ ...b })); symbol = 'SOLO-' + a; frame = '1m'; publish(); },
    joint() { candles = diagnosticWorkload('order-block', 3265, 'formations').input.bars.map(b => ({ ...b })); symbol = 'CAPACITY'; frame = '1m'; publish(); }, depth: () => JSON.parse(localStorage.getItem(calculationDepthKey) ?? 'null'),
    set(symbolNext: string, frameNext: string) { symbol = symbolNext; frame = frameNext; publish(); },
    updateOpen() { const i = candles.length - 1; candles[i] = { ...candles[i], close: candles[i].close + .01, high: candles[i].high + .02 }; publish(); },
    append() { const last = candles.at(-1)!; candles.push({ ...last, time: last.time + 60, closeTime: last.closeTime + 60, availableAt: last.availableAt + 60 }); publish(); },
    counts() { return { chartBars: candles.length, contexts: Object.fromEntries(Object.entries(responses).map(([a, r]) => [a, { symbol: r.context.symbol, timeframe: r.context.timeframe, version: r.context.version, processedBars: r.processedBars, shapes: r.shapes.length }])) }; },
    clearDraw() {
        for (const c of colors)
            drawCounts[c] = 0;
        chart.timeScale().fitContent();
    }
};
document.querySelector('#result')!.textContent = 'ready';
