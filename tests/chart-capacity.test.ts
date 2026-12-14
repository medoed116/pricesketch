import { test, expect } from 'bun:test';
import { adapterLimits, adapters } from '../src/trading-intelligence/workers/adapters';
import { diagnosticHeavyAdapters, workerHistoryCapacity } from '../src/trading-intelligence/workers/capacity';
import { chartHistoryCapacity, preflightChartInputLimits } from '../src/trading-intelligence/workers/chart-capacity';
import { preflightInputLimits } from '../src/trading-intelligence/workers/input-preflight';
import { createChartDispatcher } from '../src/trading-intelligence/workers/chart-dispatcher';
import { createBoundedWorkerDispatcher } from '../src/trading-intelligence/workers/bounded-dispatcher';
import { diagnosticWorkload } from '../src/trading-intelligence/diagnostics/workload';
import { calculationWindow, defaultCalculationDepth } from '../src/chart/calculation-window';
import { SmcChartWorkerClient } from '../src/trading-intelligence/workers/chart-client';
function fixture(a: any, n: number) { const w = diagnosticWorkload(a, n, 'formations'); w.input.symbol = 'REAL-CONTEXT'; w.input.version = 'data-v2'; return w; }
test('Only four chart capacities change; raw input and shape/packet budgets stay independent', () => {
    expect(defaultCalculationDepth).toBe(500);
    for (const a of Object.keys(adapterLimits) as (keyof typeof adapterLimits)[]) {
        const heavy = diagnosticHeavyAdapters.includes(a as any);
        expect(chartHistoryCapacity(a)).toBe(heavy ? 3264 : 6000);
        expect(workerHistoryCapacity(a)).toBe(heavy ? 1000 : 6000);
    }
    for (const a of diagnosticHeavyAdapters) {
        const w = fixture(a, 3264), command = { kind: 'init', input: w.input, ...w.command };
        expect(() => preflightChartInputLimits(a, command)).not.toThrow();
        expect(() => preflightInputLimits(a, command)).toThrow('LIMIT');
        const raw = createBoundedWorkerDispatcher();
        try {
            const r = raw.dispatch({ protocol: 1, transport: 'bounded-v1', adapter: a, engineId: 'test', epoch: 1, requestId: 1, command } as any);
            expect(r.ok).toBe(false);
        }
        finally {
            raw.close();
        }
        const bars = [...w.input.bars, { ...w.input.bars.at(-1)!, time: 3264 * 60 }];
        const small = calculationWindow(bars, 500, chartHistoryCapacity(a)), full = calculationWindow(bars, 6000, chartHistoryCapacity(a));
        expect(small.closedBars).toBe(500);
        expect(full.closedBars).toBe(3264);
        expect(full.capped).toBe(true);
        expect(bars.length).toBe(3265);
    }
});
for (const a of diagnosticHeavyAdapters)
    test(`Chart ${a}: production init/live append reaches3264, reset/updateSnapshot refuse3265 atomically`, async () => {
        class Port extends EventTarget {
            d = createChartDispatcher();
            sent = 0;
            postMessage(r: any) { this.sent++; const response = structuredClone(this.d.dispatch(structuredClone(r))); queueMicrotask(() => this.dispatchEvent(new MessageEvent('message', { data: response }))); }
            terminate() { this.d.close(); }
        }
        const w = fixture(a, 3265), p = new Port(), c = new SmcChartWorkerClient(p, a), part = (n: number) => ({ ...w.input, bars: w.input.bars.slice(0, n) });
        try {
            await c.request({ kind: 'init', input: part(3253), ...w.command } as any);
            await c.request({ kind: 'append', bars: w.input.bars.slice(3253, 3254), asOf: w.input.asOf });
            await c.request({ kind: 'append', bars: w.input.bars.slice(3254, 3264), asOf: w.input.asOf });
            expect(c.shapes()).toEqual(adapters[a].create(part(3264), w.command as any).chartShapes());
            const saved = c.shapes(), sent = p.sent;
            for (const command of [{ kind: 'append', bars: w.input.bars.slice(3264), asOf: w.input.asOf }, { kind: 'reset', input: w.input, ...w.command }, { kind: 'updateSnapshot', input: w.input }]) {
                await expect(c.request(command as any)).rejects.toThrow('LIMIT');
                expect(c.state).toBe('ready');
                expect(c.shapes()).toEqual(saved);
                expect(p.sent).toBe(sent);
            }
            await c.request({ kind: 'resync' });
            expect(c.shapes()).toEqual(saved);
            await c.request({ kind: 'reset', input: part(500), ...w.command } as any);
            await c.request({ kind: 'updateSnapshot', input: part(3264) });
            expect(c.shapes()).toEqual(saved);
            const server = createChartDispatcher();
            try {
                const r = server.dispatch({ protocol: 'smc-chart-v1', adapter: a, engineId: 'oversized', epoch: 1, requestId: 1, command: { kind: 'init', input: w.input, ...w.command } } as any);
                expect(r.ok).toBe(false);
            }
            finally {
                server.close();
            }
        }
        finally {
            c.terminate();
            expect(Object.values(c.diagnostics).some(Boolean)).toBe(false);
        }
    }, 30000);
