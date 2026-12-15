import { test, expect } from 'bun:test';
import { killZones, scheduleKillZoneDay } from '../src/trading-intelligence/time/kill-zones';
import { ZonedClock, shiftCivilDate } from '../src/trading-intelligence/time/zoned-clock';
import { killZoneResourceLimits } from '../src/trading-intelligence/time/kill-zone-limits';
import { killZones as original, scheduleKillZoneDay as originalSchedule } from './helpers/kill-zones-08d2/kill-zones';
import { ZonedClock as OriginalClock, shiftCivilDate as originalShift } from './helpers/kill-zones-08d2/zoned-clock';
import { custom, input, utc, clocks } from './fixtures/kill-zones/manual';
import type { KillZoneProfile } from '../src/trading-intelligence/time/kill-zone-profiles';
function sameOrError(fn: () => unknown) {
    try {
        return { value: fn() };
    }
    catch (e) {
        return { error: (e as Error).name };
    }
}
const gap = custom([{ id: 'gap', label: 'gap', start: '02:30', end: '03:30' }]), fold = custom([{ id: 'fold', label: 'fold', start: '01:30', end: '01:45' }]);
test('Confirmed: irrelevant gap/fold and previous overnight no longer reject unrelated bars', () => {
    for (const [p, rows] of [[gap, [['2026-03-08T16:00:00Z', '2026-03-08T17:00:00Z']]], [fold, [['2026-11-01T17:00:00Z', '2026-11-01T18:00:00Z']]], [custom([{ id: 'old', label: 'old', start: '02:30', end: '01:00' }]), [['2026-03-09T16:00:00Z', '2026-03-09T17:00:00Z']]]] as const) {
        const i = input(rows);
        expect(() => original(i, p)).toThrow();
        const r = killZones(i, p);
        expect(r.instances.length).toBe(p.windows[0].id === 'old' ? 1 : 0);
    }
    // Между двумя копиями folded окна нет выдуманного длинного интервала.
    const between = input([['2026-11-01T06:00:00Z', '2026-11-01T06:10:00Z']]);
    expect(killZones(between, fold).instances).toEqual([]);
});
test('Not a defect: relevant reject policies still reject; chosen fold gives exact manual intervals', () => {
    expect(() => killZones(input([['2026-03-08T06:45:00Z', '2026-03-08T07:15:00Z']]), gap)).toThrow('Nonexistent');
    const i = input([['2026-11-01T05:30:00Z', '2026-11-01T05:45:00Z']]);
    expect(() => killZones(i, fold)).toThrow('Ambiguous');
    const early = killZones(i, { ...fold, ambiguous: 'earlier' }).instances[0];
    expect([early.start, early.end]).toEqual([utc('2026-11-01T05:30:00Z'), utc('2026-11-01T05:45:00Z')]);
    expect(killZones(i, { ...fold, ambiguous: 'later' }).instances).toEqual([]);
    expect(() => scheduleKillZoneDay(gap, '2026-03-08')).toThrow('Nonexistent');
    expect(() => scheduleKillZoneDay(fold, '2026-11-01')).toThrow('Ambiguous');
});
test('Confirmed: skippedWindows is relevant, append-stable and deduplicated at every prefix', () => {
    const p = { ...gap, nonexistent: 'skip' as const }, i = input([['2026-03-08T05:00:00Z', '2026-03-08T06:00:00Z'], ['2026-03-08T06:30:00Z', '2026-03-08T07:00:00Z'], ['2026-03-08T07:00:00Z', '2026-03-08T07:30:00Z'], ['2026-03-08T16:00:00Z', '2026-03-08T17:00:00Z']]);
    expect(original({ ...i, bars: i.bars.slice(0, 1) }, p).skippedWindows.length).toBe(1);
    for (let n = 0; n <= i.bars.length; n++) {
        const r = killZones({ ...i, bars: i.bars.slice(0, n) }, p);
        expect(r.skippedWindows.length).toBe(n < 2 ? 0 : 1);
        expect(r.observations).toEqual(killZones(i, p).observations.slice(0, n));
    }
    expect(killZones(input([['2026-03-08T16:00:00Z', '2026-03-08T17:00:00Z']]), p).skippedWindows).toEqual([]);
});
test('Confirmed: Juneau1867 civil date rollback and second-level IANA offsets', () => {
    const i = input([['1867-10-18T23:00:00Z', '1867-10-19T01:00:00Z']]), p = { ...custom([{ id: 'x', label: 'x', start: '16:00', end: '17:00' }]), timeZone: 'America/Juneau', ambiguous: 'later' as const };
    expect(original(i, p).instances).toEqual([]);
    const r = killZones(i, p);
    expect(r.instances.length).toBe(1);
    expect(r.instances[0]).toMatchObject({ anchorDate: '1867-10-18', start: utc('1867-10-19T00:57:41Z'), end: utc('1867-10-19T01:57:41Z') });
    expect(r.observations[0].matches[0].relation).toBe('crossing');
    const c = new ZonedClock('America/Juneau');
    expect(c.parts(utc('1867-10-19T01:00:00Z'))).toEqual({ year: 1867, month: 10, day: 18, hour: 16, minute: 2, second: 19 });
});
test('Confirmed: Gregorian edges no longer shift outside needed range; fractional day shifts rejected', () => {
    const p = { ...custom([{ id: 'x', label: 'x', start: '08:00', end: '10:00' }]), timeZone: 'UTC' };
    for (const day of ['0002-01-01', '9998-12-31']) {
        const i = input([[day + 'T08:00:00Z', day + 'T09:00:00Z']]);
        i.asOf = i.bars[0].closeTime;
        expect(() => original(i, p)).toThrow();
        expect(killZones(i, p).instances.length).toBe(1);
    }
    expect(originalShift('2026-01-15', .5)).toBe('2026-01-15');
    expect(() => shiftCivilDate('2026-01-15', .5)).toThrow('integer');
    expect(() => shiftCivilDate('0002-01-01', -1)).toThrow();
    expect(() => shiftCivilDate('9998-12-31', 1)).toThrow();
    const overnight = { ...custom([{ id: 'night', label: 'night', start: '20:00', end: '01:00' }]), timeZone: 'UTC' };
    expect(scheduleKillZoneDay(overnight, '9998-12-31').windows[0].end).toBe(utc('9999-01-01T01:00:00Z'));
    const outside = input([['0002-01-01T00:00:00Z', '0002-01-01T00:30:00Z']]);
    expect(() => killZones(outside, overnight)).toThrow('anchor outside');
});
test('Confirmed: canonical millisecond timestamp1.001 accepted without accepting sub-ms or changing values', () => {
    const p = { ...custom([{ id: 'x', label: 'x', start: '00:00', end: '00:01' }]), timeZone: 'UTC' }, i = input([['1970-01-01T00:00:01.001Z', '1970-01-01T00:00:02.001Z']]);
    expect(i.bars[0].time).toBe(1.001);
    expect(() => original(i, p)).toThrow('millisecond');
    const r = killZones(i, p);
    expect(r.observations[0].time).toBe(1.001);
    expect(r.observations[0].closeTime).toBe(2.001);
    const bad = { ...i, bars: [{ ...i.bars[0], time: 1.00101 }] };
    expect(() => killZones(bad, p)).toThrow('millisecond');
    const negative = input([['1969-12-31T23:59:58.999Z', '1969-12-31T23:59:59.999Z']]);
    expect(killZones(negative, { ...p, windows: [{ id: 'n', label: 'n', start: '23:59', end: '00:01' }] }).observations[0].time).toBe(-1.001);
    expect(new ZonedClock('UTC').parts(-1.001).second).toBe(58);
});
test('Exact parts/resolved-boundary caches reduce Intl calls and remain detached/bounded', () => {
    const fn = Intl.DateTimeFormat.prototype.formatToParts;
    let count = 0;
    Intl.DateTimeFormat.prototype.formatToParts = function (...a: any[]) { count++; return fn.apply(this, a as any); };
    try {
        const c = new ZonedClock('America/New_York');
        const first = c.resolve('2026-01-15', '08:30');
        const before = count;
        for (let n = 0; n < 100; n++)
            expect(c.resolve('2026-01-15', '08:30')).toBe(first);
        expect(count).toBe(before);
        const p = c.parts(utc('2026-01-15T13:30:00Z'));
        p.hour = 99;
        expect(c.parts(utc('2026-01-15T13:30:00Z')).hour).toBe(8);
    }
    finally {
        Intl.DateTimeFormat.prototype.formatToParts = fn;
    }
});
test('DST boundary matrix preserves original standalone resolution and manual UTC oracle', () => {
    for (const [zone, day, time, expected] of clocks)
        expect(new ZonedClock(zone).resolve(day, time)).toBe(utc(expected));
    for (const zone of ['America/New_York', 'Europe/London', 'Australia/Lord_Howe', 'Pacific/Apia'])
        for (const day of ['2026-03-08', '2026-03-29', '2026-04-05', '2026-10-25', '2026-11-01', '2011-12-30'])
            for (const time of ['00:00', '01:30', '02:30', '03:30', '12:00', '23:59'])
                for (const policy of ['reject', 'earlier', 'later'] as const) {
                    const args = [day, time, policy] as const;
                    expect(sameOrError(() => new ZonedClock(zone).resolve(...args))).toEqual(sameOrError(() => new OriginalClock(zone).resolve(...args)));
                }
});
test('Full differential every-prefix: identity, histories, metadata, different profiles/gaps/TFs', () => {
    const profiles: KillZoneProfile[] = [custom(), { ...custom([{ id: 'a', label: 'a', start: '20:00', end: '00:00' }, { id: 'b', label: 'b', start: '08:00', end: '11:00' }, { id: 'c', label: 'c', start: '09:00', end: '12:00' }]), timeZone: 'Asia/Kolkata' }, { ...custom(), timeZone: 'Europe/London', ambiguous: 'later' }];
    for (const p of profiles)
        for (const step of [60, 10800, 172800]) {
            const start = utc('2026-01-14T00:00:00Z'), i = input([]);
            i.bars = Array.from({ length: 18 }, (_, n) => ({ time: start + n * step, closeTime: start + (n + 1) * step, availableAt: start + 20 * step, closed: true, open: 10, high: 12, low: 9, close: 11, volume: 1 }));
            i.asOf = start + 20 * step;
            const full = killZones(i, p);
            expect(full).toEqual(original(i, p));
            for (let n = 0; n <= i.bars.length; n++) {
                const part = { ...i, bars: i.bars.slice(0, n) }, r = killZones(part, p);
                expect(r).toEqual(original(part, p));
                expect(r.observations).toEqual(full.observations.slice(0, n));
                expect(r.instances).toEqual(full.instances.filter(w => w.firstObserved.index < n));
            }
            const gapInput = { ...i, bars: i.bars.filter((_, n) => n % 3 === 0) };
            expect(killZones(gapInput, p)).toEqual(original(gapInput, p));
        }
});
test('Preflight stops huge/sparse requests,64-wide results and long bars before output allocation', () => {
    const p = custom();
    const huge = { ...input([]), bars: new Array(killZoneResourceLimits.inputBars + 1) };
    expect(() => killZones(huge, p)).toThrow('RESOURCE_LIMIT: input');
    const wide = { ...custom(Array.from({ length: 64 }, (_, n) => ({ id: 'x' + n, label: 'w', start: '00:00', end: '23:59' }))), timeZone: 'UTC' }, fn = Intl.DateTimeFormat.prototype.formatToParts;
    let calls = 0;
    Intl.DateTimeFormat.prototype.formatToParts = function (...a: any[]) { calls++; return fn.apply(this, a as any); };
    try {
        const long = input([['2000-01-01T00:00:00Z', '2100-01-01T00:00:00Z']]);
        expect(killZones(long, wide).processedBars).toBe(0);
        long.asOf = long.bars[0].closeTime;
        expect(() => killZones(long, wide)).toThrow('RESOURCE_LIMIT: schedule');
        expect(calls).toBe(0);
    }
    finally {
        Intl.DateTimeFormat.prototype.formatToParts = fn;
    }
    const source = input([]), start = utc('2026-01-15T00:00:00Z');
    source.bars = Array.from({ length: 5000 }, (_, n) => ({ time: start + n * 60, closeTime: start + (n + 1) * 60, availableAt: start + (n + 1) * 60, closed: true, open: 10, high: 12, low: 9, close: 11, volume: 1 }));
    expect(() => killZones(source, wide)).toThrow('RESOURCE_LIMIT');
    const narrow = { ...wide, windows: wide.windows.map(w => ({ ...w, start: '08:00', end: '08:01' })) };
    const small = input([['2026-01-15T08:00:00Z', '2026-01-15T08:01:00Z']]);
    expect(killZones(small, narrow)).toEqual(original(small, narrow));
    expect(killZones(small, narrow).instances.length).toBe(64);
    const maximum = { ...narrow, id: 'P'.repeat(80), version: 'V'.repeat(80), timeRulesVersion: 'R'.repeat(160), windows: narrow.windows.map((w, n) => ({ ...w, id: String(n).padStart(80, 'w'), label: 'L'.repeat(120) })) };
    expect(killZones(small, maximum)).toEqual(original(small, maximum));
    const gapped = input([['2000-01-01T08:00:00Z', '2000-01-01T09:00:00Z'], ['2099-01-01T08:00:00Z', '2099-01-01T09:00:00Z']]);
    gapped.asOf = gapped.bars[1].closeTime;
    expect(killZones(gapped, { ...p, timeZone: 'UTC' }).processedBars).toBe(2);
});
test('Multiple skipped boundaries append in first-relevant order; instance caches do not grow unbounded', () => {
    const p = { ...custom([{ id: 'later', label: 'later', start: '02:30', end: '03:30' }, { id: 'earlier', label: 'earlier', start: '02:15', end: '03:15' }]), nonexistent: 'skip' as const };
    const i = input([['2026-03-08T06:20:00Z', '2026-03-08T06:25:00Z'], ['2026-03-08T06:40:00Z', '2026-03-08T06:45:00Z'], ['2026-03-08T16:00:00Z', '2026-03-08T17:00:00Z']]);
    const full = killZones(i, p);
    expect(full.skippedWindows.map(w => w.windowId)).toEqual(['earlier', 'later']);
    for (let n = 0; n <= 3; n++)
        expect(killZones({ ...i, bars: i.bars.slice(0, n) }, p).skippedWindows).toEqual(full.skippedWindows.slice(0, Math.min(n, 2)));
    const c = new ZonedClock('UTC');
    for (let n = 0; n < killZoneResourceLimits.partsCache + 50; n++)
        c.parts(1000000 + n);
    expect((c as any).partsCache.size).toBe(killZoneResourceLimits.partsCache);
    for (let n = 0; n < killZoneResourceLimits.boundaryCache + 20; n++)
        c.resolve(shiftCivilDate('2026-01-01', n), '08:00');
    expect((c as any).boundaryCache.size).toBe(killZoneResourceLimits.boundaryCache);
});
