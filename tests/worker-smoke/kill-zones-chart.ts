import { candleCloseTime } from '../../src/data/candle-close';
import type { Timeframe } from '../../src/data/instruments';
import { createChart, CandlestickSeries } from 'lightweight-charts';
import { mountKillZones } from '../../src/chart/kill-zone-integration';
import { mountSmc } from '../../src/chart/smc-integration';
import { diagnosticWorkload } from '../../src/trading-intelligence/diagnostics/workload';
import { createKillZoneWorker } from '../../src/trading-intelligence/time/kill-zone-worker';
import { projectKillZones } from '../../src/trading-intelligence/time/kill-zone-projection';
import { researchNewYorkProfile } from '../../src/trading-intelligence/time/kill-zone-profiles';
import '../../src/ui/drawings.css';
import '../../src/ui/indicator-menu.css';
import { defaultKillZoneSettings, killZoneSettingsKey } from '../../src/chart/kill-zone-settings';
const names = ['bpr', 'liquidity', 'dealing-range', 'order-block'] as const;
const workers = { created: 0, terminated: 0, active: 0 }, responses: any = {}, draws = { fill: 0, dash: 0, text: 0 }, colors = ['#a89aba', '#b0a7b8', '#93a9ba', '#9d9eb0'];
const NativeWorker = window.Worker;
(window as any).Worker = class extends NativeWorker {
    ended = false;
    constructor(url: any, options: any) {
        super(url, options);
        workers.created++;
        workers.active++;
        this.addEventListener('message', e => {
            if (e.data?.ok) {
                if (e.data.protocol === 'kill-zone-chart-v1')
                    responses.killZones = e.data.payload;
                else if (e.data.protocol === 'smc-chart-v1')
                    responses[e.data.adapter] = e.data.payload;
            }
        });
    }
    override terminate() {
        if (!this.ended) {
            workers.terminated++;
            workers.active--;
            this.ended = true;
        }
        super.terminate();
    }
};
for (const method of ['fillRect', 'stroke', 'fillText'] as const) {
    const orig = CanvasRenderingContext2D.prototype[method];
    (CanvasRenderingContext2D.prototype as any)[method] = function (...args: any[]) {
        const color = String(method === 'stroke' ? this.strokeStyle : this.fillStyle);
        if (colors.includes(color))
            draws[method === 'stroke' ? 'dash' : method === 'fillText' ? 'text' : 'fill']++;
        return (orig as any).apply(this, args);
    };
}
for (const a of names)
    if (!localStorage.getItem('pricesketch.smc.' + a))
        localStorage.setItem('pricesketch.smc.' + a, JSON.stringify({ enabled: false, color: '#3f7580', opacity: .1, active: true, history: true, labels: false, parameters: diagnosticWorkload(a, 10, 'formations').command.options ?? {} }));
document.body.style.cssText = 'background:#101216;color:#ddd;margin:8px;font:14px system-ui';
document.querySelector('#result')!.textContent = 'ready';
const button = document.createElement('button');
button.textContent = 'Индикаторы';
button.id = 'open-indicators';
button.style.minHeight = '44px';
document.body.append(button);
const menu = document.createElement('dialog');
menu.id = 'indicators';
menu.className = 'menu-sheet';
menu.innerHTML = '<header class="debug-heading"><h2>Индикаторы</h2><form method="dialog"><button class="debug-close">×</button></form></header><div class="indicator-scroll"><div class="indicator-list"><section id="indicator-group-smc" class="indicator-group"><h3>SMC/ICT</h3></section></div></div>';
document.body.append(menu);
button.onclick = () => menu.showModal();
const host = document.createElement('div');
host.id = 'chart';
host.style.cssText = 'height:430px;width:100%';
document.body.append(host);
const chart = createChart(host, { autoSize: true, layout: { background: { color: '#101216' }, textColor: '#ccc' } }), series = chart.addSeries(CandlestickSeries), smc = mountSmc(chart, series), kz = mountKillZones(chart, series);
const source = diagnosticWorkload('order-block', 3265, 'formations').input.bars;
let step = 10800, symbol = 'JOINT', frame = '3h', start = Date.parse('2025-04-01T00:00Z') / 1000;
function validTime(time: number) { while (candleCloseTime(time, frame as Timeframe) <= time)
    time += step; return time; }
function makeBars() { let time = start; return source.map(b => { time = validTime(time); const row = { time, open: b.open, high: b.high, low: b.low, close: b.close, volume: 0 }; time += step; return row; }); }
let bars = makeBars();
function publish() { series.setData(bars as any); smc.setData(bars, symbol, frame, .1); kz.setData(bars, symbol, frame, .1); chart.timeScale().setVisibleLogicalRange({ from: bars.length - 80, to: bars.length + 4 }); }
publish();
(window as any).killZoneTest = { workers, responses, draws, names,
    counts: () => ({ workers: { ...workers }, draws: { ...draws }, chartBars: bars.length, boxes: responses.killZones?.boxes.length, processedBars: responses.killZones?.processedBars, status: document.querySelector('[data-smc="kill-zones"] output')?.textContent }),
    set(s: string, f: string) { symbol = s; frame = f; step = f === '1m' ? 60 : f === '1h' ? 3600 : 10800; bars = makeBars(); publish(); },
    updateOpen() { bars[bars.length - 1] = { ...bars.at(-1)!, high: bars.at(-1)!.high + 1 }; publish(); },
    append() { bars.push({ ...bars.at(-1)!, time: validTime(bars.at(-1)!.time + step) }); publish(); },
    scroll() { chart.timeScale().scrollToPosition(-20, false); }, zoom() { chart.timeScale().setVisibleLogicalRange({ from: bars.length - 35, to: bars.length + 3 }); },
    defaultSettings: defaultKillZoneSettings, settings: () => JSON.parse(localStorage.getItem(killZoneSettingsKey) ?? 'null'),
    async measure() {
        const rows = [];
        for (const count of [500, 1000]) {
            const input = { symbol: 'BENCH', timeframe: '1m', version: '1', tickSize: .1, asOf: start + count * 60, bars: Array.from({ length: count }, (_, i) => ({ time: start + i * 60, closeTime: start + (i + 1) * 60, availableAt: start + (i + 1) * 60, closed: true, open: 100, high: 102, low: 98, close: 101, volume: 0 })) };
            const client = createKillZoneWorker();
            let last = performance.now(), heartbeat = 0;
            const timer = setInterval(() => { const now = performance.now(); heartbeat = Math.max(heartbeat, now - last); last = now; }, 16), t = performance.now();
            try {
                const result = await client.request(input, researchNewYorkProfile()), rtt = performance.now() - t;
                await new Promise(resolve => setTimeout(resolve, 32));
                clearInterval(timer);
                const metrics = { count, status: 'success', rttMs: rtt, calculationMs: client.calculationMs, applyMs: client.applyMs, heartbeatMs: heartbeat, boxes: result.boxes.length, payloadBytes: new TextEncoder().encode(JSON.stringify(result)).length };
                // Проверка после снятия latency, вне measurement interval.
                if (JSON.stringify(result) !== JSON.stringify(projectKillZones(input, researchNewYorkProfile())))
                    throw Error('Projection mismatch');
                rows.push(metrics);
            }
            catch (e) {
                clearInterval(timer);
                rows.push({ count, status: 'refused', error: String(e), elapsedMs: performance.now() - t });
            }
            finally {
                client.terminate();
            }
        }
        return rows;
    }
};
