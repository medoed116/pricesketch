/** Ресурсный контракт только независимого time engine; production Worker/SMC budgets не меняются. */
export const killZoneResourceLimits = Object.freeze({ inputBars: 100000, scheduleWindows: 100000, instances: 50000, matches: 250000, identityUtf16: 32 * 1024 * 1024, estimatedHeapBytes: 128 * 1024 * 1024, estimatedJsonBytes: 256 * 1024 * 1024, partsCache: 8192, boundaryCache: 512 });
export function killZoneLimit(ok: boolean, reason: string): void {
    if (!ok)
        throw new RangeError('KILL_ZONE_RESOURCE_LIMIT: ' + reason);
}
