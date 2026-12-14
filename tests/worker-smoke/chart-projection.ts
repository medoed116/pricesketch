import { createSmcChartWorkerClient } from '../../src/trading-intelligence/workers/chart-client';
import { allAdapters, workload } from '../../scripts/helpers/memory-workloads';
import { adapters } from '../../src/trading-intelligence/workers/adapters';
import { frozenSmcShapes } from '../helpers/smc-view-frozen';
import { assertGraphEqual } from '../../scripts/helpers/memory-audit';
const result = document.querySelector('#result')!;
(async () => {
    const rows = [];
    for (const a of allAdapters) {
        const w = workload(a, 70, a === 'order-block' ? 'formation' : 'sticky'), client = createSmcChartWorkerClient(a);
        try {
            const input = { ...w.input, bars: w.input.bars.slice(0, 35) };
            await client.request({ kind: 'init', input, ...w.command } as any);
            const previous = client.shapes();
            for (const n of [35, 36, 46, 70]) {
                if (n > 35)
                    await client.request({ kind: 'updateSnapshot', input: { ...w.input, bars: w.input.bars.slice(0, n) } });
                const part = { ...w.input, bars: w.input.bars.slice(0, n) }, engine = adapters[a].create(part, w.command as any), bars = [...part.bars, { ...part.bars.at(-1)!, time: part.bars.at(-1)!.closeTime }];
                assertGraphEqual(client.shapes(), frozenSmcShapes(a, engine.snapshot(), bars));
            }
            await client.request({ kind: 'reset', input, ...w.command } as any);
            assertGraphEqual(client.shapes(), previous);
            await client.request({ kind: 'resync' });
            assertGraphEqual(client.shapes(), previous);
            rows.push({ adapter: a, shapes: previous.length, bytes: client.lastMetrics?.utf8JsonBytes, status: 'ok' });
            await client.request({ kind: 'dispose' });
            if (Object.values(client.diagnostics).some(Boolean))
                throw Error('cleanup');
        }
        finally {
            client.terminate();
        }
    }
    result.textContent = JSON.stringify({ status: 'ok', realBrowser: true, rows });
})().catch(e => { result.textContent = JSON.stringify({ status: 'error', error: String(e) }); });
