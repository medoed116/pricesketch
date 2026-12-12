import { createChart, CandlestickSeries } from 'lightweight-charts';
import { mountProfitunity } from '../../src/chart/profitunity-integration';
import { smcChartInput } from '../../src/chart/smc-view';
import { profitunity, profitunityFamilies, defaultProfile } from '../../src/trading-intelligence/profitunity/engine';
import type { ProfitunityFamily } from '../../src/trading-intelligence/profitunity/engine';
import { wise, fixture, fromAoTargets, fromAcTargets, balanceFixture } from '../fixtures/profitunity/manual';
import type { Row } from '../fixtures/profitunity/manual';
import type { SmcInput } from '../../src/trading-intelligence/smc/contracts';
import '../../src/ui/drawings.css';
import '../../src/ui/theme.css';
import '../../src/ui/indicator-menu.css';
const root = document.createElement('div');
root.id = 'strategy-group-profitunity';
document.body.append(root);
const box = document.createElement('div');
box.style.cssText = 'height:400px;width:100%';
document.body.append(box);
const chart = createChart(box, { autoSize: true }), series = chart.addSeries(CandlestickSeries), ui = mountProfitunity(chart, series);
function source(family: ProfitunityFamily): SmcInput {
    return family === 'balance' ? balanceFixture(true) : family === 'zones' ? fromAcTargets([1, 2, 3, 4, 5, 6, 7, 8, 9]) : family === 'ao' ? fromAoTargets([-5, -8, -4, -6, -2, 2, 3, 1, 2, 5, 3, 4, 2]) : family === 'ac' ? fromAcTargets([1, 2, 3, 1, .5, .25]) : wise;
}
function use(family: ProfitunityFamily, raw = source(family), symbol = 'PF-' + family) {
    const last = raw.bars.at(-1)!, bars = [...raw.bars, { ...last, time: last.time + 60, closeTime: last.closeTime + 60, availableAt: last.availableAt + 60 }];
    series.setData(bars as any);
    ui.setData(bars, symbol, '1', raw.tickSize);
    chart.timeScale().fitContent();
}
function equal(a: any, b: any): boolean {
    if (Object.is(a, b))
        return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object')
        return false;
    const ka = Object.keys(a), kb = Object.keys(b);
    return ka.length === kb.length && ka.every((key, i) => key === kb[i] && equal(a[key], b[key]));
}
(window as any).profitunityTest = {
    use,
    rapid: () => { use('wise'); use('wise', fixture(Array.from({ length: 50 }, () => [100, 101, 99, 100] as Row)), 'LATEST'); },
    large: () => ui.setData(Array.from({ length: 5002 }, (_, i) => ({ ...wise.bars[0], time: i * 60 })), 'LIMIT', '1', .1),
    async verify() {
        const last = wise.bars.at(-1)!, bars = [...wise.bars, { ...last, time: last.time + 60 }], input = smcChartInput(bars, 'CLONE', '1', .1, 1, 10000), jobs = profitunityFamilies.map(family => ({ family, options: { profile: defaultProfile(family), ...(family === 'balance' ? { balanceLookback: 2 } : {}) }, observations: true }));
        const worker = new Worker(new URL('../../src/trading-intelligence/profitunity/worker.ts', import.meta.url), { type: 'module' });
        try {
            const response: any = await new Promise((resolve, reject) => { const timeout = setTimeout(() => reject(new Error('Worker timeout')), 10000); worker.onmessage = e => { clearTimeout(timeout); resolve(e.data); }; worker.onerror = e => { clearTimeout(timeout); reject(e); }; worker.postMessage({ requestId: 7, input, jobs }); });
            if (!response.ok)
                throw new Error(response.error);
            for (const entry of response.entries) {
                const batch = profitunity(input, { profile: defaultProfile(entry.family), ...(entry.family === 'balance' ? { balanceLookback: 2 } : {}), features: [entry.family] });
                if (!equal(entry.signals, batch.signals) || !equal(entry.observations, batch.observations))
                    throw new Error('Batch mismatch ' + entry.family);
                for (const s of entry.signals)
                    if (s.observation !== entry.observations[s.index])
                        throw new Error('Alias lost');
                if (!Object.hasOwn(entry.observations[0], 'jaw'))
                    throw new Error('Undefined lost');
            }
            return { adapters: response.entries.length, exactBatch: true, structuredClone: true, aliases: true, ownUndefined: true };
        }
        finally {
            worker.terminate();
        }
    }
};
use('wise');
