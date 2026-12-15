import type { SmcInput } from '../smc/contracts';
import type { KillZoneProfile } from './kill-zone-profiles';
import { canonicalTimeContext } from './kill-zone-profiles';
import { planKillZoneIntervals, identifier } from './kill-zone-intervals';
import type { KillZonesResult } from './kill-zone-contracts';
export { scheduleKillZoneDay } from './kill-zone-intervals';
export type { KillZonesResult } from './kill-zone-contracts';
export type { KillZoneProfile } from './kill-zone-profiles';
/** Прежний публичный результат: общий interval core без изменения observations/ID. */
export function killZones(input: SmcInput, profile: KillZoneProfile): KillZonesResult {
    const { p, key, prefix, intervals, skipped } = planKillZoneIntervals(input, profile);
    const n = prefix.length, bars = input.bars;
    const result: KillZonesResult = { schema: 'kill-zones-v1', contextId: canonicalTimeContext({ algorithm: 'kill-zones-v1', symbol: input.symbol, timeframe: input.timeframe, version: input.version, tickSize: input.tickSize, profile: p }), profile: p, processedBars: n, asOf: input.asOf, exchangeSession: false, dataCompleteness: 'unknown', instances: [], observations: Array.from({ length: n }, (_, index) => ({ index, confirmedAt: bars[index].closeTime, availableAt: prefix.arrivals[index], time: bars[index].time, closeTime: bars[index].closeTime, matches: [] })), skippedWindows: skipped };
    for (const w of intervals) {
        const first = result.observations[w.lo], instance = { ...identifier(p, key, w.day, p.windows[w.order], w.start, w.end), firstObserved: { index: w.lo, confirmedAt: first.confirmedAt, availableAt: first.availableAt } };
        result.instances.push(instance);
        for (let i = w.lo; i < w.hi; i++) {
            const b = bars[i], contained = b.time >= w.start && b.closeTime <= w.end;
            result.observations[i].matches.push({ instanceId: instance.id, relation: contained ? 'contained' : 'crossing', overlapStart: Math.max(b.time, w.start), overlapEnd: Math.min(b.closeTime, w.end), ohlcEligible: contained });
        }
    }
    // При политических повторах дат first-observed и start могут иметь разные порядки.
    const byId = new Map(result.instances.map((w, i) => [w.id, { w, order: intervals[i].order }]));
    for (const o of result.observations)
        if (o.matches.length > 1)
            o.matches.sort((a, b) => { const x = byId.get(a.instanceId)!, y = byId.get(b.instanceId)!; return x.w.start - y.w.start || x.w.end - y.w.end || x.order - y.order; });
    return result;
}
