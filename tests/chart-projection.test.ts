import { test, expect } from 'bun:test';
import { allAdapters, workload } from '../scripts/helpers/memory-workloads';
import { adapters, adapterLimits } from '../src/trading-intelligence/workers/adapters';
import { frozenSmcShapes } from './helpers/smc-view-frozen';
import { diagnosticWorkload } from '../src/trading-intelligence/diagnostics/workload';
import { createChartDispatcher } from '../src/trading-intelligence/workers/chart-dispatcher';
import { SmcChartWorkerClient } from '../src/trading-intelligence/workers/chart-client';
import type { Adapter } from '../src/trading-intelligence/workers/adapters';
import { shapeUtf8Bytes, validateShapes } from '../src/trading-intelligence/workers/chart-protocol';
function oldShapes(a: Adapter, e: any, input: any) {
    const last = input.bars.at(-1), result = e.snapshot();
    const shapes = frozenSmcShapes(a, result, [...input.bars, { ...(last ?? { open: 0, high: 0, low: 0, close: 0 }), time: last?.closeTime ?? 0 }]);
    // Остальная геометрия сравнивается с замороженным эталоном; начало — со свечой образования.
    if (a === 'fvg') shapes.forEach((s, i) => { s.time = result[i].createdAt; });
    if (a === 'order-block') shapes.forEach((s, i) => {
        if (result.zones[i].kind === 'order-block') s.time = input.bars[result.zones[i].source.index].time;
    });
    return shapes;
}
for (const a of allAdapters)
    test(`Worker chart ${a}: exact legacy shapes at every prefix; no snapshot/clone graph`, () => {
        const scenarios = ['ordinary', 'formation', 'sticky'];
        for (const scenario of scenarios)
            for (const mirror of [false, true]) {
                const w = workload(a, 40, scenario);
                if (mirror)
                    w.input.bars = w.input.bars.map(b => ({ ...b, open: -b.open, close: -b.close, high: -b.low, low: -b.high }));
                for (let n = 0; n <= 40; n++) {
                    const input = { ...w.input, bars: w.input.bars.slice(0, n) }, e = adapters[a].create(input, w.command as any), expected = oldShapes(a, e, input);
                    e.snapshot = () => { throw Error('full snapshot forbidden'); };
                    e.openBoundedSync = () => { throw Error('full graph sync forbidden'); };
                    const shapes = e.chartShapes();
                    expect(shapes).toEqual(expected);
                    validateShapes(a, shapes);
                    if (shapes.length) {
                        shapes[0].text = 'mutated';
                        expect(e.chartShapes()).toEqual(expected);
                    }
                }
            }
    }, 30000);
class Port extends EventTarget {
    dispatcher = createChartDispatcher();
    sent = 0;
    closed = false;
    hold = false;
    last: any;
    filter = (r: any) => r;
    listeners = new Set<EventListenerOrEventListenerObject>();
    override addEventListener(type: string, l: EventListenerOrEventListenerObject | null) {
        if (l)
            this.listeners.add(l);
        super.addEventListener(type, l);
    }
    override removeEventListener(type: string, l: EventListenerOrEventListenerObject | null) {
        if (l)
            this.listeners.delete(l);
        super.removeEventListener(type, l);
    }
    postMessage(r: any) {
        this.sent++;
        if (this.hold) {
            this.last = structuredClone(r);
            return;
        }
        const result = structuredClone(this.filter(this.dispatcher.dispatch(structuredClone(r))));
        queueMicrotask(() => this.dispatchEvent(new MessageEvent('message', { data: result })));
    }
    terminate() { this.closed = true; this.dispatcher.close(); }
}
for (const a of allAdapters)
    test(`Chart transport ${a}: init/append/open/advance/snapshot/reset/resync and aliases detached`, async () => {
        const w = workload(a, 45, a === 'order-block' ? 'formation' : 'sticky'), p = new Port(), c = new SmcChartWorkerClient(p, a);
        try {
            const initial = { ...w.input, bars: w.input.bars.slice(0, 20) };
            await c.request({ kind: 'init', input: initial, ...w.command } as any);
            const prior = c.shapes();
            for (let n = 21; n <= 30; n++) {
                await c.request({ kind: 'append', bars: [w.input.bars[n - 1]], asOf: w.input.asOf });
                const part = { ...w.input, bars: w.input.bars.slice(0, n) };
                expect(c.shapes()).toEqual(oldShapes(a, adapters[a].create(part, w.command as any), part));
            }
            const ready = c.shapes();
            await c.request({ kind: 'resync' });
            expect(c.shapes()).toEqual(ready);
            expect(prior).toEqual(oldShapes(a, adapters[a].create(initial, w.command as any), initial));
            const open = { ...w.input.bars[30], closed: false };
            await c.request({ kind: 'append', bars: [open], asOf: w.input.asOf });
            await c.request({ kind: 'updateOpen', index: 30, bar: { ...open, closed: true }, asOf: w.input.asOf });
            const full = { ...w.input, bars: w.input.bars.slice(0, 35) };
            await c.request({ kind: 'updateSnapshot', input: full });
            expect(c.shapes()).toEqual(oldShapes(a, adapters[a].create(full, w.command as any), full));
            await c.request({ kind: 'advance', asOf: w.input.asOf + 100 });
            expect(c.shapes()).toEqual(oldShapes(a, adapters[a].create({ ...full, asOf: w.input.asOf + 100 }, w.command as any), full));
            await c.request({ kind: 'reset', input: initial, ...w.command } as any);
            expect(c.shapes()).toEqual(prior);
            const copy = c.shapes();
            if (copy.length) {
                copy[0].text = 'bad';
                expect(c.shapes()).toEqual(prior);
            }
            await c.request({ kind: 'dispose' });
            expect(c.state).toBe('disposed');
            expect(() => c.shapes()).toThrow();
            expect(p.listeners.size).toBe(0);
            expect(c.diagnostics.consumer).toBe(false);
        }
        finally {
            c.terminate();
        }
    }, 30000);
