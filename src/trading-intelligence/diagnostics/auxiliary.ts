import { priceActionLimits, preflightPriceAction } from '../price-action/transport';
import { profitunityLimits, preflightProfitunity } from '../profitunity/transport';
import { diagnosticWorkload } from './workload';
/** Отдельная синтетическая batch-проверка PA/PF; append API у них отсутствует. */
export async function runAuxiliaryDiagnostics(adapter: 'price-action' | 'profitunity', count: number, signal: AbortSignal, onRow: (row: unknown) => void) {
    const limit = adapter === 'price-action' ? priceActionLimits : profitunityLimits;
    if (count > limit.bars) {
        onRow({ adapter, count, status: 'refusal', limit: limit.bars, reason: 'unchanged history limit; no generation or Worker' });
        return;
    }
    if (signal.aborted)
        return;
    const { input } = diagnosticWorkload('fvg', count);
    const jobs = adapter === 'price-action' ? [{ kind: 'inside', options: {}, direction: 'all' }] : [{ family: 'ao', options: { features: ['ao'], profile: 'ntd1998' }, observations: true }];
    if (adapter === 'price-action')
        preflightPriceAction(input, jobs as any);
    else
        preflightProfitunity(input, jobs as any);
    let worker: Worker | undefined, timer: ReturnType<typeof setTimeout> | undefined, heartbeat: ReturnType<typeof setInterval> | undefined;
    let ticks = 0, heartbeatMaxMs = 0, last = performance.now();
    const begin = performance.now();
    let abort = () => { };
    try {
        const response: any = await new Promise((resolve, reject) => {
            worker = adapter === 'price-action' ? new Worker(new URL('../price-action/worker.ts', import.meta.url), { type: 'module' }) : new Worker(new URL('../profitunity/worker.ts', import.meta.url), { type: 'module' });
            abort = () => reject(new Error('cancelled'));
            signal.addEventListener('abort', abort, { once: true });
            if (signal.aborted) {
                abort();
                return;
            }
            timer = setTimeout(() => reject(new Error('timeout')), limit.timeoutMs);
            heartbeat = setInterval(() => { const now = performance.now(); heartbeatMaxMs = Math.max(heartbeatMaxMs, now - last); last = now; ticks++; }, 4);
            worker.onmessage = e => resolve(e.data);
            worker.onerror = () => reject(new Error('Worker error'));
            worker.onmessageerror = () => reject(new Error('messageerror'));
            worker.postMessage({ requestId: 1, input, jobs });
        });
        const rttMs = performance.now() - begin;
        await new Promise(r => setTimeout(r, 8));
        if (!response || response.requestId !== 1 || typeof response.ok !== 'boolean')
            throw new Error('Invalid diagnostic response');
        if (!response.ok)
            throw new Error(response.error);
        onRow({ adapter, count, status: 'ok', mode: 'batch', workload:adapter==='price-action'?'Inside Bar, one pattern':'NTD1998 AO, one family with observations', rttMs, heartbeatMaxMs: ticks ? heartbeatMaxMs : null, ticks, signals: response.signals?.length ?? response.entries?.reduce((sum: number, e: any) => sum + e.signals.length, 0), memoryNote: 'Worker RAM unavailable; not mobile certification' });
    }
    catch (error) {
        onRow({ adapter, count, status: signal.aborted ? 'cancelled' : /limit|budget|лимит|бюджет/i.test(String(error)) ? 'refusal' : 'error', reason: String(error) });
    }
    finally {
        signal.removeEventListener('abort', abort);
        if (timer)
            clearTimeout(timer);
        if (heartbeat)
            clearInterval(heartbeat);
        if (worker) {
            worker.onmessage = worker.onerror = worker.onmessageerror = null;
            worker.terminate();
        }
    }
}
