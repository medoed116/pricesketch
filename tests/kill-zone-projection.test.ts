import { test, expect } from 'bun:test';
import { killZones } from '../src/trading-intelligence/time/kill-zones';
import { killZones as accepted } from './helpers/kill-zones-1842';
import { projectKillZones, validateKillZoneProjection } from '../src/trading-intelligence/time/kill-zone-projection';
import { custom, input, boundaryBars, utc } from './fixtures/kill-zones/manual';
import { researchNewYorkProfile } from '../src/trading-intelligence/time/kill-zone-profiles';
import { readKillZoneSettings, defaultKillZoneSettings, normalizeKillZoneSettings, killZoneSettingsKey } from '../src/chart/kill-zone-settings';
import { sessionLogicalTime } from '../src/chart/kill-zone-render';
import type { SmcInput } from '../src/trading-intelligence/smc/contracts';
import type { KillZoneProfile } from '../src/trading-intelligence/time/kill-zone-profiles';
/** Независимое агрегирование из прежних публичных observations: не обращается к interval core. */
function reference(i: SmcInput, p: KillZoneProfile) {
    const r = accepted(i, p);
    return r.instances.map(w => {
        const matches = r.observations.flatMap(o => o.matches.filter(m => m.instanceId === w.id).map(m => ({ o, m })));
        const rows = matches.filter(x => x.m.ohlcEligible).map(x => i.bars[x.o.index]);
        let expected = w.start, gap = false;
        for (const b of rows) {
            if (b.time !== expected)
                gap = true;
            expected = b.closeTime;
        }
        const status = i.asOf >= w.end ? 'ended' : 'current', crossingBars = matches.filter(x => !x.m.ohlcEligible).length;
        return { id: w.id, windowId: w.windowId, label: p.windows.find(x => x.id === w.windowId)!.label, start: w.start, end: w.end,
            high: rows.length ? Math.max(...rows.map(b => b.high)) : null, low: rows.length ? Math.min(...rows.map(b => b.low)) : null, status,
            range: !rows.length ? 'unavailable' : gap || crossingBars || status === 'ended' && expected !== w.end ? 'partial' : 'observed', containedBars: rows.length, crossingBars, coveredThrough: rows.at(-1)?.closeTime ?? null };
    });
}
function compare(i: SmcInput, p: KillZoneProfile) {
    const before = accepted(i, p), after = killZones(i, p);
    expect(after).toEqual(before);
    const actual = projectKillZones(i, p, true);
    expect(actual.boxes).toEqual(reference(i, p));
    expect(actual.skippedWindows).toEqual(before.skippedWindows);
    validateKillZoneProjection(actual, actual.contextId, i.asOf, i.bars.length);
    return actual;
}
test('manual contained/crossing excludes unknowable extrema, active and ended remain distinct', () => {
    const i = input(boundaryBars);
    i.bars[1].high = 20;
    i.bars[2].high = 999;
    i.bars[2].low = -999;
    const full = compare(i, custom());
    expect(full.boxes[0]).toMatchObject({ high: 20, low: 9, containedBars: 1, crossingBars: 1, status: 'ended', range: 'partial' });
    const current = { ...i, bars: i.bars.slice(0, 2), asOf: utc('2026-01-15T14:00:00Z') };
    expect(compare(current, custom()).boxes[0]).toMatchObject({ status: 'current', range: 'observed', high: 20 });
    expect(compare({ ...i, bars: [i.bars[2]] }, custom()).boxes[0]).toMatchObject({ high: null, low: null, range: 'unavailable' });
});
test('manual complete range, flat/negative, gaps, prefix causality and detached results', () => {
    const i = input([['2026-01-15T13:30Z', '2026-01-15T14:00Z'], ['2026-01-15T14:00Z', '2026-01-15T14:30Z']]);
    i.bars[0] = { ...i.bars[0], open: -4, close: -4, high: -2, low: -8 };
    i.bars[1] = { ...i.bars[1], open: -3, close: -3, high: -1, low: -9 };
    const p = custom(), full = compare(i, p);
    expect(full.boxes[0]).toMatchObject({ high: -1, low: -9, range: 'observed', status: 'ended' });
    for (let n = 0; n <= i.bars.length; n++)
        compare({ ...i, bars: i.bars.slice(0, n), asOf: n ? i.bars[n - 1].closeTime : i.asOf }, p);
    const original = structuredClone(full);
    i.bars[0].high = 100;
    p.windows[0].label = 'changed';
    expect(full).toEqual(original);
    const gap = { ...i, bars: [i.bars[1]] };
    expect(compare(gap, p).boxes[0].range).toBe('partial');
    const flat = { ...i, bars: i.bars.map(b => ({ ...b, high: 0, low: 0, open: 0, close: 0 })) };
    expect(compare(flat, p).boxes[0]).toMatchObject({ high: 0, low: 0 });
});
test('overnight, overlap, DST matrix, 3h and multi-day: every prefix vs frozen accepted', () => {
    for (const [zone, date, step] of [['America/New_York', '2026-03-07T00:00Z', 3600], ['America/New_York', '2026-10-31T00:00Z', 3600], ['Australia/Lord_Howe', '2026-04-04T00:00Z', 10800], ['Pacific/Apia', '2011-12-29T00:00Z', 86400]] as const) {
        const p = { ...researchNewYorkProfile(), timeZone: zone, ambiguous: 'later' as const, windows: [{ id: 'a', label: 'Overnight', start: '20:00', end: '03:00' }, { id: 'b', label: 'Overlap', start: '01:30', end: '04:30' }] };
        const start = utc(date), i: SmcInput = { symbol: 'X', timeframe: 'explicit', version: '1', tickSize: .1, asOf: start + 24 * step, bars: Array.from({ length: 24 }, (_, n) => ({ time: start + n * step, closeTime: start + (n + 1) * step, availableAt: start + 24 * step, closed: true, open: 10, high: 12 + n, low: 9 - n, close: 11, volume: 0 })) };
        for (let n = 0; n <= 24; n++)
            compare({ ...i, bars: i.bars.slice(0, n) }, p);
    }
});
test('open/delayed/packet asOf and prior snapshots, stable IDs and timezones', () => {
    const i = input(boundaryBars), p = custom();
    i.bars[1].availableAt = i.bars[1].closeTime + 7200;
    i.asOf = i.bars[1].closeTime;
    expect(compare(i, p).boxes).toHaveLength(0);
    for (const asOf of [i.asOf, i.asOf + 3600, i.asOf + 7200, i.asOf + 86400])
        compare({ ...i, asOf }, p);
    i.bars[1].closed = false;
    expect(compare({ ...i, asOf: i.asOf + 86400 }, p).boxes).toHaveLength(0);
    i.bars[1].closed = true;
    const a = compare({ ...i, asOf: i.asOf + 86400 }, p), b = compare({ ...i, asOf: i.asOf + 2 * 86400, version: '2' }, p);
    expect(a.boxes.map(x => x.id)).toEqual(b.boxes.map(x => x.id));
    expect(a.contextId).not.toBe(b.contextId);
});
test('explicit resource refusal, no truncation, input guards and renderer logical interpolation', () => {
    const i = input(boundaryBars), p = custom();
    const bars = Array.from({ length: 501 }, (_, n) => ({ ...i.bars[0], time: n * 60, closeTime: (n + 1) * 60, availableAt: 1e6 }));
    expect(() => projectKillZones({ ...i, bars, asOf: 1e6 }, p)).toThrow('input bars');
    expect(() => projectKillZones({ ...i, bars: [{ ...i.bars[0], time: 0, closeTime: 1e12 }] }, p, true)).toThrow();
    const tiny = { ...i, bars: [{ ...i.bars[0], time: 1.0001, closeTime: 1.1, availableAt: 1.1 }] };
    expect(() => projectKillZones(tiny, p)).toThrow('millisecond');
    expect(sessionLogicalTime([{ time: 100 }, { time: 200 }, { time: 500 }], 350)).toBe(1.5);
    expect(sessionLogicalTime([{ time: 100 }, { time: 200 }], 300)).toBe(2);
    expect(sessionLogicalTime([], 300)).toBeNull();
    const output = projectKillZones(i, p);
    output.boxes[0].high = NaN;
    expect(() => validateKillZoneProjection(output, output.contextId, i.asOf, i.bars.length)).toThrow();
});
test('settings round-trip preserves existing namespace, colors/windows/days and strict limits', () => {
    const settings = defaultKillZoneSettings();
    expect(settings.enabled).toBe(false);
    settings.enabled = true;
    settings.colors.asian = '#112233';
    settings.disabledWindows = ['asian'];
    settings.historyDepth = 250;
    const text = JSON.stringify(settings), storage = { getItem: (key: string) => key === killZoneSettingsKey ? text : null };
    expect(readKillZoneSettings(storage)).toEqual(normalizeKillZoneSettings(settings));
    expect(() => normalizeKillZoneSettings({ ...settings, historyDepth: 501 })).toThrow();
    expect(readKillZoneSettings({ getItem: () => '{invalid' }).enabled).toBe(false);
    expect(settings.profile.windows.some(w => w.id === 'new-york-pm')).toBe(false);
});
test('renderer preserves extension of offscreen box and supports shifted chart coordinates', async () => {
    const { drawKillZones, sessionTimeCoordinate } = await import('../src/chart/kill-zone-render');
    expect(sessionTimeCoordinate([{ time: 100 }, { time: 200 }, { time: 500 }], 350, t => ({ 100: 40, 200: 60, 500: 80 }[t] ?? null))).toBe(70);
    const lines: number[][] = [], g: any = { save() { }, restore() { }, beginPath() { }, rect() { }, clip() { }, setLineDash() { }, moveTo() { }, lineTo(x: number, y: number) { lines.push([x, y]); }, stroke() { }, fillRect() { throw Error('Offscreen box should not draw'); }, strokeRect() { }, measureText() { return { width: 10 }; }, fillText() { } };
    const config = { ...defaultKillZoneSettings(), labels: false, lines: 'extend' as const, extensionMinutes: 1 };
    const i = input(boundaryBars), value = projectKillZones(i, custom());
    value.boxes[0] = { ...value.boxes[0], start: -20, end: -10, high: 2, low: 1 };
    drawKillZones(g, 100, 100, value, config, t => t, p => p);
    expect(lines).toEqual([[50, 1], [50, 2]]);
});
