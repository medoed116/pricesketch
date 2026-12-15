import { validateInput, closedPrefix } from '../../../src/trading-intelligence/smc/contracts';
import type { SmcInput } from '../../../src/trading-intelligence/smc/contracts';
import { normalizeKillZoneProfile, canonicalTimeContext } from './kill-zone-profiles';
import type { KillZoneProfile, NormalizedKillZoneProfile } from './kill-zone-profiles';
import { ZonedClock, shiftCivilDate, civilWeekday, clockMinutes } from './zoned-clock';
import type { ScheduledKillZone, KillZonesResult, KillZoneSkippedWindow } from './kill-zone-contracts';
export type { KillZonesResult } from './kill-zone-contracts';
export type { KillZoneProfile } from './kill-zone-profiles';
/** Расписание не зависит от наличия рыночных данных и не подтверждает полноту сессии. */
export function scheduleKillZoneDay(profile: KillZoneProfile, day: string): {
    windows: ScheduledKillZone[];
    skipped: KillZoneSkippedWindow[];
} {
    const p = normalizeKillZoneProfile(profile);
    return schedule(p, new ZonedClock(p.timeZone), day, canonicalTimeContext(p));
}
function schedule(p: NormalizedKillZoneProfile, clock: ZonedClock, day: string, key: string, overnightOnly = false) {
    const windows: ScheduledKillZone[] = [], skipped: KillZoneSkippedWindow[] = [];
    for (const w of p.windows) {
        if (overnightOnly && clockMinutes(w.end) >= clockMinutes(w.start))
            continue;
        if (!w.weekdays.includes(civilWeekday(day)))
            continue;
        const endDay = clockMinutes(w.end) < clockMinutes(w.start) ? shiftCivilDate(day, 1) : day;
        const start = clock.resolve(day, w.start, p.ambiguous, p.nonexistent), end = clock.resolve(endDay, w.end, p.ambiguous, p.nonexistent);
        if (start === undefined || end === undefined) {
            skipped.push({ windowId: w.id, anchorDate: day, reason: 'nonexistent-local-boundary' });
            continue;
        }
        if (end <= start)
            throw new RangeError('Non-positive resolved window');
        windows.push({ id: `kill-zone/v1/${key}/${day}/${JSON.stringify(w.id)}/${start}/${end}`, windowId: w.id, anchorDate: day, start, end, profileId: p.id, profileVersion: p.version, timeZone: p.timeZone });
    }
    return { windows, skipped };
}
/** Полные известные бары; crossing свечи не используются для экстремумов окна. */
export function killZones(input: SmcInput, profile: KillZoneProfile): KillZonesResult {
    validateInput(input);
    for (let i = 0; i < input.bars.length; i++) {
        if (!Object.hasOwn(input.bars, i) || ![input.bars[i].time, input.bars[i].closeTime].every(t => Number.isSafeInteger(t * 1000)))
            throw new RangeError('Dense bars with millisecond timestamps required');
    }
    const p = normalizeKillZoneProfile(profile), key = canonicalTimeContext(p), clock = new ZonedClock(p.timeZone), prefix = closedPrefix(input);
    const result: KillZonesResult = { schema: 'kill-zones-v1', contextId: canonicalTimeContext({ algorithm: 'kill-zones-v1', symbol: input.symbol, timeframe: input.timeframe, version: input.version, tickSize: input.tickSize, profile: p }), profile: p, processedBars: prefix.length, asOf: input.asOf, exchangeSession: false, dataCompleteness: 'unknown', instances: [], observations: [], skippedWindows: [] };
    const order = new Map(p.windows.map((w, i) => [w.id, i]));
    const cache = new Map<string, ReturnType<typeof schedule>>(), skippedKeys = new Set<string>(), instances = new Map<string, number>();
    const get = (day: string, overnightOnly: boolean) => {
        const cacheKey = day + '/' + overnightOnly;
        let s = cache.get(cacheKey);
        if (!s) {
            s = schedule(p, clock, day, key, overnightOnly);
            cache.set(cacheKey, s);
            for (const item of s.skipped) {
                const k = day + '/' + item.windowId;
                if (!skippedKeys.has(k)) {
                    skippedKeys.add(k);
                    result.skippedWindows.push(item);
                }
            }
        }
        return s;
    };
    for (let index = 0; index < prefix.length; index++) {
        const b = input.bars[index], at = { index, confirmedAt: b.closeTime, availableAt: prefix.arrivals[index] }, windows: ScheduledKillZone[] = [], first = clock.day(b.time), last = clock.day(Math.max(b.time, b.closeTime - .001));
        for (let day = shiftCivilDate(first, -1); day <= last; day = shiftCivilDate(day, 1))
            for (const w of get(day, day < first).windows)
                if (b.time < w.end && b.closeTime > w.start)
                    windows.push(w);
        windows.sort((a, b) => a.start - b.start || a.end - b.end || order.get(a.windowId)! - order.get(b.windowId)!);
        const matches = windows.map(w => {
            if (!instances.has(w.id)) {
                instances.set(w.id, result.instances.length);
                result.instances.push({ ...w, firstObserved: { ...at } });
            }
            const contained = b.time >= w.start && b.closeTime <= w.end;
            return { instanceId: w.id, relation: contained ? 'contained' as const : 'crossing' as const, overlapStart: Math.max(b.time, w.start), overlapEnd: Math.min(b.closeTime, w.end), ohlcEligible: contained };
        });
        result.observations.push({ ...at, time: b.time, closeTime: b.closeTime, matches });
    }
    return result;
}
