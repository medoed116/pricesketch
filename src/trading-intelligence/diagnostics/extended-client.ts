import { BoundedSmcWorkerClient } from '../workers/bounded-client';
import { diagnosticHeavyAdapters } from '../workers/capacity';
import type { DiagnosticHeavyAdapter } from '../workers/capacity';
/** Телеметрия отделена от строгих envelopes bounded-v1. */
class DiagnosticPort extends EventTarget {
    readonly worker: Worker;
    telemetry?: {
        counts: Record<string, number>;
        engineMs: number;
    };
    private expected?: any;
    constructor(readonly adapter: DiagnosticHeavyAdapter, extended: boolean) {
        super();
        this.worker = extended ? new Worker(new URL('./extended.worker.ts', import.meta.url), { type: 'module' }) : new Worker(new URL('./baseline.worker.ts', import.meta.url), { type: 'module' });
        this.worker.addEventListener('message', this.message);
        this.worker.addEventListener('error', this.error);
        this.worker.addEventListener('messageerror', this.error);
    }
    private error = () => this.dispatchEvent(new Event('error'));
    private message = (event: MessageEvent) => {
        const r = event.data;
        if (r?.kind === 'diagnostic-counts-v1') {
            if (!this.expected || r.adapter !== this.adapter || r.engineId !== this.expected.engineId || r.epoch !== this.expected.epoch || r.requestId !== this.expected.requestId || !r.counts || Array.isArray(r.counts) || Object.keys(r.counts).length > 8 || Object.values(r.counts).some(v => !Number.isSafeInteger(v) || Number(v) < 0) || !Number.isFinite(r.engineMs) || r.engineMs < 0) {
                this.error();
                return;
            }
            this.telemetry = { counts: { ...r.counts }, engineMs: r.engineMs };
            return;
        }
        this.dispatchEvent(new MessageEvent('message', { data: r }));
    };
    postMessage(request: any) { this.expected = { engineId: request.engineId, epoch: request.epoch, requestId: request.requestId }; this.worker.postMessage(request); }
    terminate() { this.worker.removeEventListener('message', this.message); this.worker.removeEventListener('error', this.error); this.worker.removeEventListener('messageerror', this.error); this.worker.terminate(); this.expected = undefined; }
}
export function createDiagnosticClient(adapter: DiagnosticHeavyAdapter, extended: boolean) {
    if (!diagnosticHeavyAdapters.includes(adapter))
        throw new Error('Invalid diagnostic adapter');
    const port = new DiagnosticPort(adapter, extended), client = new BoundedSmcWorkerClient(port, 15000, adapter, extended ? 'diagnostic-heavy-v1' : 'production');
    return { client, telemetry: () => port.telemetry };
}
