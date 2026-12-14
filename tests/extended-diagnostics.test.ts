import { test, expect } from 'bun:test';
import { adapterLimits, adapters } from '../src/trading-intelligence/workers/adapters';
import { workerHistoryCapacity, validateCapacityCommand, diagnosticHeavyAdapters } from '../src/trading-intelligence/workers/capacity';
import { preflightInputLimits } from '../src/trading-intelligence/workers/input-preflight';
import { diagnosticWorkload } from '../src/trading-intelligence/diagnostics/workload';
import { verifiedDiagnosticLoad } from '../src/trading-intelligence/diagnostics/stress-workload';
import { createBoundedWorkerDispatcher } from '../src/trading-intelligence/workers/bounded-dispatcher';
import { BoundedSmcWorkerClient } from '../src/trading-intelligence/workers/bounded-client';
function command(adapter: any, n: number, scenario: any = 'formations') { const w = diagnosticWorkload(adapter, n, scenario); w.input.version = `diagnostic-heavy-v1:${scenario}`; return { kind: 'init', input: w.input, ...w.command }; }
test('Diagnostic capacity is trusted, exact and synthetic; production remains unchanged', () => {
    for (const a of diagnosticHeavyAdapters) {
        expect(adapterLimits[a].history).toBe(1000);
        expect(workerHistoryCapacity(a)).toBe(1000);
        for (const n of [2000, 3264]) {
            const c = command(a, n);
            expect(() => preflightInputLimits(a, c)).toThrow();
            expect(() => preflightInputLimits(a, c, 'diagnostic-heavy-v1')).not.toThrow();
        }
        for (const n of [1000, 1017, 2001, 5000])
            expect(() => validateCapacityCommand(a, command(a, n), 'diagnostic-heavy-v1')).toThrow();
        const c = command(a, 2000);
        c.input.symbol = 'REAL';
        expect(() => validateCapacityCommand(a, c, 'diagnostic-heavy-v1')).toThrow();
        for (const kind of ['append', 'advance', 'updateOpen', 'updateSnapshot'])
            expect(() => validateCapacityCommand(a, { kind }, 'diagnostic-heavy-v1')).toThrow();
        const d = createBoundedWorkerDispatcher();
        try {
            const r = d.dispatch({ protocol: 1, transport: 'bounded-v1', adapter: a, engineId: 'test', epoch: 1, requestId: 1, command: { ...command(a, 2000), profile: 'diagnostic-heavy-v1' } } as any);
            expect(r).toHaveProperty('error');
        }
        finally {
            d.close();
        }
    }
    expect(() => workerHistoryCapacity('fvg', 'diagnostic-heavy-v1')).toThrow();
});
for (const a of diagnosticHeavyAdapters)
    for (const scenario of ['formations', 'contacts'] as const)
        test(`${a} ${scenario}: actual formations at500/2000/3264, detached counters`, () => {
            for (const n of [500, 2000, 3264]) {
                const c = command(a, n, scenario), e = adapters[a].create(c.input, c);
                const counts = e.diagnosticCounts;
                expect(verifiedDiagnosticLoad(a, n, scenario, counts).loadVerified).toBe(true);
                const snapshot = e.snapshot();
                expect(counts[a === 'order-block' ? 'blocks' : a === 'dealing-range' ? 'ranges' : 'zones']).toBe(a === 'order-block' ? snapshot.zones.filter((z: any) => z.kind === 'order-block').length : a === 'dealing-range' ? snapshot.ranges.length : snapshot.zones.length);
                counts.events = -1;
                expect(e.diagnosticCounts.events).toBeGreaterThanOrEqual(0);
            }
        }, 30000);
class Port extends EventTarget {
    dispatcher = createBoundedWorkerDispatcher('diagnostic-heavy-v1');
    sent = 0;
    hold = false;
    closed = false;
    postMessage(r: any) { this.sent++; if (!this.hold) {
        const response = structuredClone(this.dispatcher.dispatch(structuredClone(r)));
        queueMicrotask(() => this.dispatchEvent(new MessageEvent('message', { data: response })));
    } }
    terminate() { this.closed = true; this.dispatcher.close(); }
}
test('Diagnostic transport retains timeout, cancellation and payload refusal cleanup', async () => {
    for (const cancel of [false, true]) {
        const p = new Port();
        p.hold = true;
        const c = new BoundedSmcWorkerClient(p, 30, 'bpr', 'diagnostic-heavy-v1');
        const pending = c.request(command('bpr', 2000));
        if (cancel)
            c.terminate();
        await expect(pending).rejects.toThrow();
        c.terminate();
        expect(p.closed).toBe(true);
        expect(c.diagnostics.staging).toBe(false);
    }
    const p = new Port(), c = new BoundedSmcWorkerClient(p, 15000, 'bpr', 'diagnostic-heavy-v1');
    try {
        await expect(c.request(command('bpr', 3264, 'contacts'))).rejects.toThrow();
    }
    finally {
        c.terminate();
        expect(c.diagnostics.staging).toBe(false);
        expect(p.closed).toBe(true);
    }
}, 30000);
import { referenceBpr } from './helpers/bpr-reference';
import { referenceLiquidity } from './helpers/liquidity-reference';
import { referenceDealingRanges } from './helpers/dealing-range-reference';
import { referenceOrderBlocks } from './helpers/order-block-reference';
import { prepareOrderBlocks } from '../src/trading-intelligence/smc/order-block';
import { assertGraphEqual } from '../scripts/helpers/memory-audit';
test('Loaded OHLC prefixes retain independently checked mathematics', () => {
    for (const a of diagnosticHeavyAdapters)
        for (const scenario of ['formations', 'contacts'] as const) {
            const w = diagnosticWorkload(a, 34, scenario);
            for (const n of [7, 17, 34]) {
                const input = { ...w.input, bars: w.input.bars.slice(0, n) }, options = w.command.options;
                const reference = a === 'bpr' ? referenceBpr(input, options) : a === 'liquidity' ? referenceLiquidity(input, options) : a === 'dealing-range' ? referenceDealingRanges(input, options) : referenceOrderBlocks(prepareOrderBlocks(input, options));
                assertGraphEqual(adapters[a].create(input, w.command).snapshot(), reference);
            }
        }
}, 30000);