test('Chart local invalid reset/init is atomic; production rejects oversized history before clone/post', async () => {
    const w = workload('displacement', 40, 'ordinary'), p = new Port(), c = new SmcChartWorkerClient(p, 'displacement');
    try {
        await expect(c.request({ kind: 'init', input: w.input, options: { period: 0 } } as any)).rejects.toThrow();
        expect(p.sent).toBe(0);
        expect(c.state).toBe('uninitialized');
        await c.request({ kind: 'init', input: w.input, ...w.command } as any);
        const previous = c.shapes(), sent = p.sent;
        await expect(c.request({ kind: 'reset', input: w.input, options: { period: 0 } } as any)).rejects.toThrow();
        expect(p.sent).toBe(sent);
        expect(c.state).toBe('ready');
        expect(c.shapes()).toEqual(previous);
        await c.request({ kind: 'append', bars: [], asOf: w.input.asOf });
        expect(c.shapes()).toEqual(previous);
    }
    finally {
        c.terminate();
    }
    for (const a of ['bpr', 'liquidity', 'dealing-range', 'order-block'] as const) {
        const p = new Port(), c = new SmcChartWorkerClient(p, a);
        try {
            const x = diagnosticWorkload(a, 3265, 'formations');
            await expect(c.request({ kind: 'init', input: x.input, ...x.command } as any)).rejects.toThrow('LIMIT');
            expect(p.sent).toBe(0);
            expect(adapterLimits[a].history).toBe(1000);
        }
        finally {
            c.terminate();
        }
    }
});
test('Chart protocol fault matrix refuses before publication and cleans up', async () => {
    const w = workload('fvg', 40, 'sticky');
    for (const fault of ['empty', 'payload', 'cross', 'context', 'clock', 'shape', 'metrics', 'unexpected-error', 'duplicate']) {
        const p = new Port(), c = new SmcChartWorkerClient(p, 'fvg');
        try {
            await c.request({ kind: 'init', input: w.input, ...w.command } as any);
            const previous = c.shapes();
            p.filter = (r: any) => {
                if (fault === 'empty')
                    return null;
                if (fault === 'payload')
                    delete r.payload;
                if (fault === 'cross')
                    r.adapter = 'bpr';
                if (fault === 'context')
                    r.payload.context.symbol = 'OTHER';
                if (fault === 'clock')
                    r.payload.asOf++;
                if (fault === 'shape')
                    r.payload.shapes.push({ time: 0, low: 0, high: 1, text: 'bad', active: true, graph: {} });
                if (fault === 'metrics')
                    r.payload.metrics.shapes++;
                if (fault === 'unexpected-error')
                    r.error = { code: 'ENGINE', message: 'wrong' };
                if (fault === 'duplicate')
                    r.requestId--;
                return r;
            };
            await expect(c.request({ kind: 'resync' })).rejects.toThrow();
            expect(c.state).toBe('faulted');
            expect(() => c.shapes()).toThrow();
            expect(previous).toEqual(oldShapes('fvg', adapters.fvg.create(w.input, w.command), w.input));
            expect(p.closed).toBe(true);
            expect(p.listeners.size).toBe(0);
            expect(c.diagnostics.pending).toBe(false);
        }
        finally {
            c.terminate();
        }
    }
});
test('Chart backpressure, timeout, terminate and stale response isolation', async () => {
    for (const terminate of [false, true]) {
        const p = new Port(), c = new SmcChartWorkerClient(p, 'fvg', 30);
        p.hold = true;
        const w = workload('fvg', 20, 'ordinary'), pending = c.request({ kind: 'init', input: w.input, ...w.command } as any);
        await expect(c.request({ kind: 'init', input: w.input, ...w.command } as any)).rejects.toThrow('backpressure');
        if (terminate)
            c.terminate();
        await expect(pending).rejects.toThrow();
        expect(p.closed).toBe(true);
        expect(p.listeners.size).toBe(0);
    }
    const p = new Port(), c = new SmcChartWorkerClient(p, 'fvg');
    try {
        const w = workload('fvg', 20, 'ordinary');
        await c.request({ kind: 'init', input: w.input, ...w.command } as any);
        const old = (p as any).last;
        await c.request({ kind: 'reset', input: w.input, ...w.command } as any);
        p.dispatchEvent(new MessageEvent('message', { data: { protocol: 'smc-chart-v1', engineId: (c as any).id, epoch: 1, requestId: 1, ok: true, payload: null } }));
        expect(c.state).toBe('ready');
    }
    finally {
        c.terminate();
    }
});
test('Heavy diagnostic projections retain every shape within unchanged flat budgets', () => {
    for (const a of ['bpr', 'liquidity', 'dealing-range', 'order-block'] as const)
        for (const n of [2000, 3264])
            for (const scenario of ['formations', 'contacts'] as const) {
                const w = diagnosticWorkload(a, n, scenario);
                w.input.version = `diagnostic-heavy-v1:${scenario}`;
                const d = createChartDispatcher('diagnostic-heavy-v1');
                try {
                    const r = d.dispatch({ protocol: 'smc-chart-v1', adapter: a, engineId: 'test', epoch: 1, requestId: 1, command: { kind: 'init', input: w.input, ...w.command } } as any);
                    expect(r.ok).toBe(true);
                    if (!r.ok || !r.payload)
                        throw Error('projection failed');
                    const e = adapters[a].create(w.input, w.command as any);
                    expect(r.payload.shapes).toEqual(oldShapes(a, e, w.input));
                    expect(r.payload.metrics.utf8JsonBytes).toBe(shapeUtf8Bytes(r.payload.shapes));
                    expect(r.payload.metrics.messageUtf8JsonBytes).toBe(new TextEncoder().encode(JSON.stringify(r)).byteLength);
                    expect(r.payload.shapes.length).toBeGreaterThan(0);
                }
                finally {
                    d.close();
                }
            }
}, 30000);
import { chartMessageUtf8Bytes } from '../src/trading-intelligence/workers/chart-protocol';
test('Chart flat budgets reject overflow/sparse/nested; byte metrics retain undefined and UTF-8 semantics', () => {
    for (const a of allAdapters) {
        expect(() => validateShapes(a, new Array(adapterLimits[a].payloadItems + 1))).toThrow('LIMIT');
        expect(() => validateShapes(a, new Array(3))).toThrow();
        expect(() => validateShapes(a, [{ time: 1, low: 0, high: 1, text: 'x'.repeat(adapterLimits[a].characters + 1), active: true }])).toThrow('LIMIT');
    }
    const data = { text: 'Ж😀\n', missing: undefined, values: [NaN, Infinity, -0, undefined], shapes: [{ time: 1, low: 0, high: 1, end: undefined, text: 'EQ', active: true }] };
    expect(chartMessageUtf8Bytes(data)).toBe(new TextEncoder().encode(JSON.stringify(data)).byteLength);
});
test('Projection chronology preserves open/delayed/packet bars and nested custom settings', () => {
    for (const a of allAdapters) {
        const w = workload(a, 48, a === 'order-block' ? 'formation' : 'sticky');
        if (a === 'dealing-range')
            w.command = { options: { left: 1, right: 3, fibonacci: [0, .5, .705, 1], ote: { start: .6, end: .8, level: .7 } } } as any;
        for (const packet of [false, true])
            for (const open of [false, true]) {
                const bars = w.input.bars.map((b, i) => ({ ...b, availableAt: packet ? w.input.asOf : b.availableAt, closed: !open || i !== 47 }));
                if (!packet)
                    bars[30].availableAt = w.input.asOf + 50;
                for (const asOf of [w.input.asOf - 1, w.input.asOf, w.input.asOf + 100]) {
                    const input = { ...w.input, bars, asOf }, e = adapters[a].create(input, w.command as any);
                    expect(e.chartShapes()).toEqual(oldShapes(a, e, input));
                }
            }
    }
});
