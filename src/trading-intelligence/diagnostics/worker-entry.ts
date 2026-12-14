import { createBoundedWorkerDispatcher } from '../workers/bounded-dispatcher';
import type { WorkerCapacityProfile } from '../workers/capacity';
export function startDiagnosticWorker(profile: WorkerCapacityProfile) {
    let counts: Record<string, number> | undefined, engineMs = 0, start = 0;
    const dispatcher = createBoundedWorkerDispatcher(profile, engine => { counts = engine.diagnosticCounts; engineMs = performance.now() - start; });
    self.onmessage = e => {
        counts = undefined;
        start = performance.now();
        const response = dispatcher.dispatch(e.data);
        if (counts)
            self.postMessage({ kind: 'diagnostic-counts-v1', adapter: e.data.adapter, engineId: e.data.engineId, epoch: e.data.epoch, requestId: e.data.requestId, counts, engineMs });
        self.postMessage(response);
    };
}
