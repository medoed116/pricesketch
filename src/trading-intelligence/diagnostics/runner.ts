import {chartHistoryCapacity} from '../workers/chart-capacity';
import { createSmcChartWorkerClient, SmcChartWorkerClient } from '../workers/chart-client';
import type { ChartMetrics } from '../workers/chart-protocol';
import { validateDiagnosticSelection } from './selection';
import { runAuxiliaryDiagnostics } from './auxiliary';
import { createBoundedWorkerClient } from '../workers/bounded-client';
import { adapterLimits } from '../workers/adapters';
import type { Adapter } from '../workers/adapters';
import { createDiagnosticClient } from './extended-client';
import { diagnosticHeavyAdapters, type DiagnosticHeavyAdapter } from '../workers/capacity';
import { diagnosticScenarios, verifiedDiagnosticLoad, type DiagnosticScenario } from './stress-workload';
import { diagnosticWorkload } from './workload';
const all: Adapter[] = ['fvg', 'ifvg', 'bpr', 'displacement', 'pivots', 'structure', 'liquidity', 'dealing-range', 'order-block'];
export async function runMobileDiagnostics(selected: string, count: number, signal: AbortSignal, onRow: (r: unknown) => void, extended = false, scenario: DiagnosticScenario = 'ordinary', transport: 'bounded-v1' | 'smc-chart-v1' = 'bounded-v1') {
    validateDiagnosticSelection(selected, count, extended);
    if (!['bounded-v1', 'smc-chart-v1'].includes(transport))
        throw new Error('Invalid diagnostic transport');
    if (!diagnosticScenarios.includes(scenario) || scenario !== 'ordinary' && !diagnosticHeavyAdapters.includes(selected as DiagnosticHeavyAdapter))
        throw new Error('Invalid diagnostic scenario');
    if (selected === 'price-action' || selected === 'profitunity')
        return runAuxiliaryDiagnostics(selected, count, signal, onRow);
    for (const adapter of selected === 'all' ? all : [selected as Adapter]) {
        if (signal.aborted)
            break;
        const productionLimit=transport==='smc-chart-v1'?chartHistoryCapacity(adapter):adapterLimits[adapter].history;
        const heavy = diagnosticHeavyAdapters.includes(adapter as DiagnosticHeavyAdapter), expanded = heavy && [2000, 3264].includes(count);
        if (count > productionLimit && !expanded) {
            onRow({ adapter, count, status: 'refusal', reason: 'unchanged history limit', limit: productionLimit });
            continue;
        }
        const appendCount = expanded ? 0 : Math.min(11, productionLimit - count);
        const { input, command } = diagnosticWorkload(adapter, count + appendCount, scenario);
        if (expanded)
            input.version = `diagnostic-heavy-v1:${scenario}`;
        const diagnostic = transport === 'bounded-v1' && heavy ? createDiagnosticClient(adapter as DiagnosticHeavyAdapter, expanded) : undefined, client = transport === 'smc-chart-v1' ? (expanded ? new SmcChartWorkerClient(new Worker(new URL('./chart-extended.worker.ts', import.meta.url), { type: 'module' }), adapter, 15000, 'diagnostic-heavy-v1') : createSmcChartWorkerClient(adapter)) : diagnostic?.client ?? createBoundedWorkerClient(adapter, 15000);
        let projection: ChartMetrics | undefined, totalProjectionBytes = 0, totalTransferJsonBytes = 0;
        let row: any;
        const abort = () => client.terminate();
        signal.addEventListener('abort', abort, { once: true });
        const started = performance.now();
        let heartbeatMaxMs = 0, ticks = 0;
        const heap = () => { const m = (performance as any).memory; return m ? { used: m.usedJSHeapSize, total: m.totalJSHeapSize, limit: m.jsHeapSizeLimit } : null; };
        const measure = async (command: any) => {
            let last = performance.now();
            const timer = setInterval(() => { const now = performance.now(); heartbeatMaxMs = Math.max(heartbeatMaxMs, now - last); last = now; ticks++; }, 4), start = performance.now(), heapBefore = heap();
            try {
                await client.request(command);
                if (client instanceof SmcChartWorkerClient && client.lastMetrics) {
                    projection ??= structuredClone(client.lastMetrics);
                    totalProjectionBytes += client.lastMetrics.utf8JsonBytes;
                    totalTransferJsonBytes += client.lastTransferJsonBytes;
                }
                const rttMs = performance.now() - start;
                await new Promise(r => setTimeout(r, 8));
                return { rttMs, transferJsonBytes: client instanceof SmcChartWorkerClient ? client.lastTransferJsonBytes : undefined, applyMs: client.lastApplyMs, heapBefore, heapAfter: heap() };
            }
            finally {
                clearInterval(timer);
            }
        };
        try {
            const init = await measure({ kind: 'init', input: { ...input, bars: input.bars.slice(0, count) }, ...command }), initial = { ...client.lastSync };
            const append1 = appendCount ? await measure({ kind: 'append', bars: input.bars.slice(count, count + 1), asOf: input.asOf }) : { status: 'skip', reason: 'history limit reached' };
            const append10 = appendCount > 1 ? await measure({ kind: 'append', bars: input.bars.slice(count + 1), asOf: input.asOf }) : { status: 'skip', reason: 'history limit reached' };
            const resync = await measure({ kind: 'resync' });
            await client.request({ kind: 'dispose' });
            row = { adapter, count, status: 'ok', init, initial, append1, append10, resync, appendCount, heartbeatMaxMs: ticks ? heartbeatMaxMs : null, ticks, cleanup: client.diagnostics, memoryNote: 'Worker RAM unavailable; no mobile certification' };
        }
        catch (e) {
            row = { adapter, count, status: signal.aborted ? 'cancelled' : /limit|budget|лимит|бюджет/i.test(String(e)) ? 'refusal' : 'error', reason: String(e) };
        }
        finally {
            signal.removeEventListener('abort', abort);
            client.terminate();
            const telemetry = diagnostic?.telemetry() ?? (projection ? { counts: projection.counts, engineMs: projection.calculationMs } : undefined);
            const load = heavy ? verifiedDiagnosticLoad(adapter as DiagnosticHeavyAdapter, count, scenario, telemetry?.counts) : undefined;
            if (row?.status === 'ok' && load?.loadVerified === false)
                row.status = 'invalid-workload';
            onRow({ ...row, transport, projection, totalTransferJsonBytes: transport === 'smc-chart-v1' ? totalTransferJsonBytes : undefined, totalProjectionBytes: transport === 'smc-chart-v1' ? totalProjectionBytes : undefined, elapsedMs: performance.now() - started, heartbeatMaxMs: ticks ? heartbeatMaxMs : null, ticks, scenario, rawHistoryLimit:adapterLimits[adapter].history,productionHistoryLimit:productionLimit, diagnosticHistoryLimit: expanded ? 3264 : productionLimit, counts: telemetry?.counts ?? null, engineMs: telemetry?.engineMs ?? null, ...load, cleanup: client.diagnostics });
        }
        await new Promise(r => setTimeout(r, 0));
    }
}
