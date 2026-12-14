import { test, expect } from 'bun:test';
import { ZonedClock, shiftCivilDate, parseCivilDate } from '../src/trading-intelligence/time/zoned-clock';
import { killZones, scheduleKillZoneDay } from '../src/trading-intelligence/time/kill-zones';
import { normalizeKillZoneProfile, researchNewYorkProfile, canonicalTimeContext } from '../src/trading-intelligence/time/kill-zone-profiles';
import { clocks, utc, custom, input, boundaryBars } from './fixtures/kill-zones/manual';
for (const [zone, date, time, expected] of clocks)
    test(`Manual UTC: ${zone} ${date} ${time}`, () => expect(new ZonedClock(zone).resolve(date, time)).toBe(utc(expected)));
test('DST folds/gaps explicit; half-hour fold and skipped civil day', () => {
    const ny = new ZonedClock('America/New_York');
    expect(() => ny.resolve('2026-03-08', '02:30')).toThrow('Nonexistent');
    expect(ny.resolve('2026-03-08', '02:30', 'reject', 'skip')).toBeUndefined();
    expect(() => ny.resolve('2026-11-01', '01:30')).toThrow('Ambiguous');
    expect(ny.resolve('2026-11-01', '01:30', 'earlier')).toBe(utc('2026-11-01T05:30:00Z'));
    expect(ny.resolve('2026-11-01', '01:30', 'later')).toBe(utc('2026-11-01T06:30:00Z'));
    const lord = new ZonedClock('Australia/Lord_Howe');
    expect(lord.resolve('2026-04-05', '01:45', 'earlier')).toBe(utc('2026-04-04T14:45:00Z'));
    expect(lord.resolve('2026-04-05', '01:45', 'later')).toBe(utc('2026-04-04T15:15:00Z'));
    expect(() => new ZonedClock('Pacific/Apia').resolve('2011-12-30', '12:00')).toThrow('Nonexistent');
});
test('Cross-midnight uses civil date; DST lengths are actual3/5h, not fixed86400', () => {
    const p = custom([{ id: 'night', label: 'Night', start: '23:00', end: '03:00' }]);
    const spring = scheduleKillZoneDay(p, '2026-03-07').windows[0], fall = scheduleKillZoneDay(p, '2026-10-31').windows[0];
    expect([spring.start, spring.end]).toEqual([utc('2026-03-08T04:00:00Z'), utc('2026-03-08T07:00:00Z')]);
    expect(spring.end - spring.start).toBe(3 * 3600);
    expect(fall.end - fall.start).toBe(5 * 3600);
    expect(shiftCivilDate('2024-02-28', 1)).toBe('2024-02-29');
    expect(shiftCivilDate('2026-12-31', 1)).toBe('2027-01-01');
});
test('Manual boundaries, overlap, coarse candles and no invented extrema/session completeness', () => {
    const p = custom(), r = killZones(input(boundaryBars), p);
    expect(r.instances.length).toBe(1);
    expect(r.observations.map(o => o.matches.map(m => m.relation))).toEqual([[], ['contained'], ['crossing'], []]);
    expect(r.observations[2].matches[0]).toMatchObject({ overlapStart: utc('2026-01-15T14:00:00Z'), overlapEnd: utc('2026-01-15T14:30:00Z'), ohlcEligible: false });
    expect(r.instances[0]).toMatchObject({ start: utc('2026-01-15T13:30:00Z'), end: utc('2026-01-15T14:30:00Z'), firstObserved: { index: 1, confirmedAt: utc('2026-01-15T14:00:00Z'), availableAt: utc('2026-01-15T14:00:00Z') } });
    expect(r.exchangeSession).toBe(false);
    expect(r.dataCompleteness).toBe('unknown');
    expect(JSON.stringify(r)).not.toContain('"high"');
    const exact = input([['2026-01-15T13:30:00Z', '2026-01-15T14:30:00Z'], ['2026-01-15T14:30:00Z', '2026-01-15T15:00:00Z']]);
    expect(killZones(exact, p).observations.map(o => o.matches.length)).toEqual([1, 0]);
    const wide = input([['2026-01-15T00:00:00Z', '2026-01-16T00:00:00Z']]);
    expect(killZones(wide, p).observations[0].matches[0].relation).toBe('crossing');
    const overlapping = custom([{ id: 'a', label: 'a', start: '08:00', end: '10:00' }, { id: 'b', label: 'b', start: '08:30', end: '11:00' }]);
    expect(killZones(exact, overlapping).observations[0].matches.length).toBe(2);
});
test('Weekend/window weekday is explicit, absent bars do not imply full sessions', () => {
    const saturday = input([['2026-01-17T13:30:00Z', '2026-01-17T14:30:00Z']]);
    expect(killZones(saturday, custom()).instances.length).toBe(1);
    const weekdays = custom([{ id: 'am', label: 'AM', start: '08:30', end: '09:30', weekdays: [1, 2, 3, 4, 5] }]);
    expect(killZones(saturday, weekdays).instances).toEqual([]);
    expect(killZones({ ...saturday, bars: [] }, custom()).instances).toEqual([]);
});
test('Source factory is experimental and mutable custom copies do not alter later profiles', () => {
    const p = researchNewYorkProfile();
    expect(p.provenance).toBe('project-experimental');
    expect(p.windows.map(w => w.id)).not.toContain('new-york-pm');
    p.windows[0].start = '19:00';
    expect(researchNewYorkProfile().windows[0].start).toBe('20:00');
    const r = scheduleKillZoneDay(researchNewYorkProfile(), '2026-03-08');
    expect(r.skipped).toEqual([{ windowId: 'london-open', anchorDate: '2026-03-08', reason: 'nonexistent-local-boundary' }]);
});
test('Every historical prefix, delayed/open/packet/asOf and stable canonical identities', () => {
    const source = input(boundaryBars), profile = custom(), full = killZones(source, profile);
    for (let n = 0; n <= source.bars.length; n++) {
        const prefix = { ...source, bars: source.bars.slice(0, n) }, r = killZones(prefix, profile);
        expect(r.observations).toEqual(full.observations.slice(0, n));
        expect(r.instances).toEqual(full.instances.filter(i => i.firstObserved.index < n));
        expect(killZones(prefix, profile)).toEqual(r);
    }
    const packet = { ...source, bars: source.bars.map(b => ({ ...b, availableAt: utc('2026-01-16T00:00:00Z') })) };
    expect(killZones({ ...packet, asOf: utc('2026-01-15T23:59:59Z') }, profile).processedBars).toBe(0);
    expect(killZones(packet, profile).observations.every(o => o.availableAt === utc('2026-01-16T00:00:00Z'))).toBe(true);
    const delayed = { ...source, bars: source.bars.map((b, i) => ({ ...b, availableAt: i === 1 ? source.asOf + 1 : b.availableAt })) };
    expect(killZones(delayed, profile).processedBars).toBe(1);
    const open = { ...source, bars: source.bars.map((b, i) => ({ ...b, closed: i < 1 })) };
    const a = killZones(open, profile);
    open.bars[1].high = 1000;
    expect(killZones(open, profile)).toEqual(a);
    const reordered = { windows: profile.windows, timeZone: profile.timeZone, provenance: profile.provenance, version: profile.version, id: profile.id };
    expect(killZones(source, reordered).contextId).toBe(full.contextId);
    expect(killZones({ ...source, asOf: source.asOf + 1 }, profile).instances).toEqual(full.instances);
    expect(killZones({ ...source, version: 'revised' }, profile).contextId).not.toBe(full.contextId);
    expect(killZones({ ...source, timeframe: '3h' }, profile).instances).toEqual(full.instances);
    expect(killZones({ ...source, tickSize: .2 }, profile).contextId).not.toBe(full.contextId);
    expect(scheduleKillZoneDay({ ...profile, version: '2' }, '2026-01-15').windows[0].id).not.toBe(full.instances[0].id);
});
test('Independent linear oracle with manually resolved UTC windows for every prefix', () => {
    const p = custom([{ id: 'a', label: 'a', start: '08:30', end: '09:30' }, { id: 'b', label: 'b', start: '09:00', end: '10:00' }]), source = input(boundaryBars);
    const expected = [[utc('2026-01-15T13:30:00Z'), utc('2026-01-15T14:30:00Z')], [utc('2026-01-15T14:00:00Z'), utc('2026-01-15T15:00:00Z')]];
    for (let n = 0; n <= source.bars.length; n++) {
        const r = killZones({ ...source, bars: source.bars.slice(0, n) }, p);
        const actual = r.observations.map(o => o.matches.map(m => { const w = r.instances.find(w => w.id === m.instanceId)!; return [w.start, w.end, m.relation, m.overlapStart, m.overlapEnd]; }));
        const oracle = source.bars.slice(0, n).map(b => expected.filter(([s, e]) => b.time < e && b.closeTime > s).map(([s, e]) => [s, e, b.time >= s && b.closeTime <= e ? 'contained' : 'crossing', Math.max(b.time, s), Math.min(b.closeTime, e)]));
        expect(actual).toEqual(oracle);
    }
});
test('Device timezone cannot affect resolution, schedules or identities', () => {
    const previous = process.env.TZ;
    try {
        let expected: any;
        for (const tz of ['UTC', 'Europe/Moscow', 'America/Los_Angeles', 'Asia/Tokyo']) {
            process.env.TZ = tz;
            const r = killZones(input(boundaryBars), custom());
            if (!expected)
                expected = r;
            else
                expect(r).toEqual(expected);
        }
    }
    finally {
        if (previous === undefined)
            delete process.env.TZ;
        else
            process.env.TZ = previous;
    }
});
test('Invalid parameters, calendars, sparse options and canonical contexts are rejected', () => {
    for (const zone of ['GMT-5', '-05:00', 'Invalid/Zone', ''])
        expect(() => new ZonedClock(zone)).toThrow();
    for (const day of ['2026-02-30', '2026-13-01', '2026-1-01', '0001-01-01'])
        expect(() => parseCivilDate(day)).toThrow();
    for (const clock of ['24:00', '08:60', '8:30', 'abc'])
        expect(() => new ZonedClock('UTC').resolve('2026-01-15', clock)).toThrow();
    for (const p of [{ ...custom(), windows: [] }, { ...custom(), windows: new Array(1) }, { ...custom(), windows: [{ id: 'a', label: 'a', start: '08:00', end: '08:00' }] }, { ...custom(), windows: [{ id: 'a', label: 'a', start: '08:00', end: '09:00', weekdays: new Array(1) }] }, { ...custom(), windows: [...custom().windows, ...custom().windows] }, { ...custom(), provenance: 'author-verified' }, { ...custom(), unknown: true }, { ...custom(), ambiguous: 'shift' }, { ...custom(), timeZone: 'NYC' }])
        expect(() => normalizeKillZoneProfile(p as any)).toThrow();
    for (const value of [NaN, undefined, () => 0, new Array(2)])
        expect(() => canonicalTimeContext(value)).toThrow();
    const cycle: any = {};
    cycle.self = cycle;
    expect(() => canonicalTimeContext(cycle)).toThrow();
});
test('Exclusive midnight does not resolve unused next-day DST gaps; long bars keep all instances', () => {
    const p = custom([{ id: 'am', label: 'AM', start: '02:30', end: '03:30' }]);
    const saturday = input([['2026-03-07T05:00:00Z', '2026-03-08T05:00:00Z']]);
    expect(killZones(saturday, p).instances.length).toBe(1);
    const nights = custom([{ id: 'night', label: 'Night', start: '20:00', end: '00:00' }]);
    const coarse = input([['2026-01-15T00:00:00Z', '2026-01-18T00:00:00Z']]);
    expect(killZones(coarse, nights).instances.length).toBe(3);
    const subms = input(boundaryBars);
    subms.bars[0].time += .00001;
    expect(() => killZones(subms, custom())).toThrow('millisecond');
    expect(() => canonicalTimeContext(new Date())).toThrow();
});
test('Manual full instance identifier, identical geometry windows and timezone/rule revisions', () => {
    const p = custom(), w = scheduleKillZoneDay(p, '2026-01-15').windows[0];
    const manualCanonical = JSON.stringify({ ambiguous: 'reject', id: 'custom-test', nonexistent: 'reject', provenance: 'custom', timeRulesVersion: 'runtime-iana-unpinned', timeZone: 'America/New_York', version: '1', windows: [{ end: '09:30', id: 'am', label: 'Custom AM', start: '08:30', weekdays: [0, 1, 2, 3, 4, 5, 6] }] });
    expect(w.id).toBe(`kill-zone/v1/${manualCanonical}/2026-01-15/"am"/${utc('2026-01-15T13:30:00Z')}/${utc('2026-01-15T14:30:00Z')}`);
    expect(scheduleKillZoneDay({ ...p, timeRulesVersion: 'new-rule-descriptor' }, '2026-01-15').windows[0].id).not.toBe(w.id);
    const twins = custom([{ id: 'a', label: 'a', start: '08:30', end: '09:30' }, { id: 'b', label: 'b', start: '08:30', end: '09:30' }]);
    const r = killZones(input(boundaryBars), twins);
    expect(r.instances.length).toBe(2);
    expect(new Set(r.instances.map(i => i.id)).size).toBe(2);
});
