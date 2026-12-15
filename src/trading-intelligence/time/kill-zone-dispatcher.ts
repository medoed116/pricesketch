import { projectKillZones } from './kill-zone-projection';
import type { KillZoneRequest, KillZoneResponse } from './kill-zone-worker';
/** Stateless dispatcher: кеши ядра принадлежат одному запросу, без retained history. */
export function dispatchKillZoneRequest(request: KillZoneRequest): KillZoneResponse {
    const requestId = Number.isSafeInteger(request?.requestId) ? request.requestId : -1;
    try {
        if (!request || request.protocol !== 'kill-zone-chart-v1' || requestId < 1 || Object.keys(request).some(k => !['protocol', 'requestId', 'input', 'profile'].includes(k)))
            throw new Error('Invalid Kill Zones request');
        const start = performance.now(), payload = projectKillZones(request.input, request.profile);
        return { protocol: 'kill-zone-chart-v1', requestId, ok: true, payload, calculationMs: performance.now() - start };
    }
    catch (e) {
        return { protocol: 'kill-zone-chart-v1', requestId, ok: false, error: String(e).slice(0, 1024) };
    }
}
