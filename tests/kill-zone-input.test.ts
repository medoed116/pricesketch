import { test, expect } from 'bun:test';
import { killZoneChartInput, KillZoneInputTracker } from '../src/chart/kill-zone-input';
import { projectKillZones } from '../src/trading-intelligence/time/kill-zone-projection';
import { custom, utc } from './fixtures/kill-zones/manual';
const bar = (time: string) => ({ time: utc(time), open: 10, high: 15, low: 8, close: 12, volume: 1 });
const profile = { ...custom([{ id: 'am', label: 'AM', start: '10:00', end: '10:01' }]), timeZone: 'UTC' };
test('Kill Zones closeTime uses minute boundary across missing data, not next candle', () => {
    const data = [bar('2026-01-15T10:00Z'), bar('2026-01-15T10:30Z')], i = killZoneChartInput(data, 'X', '1m', .1, '1', utc('2026-01-15T11:00Z'));
    expect(i.bars[0].closeTime).toBe(utc('2026-01-15T10:01Z'));
    expect(projectKillZones(i, profile).boxes[0]).toMatchObject({ high: 15, low: 8, containedBars: 1, crossingBars: 0, range: 'observed' });
});
test('MOEX overnight/weekend and shortened 3h close preserve real gaps', () => {
    const data = [bar('2026-01-16T18:00Z'), bar('2026-01-19T06:00Z')];
    const i = killZoneChartInput(data, 'X', '3h', .1, '1', utc('2026-01-19T09:00Z'));
    expect(i.bars[0].closeTime).toBe(utc('2026-01-16T20:50Z'));
    expect(killZoneChartInput([bar('2026-01-17T15:00Z'), bar('2026-01-19T06:00Z')], 'X', '3h', .1, '1', i.asOf).bars[0].closeTime).toBe(utc('2026-01-17T16:00Z'));
    expect(killZoneChartInput([bar('2026-01-16T20:49Z'), bar('2026-01-19T06:00Z')], 'X', '1m', .1, '1', i.asOf).bars[0].closeTime).toBe(utc('2026-01-16T20:50Z'));
});
test('calendar D/W/M boundaries, unknown frames and overlapping input are explicit', () => {
    for (const [frame, start, end] of [['D', '2026-01-16T00:00Z', '2026-01-16T20:50Z'], ['W', '2026-01-11T21:00Z', '2026-01-18T21:00Z'], ['M', '2026-01-31T21:00Z', '2026-02-28T21:00Z']] as const) {
        const i = killZoneChartInput([bar(start), bar('2026-04-01T00:00Z')], 'X', frame, .1, '1', utc('2026-04-01T01:00Z'));
        expect(i.bars[0].closeTime).toBe(utc(end));
    }
    expect(() => killZoneChartInput([bar('2026-01-15T10:00Z'), bar('2026-01-15T10:01Z')], 'X', '3h', .1, '1', 1e10)).toThrow('boundary');
    expect(() => killZoneChartInput([], 'X', 'unknown', .1, '1', 1e10)).toThrow('timeframe');
});
test('unchanged bounded input and open tail preserve pending/result; changes and retry invalidate', () => {
    const data = [bar('2026-01-15T10:00Z'), bar('2026-01-15T10:01Z')], now = utc('2026-01-15T10:02Z'), t = new KillZoneInputTracker();
    const prepare = (d = data, s = 'X', f = '1m', tick = .1, p = profile, version = 1) => t.prepare(d, s, f, tick, p, now, version);
    expect(prepare()).toBeDefined();
    expect(prepare(structuredClone(data))).toBeUndefined();
    data[1].high = 100;
    expect(prepare()).toBeUndefined();
    expect(t.prepare(data, 'X', '1m', .1, profile, now + 10, 1)).toBeUndefined();
    data[0].high = 20;
    expect(prepare()).toBeDefined();
    expect(prepare(data, 'Y')).toBeDefined();
    expect(prepare(data, 'Y', '1m', .2)).toBeDefined();
    expect(prepare(data, 'Y', '1m', .2, profile, 2)).toBeDefined();
    expect(prepare(data, 'Y', '1m', .2, { ...profile, version: '2' }, 2)).toBeDefined();
    t.clear();
    expect(prepare()).toBeDefined();
    expect(prepare()).toBeUndefined();
    t.refreshAt = now + 1;
    expect(t.prepare(data, 'X', '1m', .1, profile, now + 1, 1)).toBeDefined();
});
test('availability advances only when closed prefix changes; last bar remains excluded', () => {
    const data = [bar('2026-01-15T10:00Z'), bar('2026-01-15T10:01Z')], t = new KillZoneInputTracker();
    const open = t.prepare(data, 'X', '1m', .1, profile, utc('2026-01-15T10:00:30Z'))!;
    expect(open.input.bars).toHaveLength(1);
    expect(open.input.bars[0].closed).toBe(false);
    expect(t.prepare(data, 'X', '1m', .1, profile, utc('2026-01-15T10:00:45Z'))).toBeUndefined();
    const closed = t.prepare(data, 'X', '1m', .1, profile, utc('2026-01-15T10:01Z'))!;
    expect(closed.input.bars[0].closed).toBe(true);
});
