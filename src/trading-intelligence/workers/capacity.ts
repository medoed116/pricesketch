import { adapterLimits } from './adapters';
import type { Adapter } from './adapters';
export type WorkerCapacityProfile = 'production' | 'diagnostic-heavy-v1';
export const diagnosticHeavyAdapters = ['bpr', 'liquidity', 'dealing-range', 'order-block'] as const;
export type DiagnosticHeavyAdapter = typeof diagnosticHeavyAdapters[number];
export function workerHistoryCapacity(adapter: Adapter, profile: WorkerCapacityProfile = 'production'): number {
    if (profile === 'production')
        return adapterLimits[adapter].history;
    if (profile !== 'diagnostic-heavy-v1' || !diagnosticHeavyAdapters.includes(adapter as DiagnosticHeavyAdapter))
        throw new Error('LIMIT: diagnostic adapter');
    return 3264;
}
/** Policy принадлежит entrypoint, не данным команды. Production-запросы исключение не включают. */
export function validateCapacityCommand(adapter: Adapter, command: any, profile: WorkerCapacityProfile): void {
    workerHistoryCapacity(adapter, profile);
    if (profile === 'production')
        return;
    if (!['init', 'reset', 'resync', 'dispose', 'pull', 'ack', 'cancel'].includes(command?.kind))
        throw new Error('LIMIT: diagnostic initial-sync only');
    if (['init', 'reset'].includes(command.kind)) {
        const i = command.input;
        if (![2000, 3264].includes(i?.bars?.length) || i.symbol !== 'DIAGNOSTIC-SYNTHETIC' || i.timeframe !== '1m' || i.tickSize !== .1 || !['diagnostic-heavy-v1:ordinary', 'diagnostic-heavy-v1:formations', 'diagnostic-heavy-v1:contacts'].includes(i.version))
            throw new Error('LIMIT: diagnostic synthetic input');
    }
}
