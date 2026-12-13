import {validateDiagnosticSelection} from './selection';
import {runAuxiliaryDiagnostics} from './auxiliary';
import { createBoundedWorkerClient } from '../workers/bounded-client';
import { adapterLimits } from '../workers/adapters';
import type { Adapter } from '../workers/adapters';
import { diagnosticWorkload } from './workload';
const all: Adapter[] = ['fvg', 'ifvg', 'bpr', 'displacement', 'pivots', 'structure', 'liquidity', 'dealing-range', 'order-block'];
export async function runMobileDiagnostics(selected: string, count: number, signal: AbortSignal, onRow: (r: unknown) => void,extended=false) {
    validateDiagnosticSelection(selected,count,extended);
    if(selected==='price-action'||selected==='profitunity')return runAuxiliaryDiagnostics(selected,count,signal,onRow);
    for (const adapter of selected === 'all' ? all : [selected as Adapter]) {
        if (signal.aborted)
            break;
        if (count > adapterLimits[adapter].history) {
            onRow({ adapter, count, status: 'refusal', reason: 'unchanged history limit', limit: adapterLimits[adapter].history });
            continue;
        }
        const appendCount=Math.min(11,adapterLimits[adapter].history-count);
        const { input, command } = diagnosticWorkload(adapter, count + appendCount), client = createBoundedWorkerClient(adapter, 15000);
        const abort = () => client.terminate();
        signal.addEventListener('abort', abort, { once: true });
        let heartbeatMaxMs = 0, ticks = 0;
        const heap=()=>{const m=(performance as any).memory;return m?{used:m.usedJSHeapSize,total:m.totalJSHeapSize,limit:m.jsHeapSizeLimit}:null;};
        const measure = async (command: any) => {
            let last = performance.now();
            const timer = setInterval(() => { const now = performance.now(); heartbeatMaxMs = Math.max(heartbeatMaxMs, now - last); last = now; ticks++; }, 4), start = performance.now(),heapBefore=heap();
            try {
                await client.request(command);
                const rttMs=performance.now()-start;await new Promise(r=>setTimeout(r,8));
                return { rttMs, applyMs: client.lastApplyMs,heapBefore,heapAfter:heap() };
            }
            finally {
                clearInterval(timer);
            }
        };
        try {
            const init = await measure({ kind: 'init', input: { ...input, bars: input.bars.slice(0, count) }, ...command }), initial = { ...client.lastSync };
            const append1 = appendCount?await measure({ kind: 'append', bars: input.bars.slice(count, count + 1), asOf: input.asOf }):{status:'skip',reason:'history limit reached'};
            const append10 = appendCount>1?await measure({ kind: 'append', bars: input.bars.slice(count + 1), asOf: input.asOf }):{status:'skip',reason:'history limit reached'};
            const resync = await measure({ kind: 'resync' });
            await client.request({ kind: 'dispose' });
            onRow({ adapter, count, status: 'ok', init, initial, append1, append10, resync,appendCount, heartbeatMaxMs:ticks?heartbeatMaxMs:null, ticks, cleanup: client.diagnostics, memoryNote: 'Worker RAM unavailable; no mobile certification' });
        }
        catch (e) {
            onRow({ adapter, count, status: signal.aborted ? 'cancelled' : /limit|budget|лимит|бюджет/i.test(String(e)) ? 'refusal' : 'error', reason: String(e) });
        }
        finally {
            signal.removeEventListener('abort', abort);
            client.terminate();
        }
        await new Promise(r => setTimeout(r, 0));
    }
}
