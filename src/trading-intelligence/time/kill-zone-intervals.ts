import { validateInput, closedPrefix } from '../smc/contracts';
import type { SmcInput } from '../smc/contracts';
import { normalizeKillZoneProfile, canonicalTimeContext } from './kill-zone-profiles';
import type { KillZoneProfile, NormalizedKillZoneProfile } from './kill-zone-profiles';
import { ZonedClock, civilWeekday, clockMinutes, civilUnix, parseCivilDate } from './zoned-clock';
import { killZoneResourceLimits as limits, killZoneLimit } from './kill-zone-limits';
import type { ScheduledKillZone, KillZoneSkippedWindow } from './kill-zone-contracts';
export type { KillZoneProfile } from './kill-zone-profiles';
const daySeconds = 86400, minDay = civilUnix(parseCivilDate('0002-01-01')) / daySeconds, maxDay = civilUnix(parseCivilDate('9998-12-31')) / daySeconds;
const dayText = (day: number) => new Date(day * daySeconds * 1000).toISOString().slice(0, 10);
export function identifier(p: NormalizedKillZoneProfile, key: string, day: string, w: NormalizedKillZoneProfile['windows'][number], start: number, end: number): ScheduledKillZone { return { id: `kill-zone/v1/${key}/${day}/${JSON.stringify(w.id)}/${start}/${end}`, windowId: w.id, anchorDate: day, start, end, profileId: p.id, profileVersion: p.version, timeZone: p.timeZone }; }
export function scheduleKillZoneDay(profile: KillZoneProfile, day: string): {
    windows: ScheduledKillZone[];
    skipped: KillZoneSkippedWindow[];
} {
    parseCivilDate(day);
    const p = normalizeKillZoneProfile(profile), clock = new ZonedClock(p.timeZone), key = canonicalTimeContext(p), windows: ScheduledKillZone[] = [], skipped: KillZoneSkippedWindow[] = [];
    for (const w of p.windows) {
        if (!w.weekdays.includes(civilWeekday(day)))
            continue;
        const endDay = clockMinutes(w.end) < clockMinutes(w.start) ? dayText(civilUnix(parseCivilDate(day)) / daySeconds + 1) : day;
        const choose = (date: string, time: string) => {
            const c = clock.inspectBoundary(date, time).valid;
            if (!c.length) {
                if (p.nonexistent === 'skip')
                    return undefined;
                throw new RangeError('Nonexistent local time');
            }
            if (c.length > 1 && p.ambiguous === 'reject')
                throw new RangeError('Ambiguous local time');
            return p.ambiguous === 'later' ? c.at(-1)! : c[0];
        };
        const start = choose(day, w.start), end = choose(endDay, w.end);
        if (start === undefined || end === undefined) {
            skipped.push({ windowId: w.id, anchorDate: day, reason: 'nonexistent-local-boundary' });
            continue;
        }
        if (end <= start)
            throw new RangeError('Non-positive resolved window');
        windows.push(identifier(p, key, day, w, start, end));
    }
    return { windows, skipped };
}
export interface KillZoneInterval {
    day: string;
    order: number;
    start: number;
    end: number;
    lo: number;
    hi: number;
    idLength: number;
    jsonIdBytes: number;
}
/** Preflight выполняется до выделения output graph; численные timestamps не округляются в результате. */
export function planKillZoneIntervals(input: SmcInput, profile: KillZoneProfile) {
    killZoneLimit(Array.isArray(input?.bars) && input.bars.length <= limits.inputBars, 'input bars');
    for (const s of [input.symbol, input.timeframe, input.version])
        killZoneLimit(typeof s === 'string' && s.length <= 16384, 'context text');
    validateInput(input);
    for (let i = 0; i < input.bars.length; i++) {
        if (!Object.hasOwn(input.bars, i))
            throw new RangeError('Dense bars with millisecond timestamps required');
        for (const t of [input.bars[i].time, input.bars[i].closeTime]) {
            const ms = Math.round(t * 1000);
            if (!Number.isSafeInteger(ms) || ms / 1000 !== t)
                throw new RangeError('Dense bars with millisecond timestamps required');
        }
    }
    const p = normalizeKillZoneProfile(profile), prefix = closedPrefix(input), key = canonicalTimeContext(p), clock = new ZonedClock(p.timeZone), bars = input.bars, n = prefix.length;
    // UTC calendar ranges, не биржевые D-периоды. ±24h охватывает IANA offsets, ещё день — overnight.
    const ranges: {
        lo: number;
        hi: number;
    }[] = [];
    let scheduleDays = 0;
    for (let i = 0; i < n; i++) {
        const b = bars[i], first = Math.floor(Math.round(b.time * 1000) / (daySeconds * 1000)) - 2, last = Math.floor((Math.round(b.closeTime * 1000) - 1) / (daySeconds * 1000)) + 1;
        if (last < minDay - 1 || first > maxDay + 1)
            throw new RangeError('Unsupported calendar range');
        const lo = Math.max(minDay - 1, first), hi = Math.min(maxDay + 1, last), previous = ranges.at(-1);
        if (previous && lo <= previous.hi + 1) {
            if (hi > previous.hi) {
                scheduleDays += hi - previous.hi;
                previous.hi = hi;
            }
        }
        else {
            ranges.push({ lo, hi });
            scheduleDays += hi - lo + 1;
        }
        killZoneLimit(scheduleDays * p.windows.length <= limits.scheduleWindows, 'schedule windows');
    }
    const intervals: KillZoneInterval[] = [], skipped: {
        index: number;
        order: number;
        value: KillZoneSkippedWindow;
    }[] = [];
    const metadataChars = input.symbol.length + input.timeframe.length + input.version.length;
    let matches = 0, idChars = 0, jsonEstimate = n * 512 + key.length * 12 + metadataChars * 12 + 4096, heapEstimate = n * 256 + key.length * 4 + metadataChars * 12 + 4096;
    const encoder = new TextEncoder(), keyJsonLength = encoder.encode(JSON.stringify(key)).length - 2;
    function intersect(start: number, end: number): {
        lo: number;
        hi: number;
    } | undefined {
        if (end <= start)
            return;
        let l = 0, r = n;
        while (l < r) {
            const m = (l + r) >>> 1;
            if (bars[m].closeTime <= start)
                l = m + 1;
            else
                r = m;
        }
        const lo = l;
        l = 0;
        r = n;
        while (l < r) {
            const m = (l + r) >>> 1;
            if (bars[m].time < end)
                l = m + 1;
            else
                r = m;
        }
        return lo < l ? { lo, hi: l } : undefined;
    }
    for (const range of ranges)
        for (let dayNumber = range.lo; dayNumber <= range.hi; dayNumber++) {
            const day = dayText(dayNumber), weekday = new Date(dayNumber * daySeconds * 1000).getUTCDay();
            for (let order = 0; order < p.windows.length; order++) {
                const w = p.windows[order];
                if (!w.weekdays.includes(weekday))
                    continue;
                const overnight = clockMinutes(w.end) < clockMinutes(w.start);
                const endDay = overnight ? dayText(dayNumber + 1) : day;
                const a = clock.inspectBoundary(day, w.start), b = clock.inspectBoundary(endDay, w.end), missing = !a.valid.length || !b.valid.length;
                let relevant: {
                    lo: number;
                    hi: number;
                } | undefined;
                if (missing) {
                    const starts = a.valid.length ? a.valid : a.projected, ends = b.valid.length ? b.valid : b.projected;
                    relevant = intersect(starts[0], ends.at(-1)!);
                }
                else if (p.ambiguous === 'reject') {
                    const early = intersect(a.valid[0], b.valid[0]), late = intersect(a.valid.at(-1)!, b.valid.at(-1)!);
                    relevant = early && late ? (early.lo <= late.lo ? early : late) : early ?? late;
                }
                else
                    relevant = intersect(p.ambiguous === 'later' ? a.valid.at(-1)! : a.valid[0], p.ambiguous === 'later' ? b.valid.at(-1)! : b.valid[0]);
                if (!relevant)
                    continue;
                if (dayNumber < minDay || dayNumber > maxDay)
                    throw new RangeError('Relevant anchor outside supported Gregorian range');
                if (missing) {
                    if (p.nonexistent === 'reject')
                        throw new RangeError(`Nonexistent local time: ${day} ${w.id} ${p.timeZone}`);
                    heapEstimate += 512;
                    jsonEstimate += 1024;
                    killZoneLimit(heapEstimate <= limits.estimatedHeapBytes, 'estimated heap bytes');
                    killZoneLimit(jsonEstimate <= limits.estimatedJsonBytes, 'estimated JSON bytes');
                    skipped.push({ index: relevant.lo, order, value: { windowId: w.id, anchorDate: day, reason: 'nonexistent-local-boundary' } });
                    continue;
                }
                if (p.ambiguous === 'reject' && (a.valid.length > 1 || b.valid.length > 1))
                    throw new RangeError(`Ambiguous local time: ${day} ${w.id} ${p.timeZone}`);
                const start = p.ambiguous === 'later' ? a.valid.at(-1)! : a.valid[0], end = p.ambiguous === 'later' ? b.valid.at(-1)! : b.valid[0];
                const span = intersect(start, end);
                if (!span)
                    continue;
                const suffix = `/${day}/${JSON.stringify(w.id)}/${start}/${end}`, idLength = 'kill-zone/v1/'.length + key.length + suffix.length, jsonIdBytes = 2 + 'kill-zone/v1/'.length + keyJsonLength + encoder.encode(JSON.stringify(suffix)).length - 2;
                matches += span.hi - span.lo;
                idChars += idLength;
                jsonEstimate += 2048 + jsonIdBytes + (256 + jsonIdBytes) * (span.hi - span.lo);
                heapEstimate += 512 + idLength * 2 + 128 * (span.hi - span.lo);
                killZoneLimit(intervals.length + 1 <= limits.instances, 'instances');
                killZoneLimit(matches <= limits.matches, 'matches');
                killZoneLimit(idChars <= limits.identityUtf16, 'identifier characters');
                killZoneLimit(jsonEstimate <= limits.estimatedJsonBytes, 'estimated JSON bytes');
                killZoneLimit(heapEstimate <= limits.estimatedHeapBytes, 'estimated heap bytes');
                intervals.push({ day, order, start, end, ...span, idLength, jsonIdBytes });
            }
        }
    intervals.sort((a, b) => a.lo - b.lo || a.start - b.start || a.end - b.end || a.order - b.order);
    skipped.sort((a, b) => a.index - b.index || (a.value.anchorDate < b.value.anchorDate ? -1 : a.value.anchorDate > b.value.anchorDate ? 1 : 0) || a.order - b.order);
    return { p, key, prefix, intervals, skipped: skipped.map(s => s.value) };
}
