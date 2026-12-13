import { test, expect } from 'bun:test';
import { profitunity, profitunityParameters, defaultProfile, profitunityFamilies } from '../src/trading-intelligence/profitunity/engine';
import type { ProfitunityOptions } from '../src/trading-intelligence/profitunity/engine';
import type { SmcInput } from '../src/trading-intelligence/smc/contracts';
import { wise, mirror, fromAcTargets, balanceFixture, fixture } from './fixtures/profitunity/manual';
const teeth = { jaw: { period: 13, shift: 8 }, teeth: { period: 1, shift: 0 }, lips: { period: 5, shift: 3 } };
function prefixes(source: SmcInput, p: ProfitunityOptions) {
    const full = profitunity(source, p);
    for (let i = 0; i <= source.bars.length; i++) {
        const r = profitunity({ ...source, bars: source.bars.slice(0, i) }, p);
        expect(r.signals).toEqual(full.signals.filter(s => s.index < i));
        expect(r.observations).toEqual(full.observations.slice(0, r.processedBars));
    }
    for (const asOf of [2399, 2400, 2459, 2460, 10000]) {
        const r = profitunity({ ...source, asOf }, p);
        expect(r.signals).toEqual(full.signals.filter(s => s.confirmedAt <= asOf && s.availableAt <= asOf));
    }
}
test('Profile isolation: versions are canonical ID contexts, unsupported cross-edition rules rejected', () => {
    expect(profitunityParameters().profile).toBe('tc2004');
    for (const p of [{ profile: 'tc2004', features: ['zones'] }, { profile: 'ntd1998', features: ['wise'] }, { profile: 'profitunity2021', features: ['ao'] }, { profile: 'tc2004', minLipsDistanceTicks: 3 }, { profile: 'ntd1998', firstBreakTicks: 1 }, { profile: 'tc2004', balanceLookback: 5 }, { profile: 'unknown' }, { profile: 'ntd1998', features: ['balance'] }, { profile: 'ntd1998', zoneLimit: 7 }])
        expect(() => profitunityParameters(p as any)).toThrow();
    const a = profitunity(wise, { profile: 'tc2004', features: ['divergent'] }), b = profitunity(wise, { profile: 'profitunity2021', features: ['divergent'] });
    expect(a.signals.length).toBe(1);
    expect(b.signals.length).toBe(1);
    expect(a.signals[0].id).not.toBe(b.signals[0].id);
    expect(a.evidenceStatus.angulation).not.toBe(b.evidenceStatus.angulation);
    expect(profitunity(wise, { profile: 'ntd1998' }).signals.every(s => !s.kind.startsWith('wise') && s.kind !== 'divergent')).toBe(true);
    for (const family of profitunityFamilies)
        expect(() => profitunityParameters({ profile: defaultProfile(family), features: [family], ...(family === 'balance' ? { balanceLookback: 2 } : {}) })).not.toThrow();
});
test('First wise appearance is a setup, only a later one-tick break confirms; wait/open/availability boundaries', () => {
    const initial = wise.bars.slice(0, 41), next = { ...wise.bars[41], open: 94, high: 96, low: 91, close: 94 }, last = { ...wise.bars[42], open: 94, high: 96.1, low: 91, close: 95 };
    const source = { ...wise, bars: [...initial, next, last] }, p: ProfitunityOptions = { profile: 'tc2004', features: ['wise'], firstBreakTicks: 1 };
    const r = profitunity(source, p);
    expect(r.signals.map(s => [s.kind, s.index, s.stage])).toEqual([['wise-1', 40, 'setup'], ['wise-1-break', 42, 'trigger']]);
    expect(r.signals[1].price).toBe(96);
    expect(r.signals[1].firstId).toBe(r.signals[0].id);
    expect(r.signals[1].sourceIndex).toBe(40);
    expect(r.signals[1].confirmedAt).toBe(2580);
    expect(profitunity(source, { ...p, firstBreakTicks: 2 }).signals.map(s => s.kind)).toEqual(['wise-1']);
    expect(profitunity(source, { ...p, setupMaxAge: 1 }).signals.map(s => s.kind)).toEqual(['wise-1']);
    expect(profitunity({ ...source, bars: source.bars.map((b, i) => ({ ...b, closed: i !== 42 })) }, p).signals.map(s => s.kind)).toEqual(['wise-1']);
    prefixes(source, p);
    prefixes(mirror(source), p);
    prefixes({ ...source, bars: source.bars.map(b => ({ ...b, availableAt: 10000 })), asOf: 10000 }, p);
});
test('First wise failure matrix: invalidation, ambiguous OHLC and gap never fabricated as observed fill', () => {
    for (const [high, low, close, kind] of [[97, 89, 93, 'wise-1-ambiguous'], [95, 89, 92, 'wise-1-cancelled']] as const) {
        const source = { ...wise, bars: [...wise.bars.slice(0, 41), { ...wise.bars[41], open: 93, high, low, close }] };
        const r = profitunity(source, { profile: 'tc2004', features: ['wise'] });
        expect(r.signals.map(s => s.kind)).toEqual(['wise-1', kind]);
        expect(r.signals.some(s => s.kind === 'wise-1-break')).toBe(false);
    }
    const gap = { ...wise, bars: [...wise.bars.slice(0, 41), { ...wise.bars[41], open: 102, high: 105, low: 100, close: 102 }] };
    expect(profitunity(gap, { features: ['wise'] }).signals.map(s => s.kind)).toEqual(['wise-1', 'wise-1-cancelled']);
    const r = profitunity(gap, { features: ['wise'], excludeGapBreaks: false });
    expect(r.signals[1].kind).toBe('wise-1-break');
    expect(r.signals[1].gap).toBe(true);
    expect(r.signals[1].overlap).toBe(false);
});
test('NTD Zone requires two same-colour bars AND directed close, caps6/8 and reset, mirrors', () => {
    const raw = fromAcTargets([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    for (const source of [raw, mirror(raw)])
        for (const cap of [6, 8] as const) {
            const p: ProfitunityOptions = { profile: 'ntd1998', features: ['zones'], requireFractalContext: false, zoneLimit: cap };
            const r = profitunity(source, p);
            expect(r.signals.map(s => s.index)).toEqual(Array.from({ length: cap - 1 }, (_, i) => 39 + i));
            expect(r.signals.every(s => s.evidence === 'experimental-mql5-reconstruction')).toBe(true);
            prefixes(source, p);
        }
    const median = (raw.bars[40].high + raw.bars[40].low) / 2, prior = raw.bars[39].close, width = Math.abs(median - prior) + 1;
    const equalClose = { ...raw, bars: raw.bars.map((b, i) => i === 40 ? { ...b, high: median + width, low: median - width, close: prior } : b) };
    expect(profitunity(equalClose, { profile: 'ntd1998', features: ['zones'], requireFractalContext: false }).signals.map(s => s.index)).toEqual([39, 41, 42, 43]);
    const reset = fromAcTargets([1, 2, 3, 4, 3, 4, 5]);
    const r = profitunity(reset, { profile: 'ntd1998', features: ['zones'], requireFractalContext: false });
    expect(r.observations[42].zone).toBe('neutral');
    expect(r.signals.map(s => s.index)).toEqual([39, 40, 41, 44]);
    const gated = profitunity(raw, { profile: 'ntd1998', features: ['zones'] });
    expect(gated.signals.every(s => !!s.contextFractalId && s.observation.fractalContext!.index < s.index)).toBe(true);
    expect(gated.signals.some(s => s.index === 39)).toBe(false);
});
test('NTD Balance green vs counter-zone selects one/two prior higher highs with explicit bounded lookback', () => {
    for (const counter of [false, true])
        for (const reflected of [false, true]) {
            const raw = balanceFixture(counter), source = reflected ? mirror(raw) : raw, p: ProfitunityOptions = { profile: 'ntd1998', features: ['balance'], balanceLookback: 2, gator: teeth, requireFractalContext: false };
            const r = profitunity(source, p);
            expect(r.signals.length).toBe(1);
            const s = r.signals[0];
            expect(s.kind).toBe('balance-break');
            expect(s.index).toBe(40);
            expect(s.sourceIndex).toBe(counter ? 38 : 39);
            expect(s.referenceIndices).toEqual(counter ? [39, 38] : [39]);
            expect(s.price).toBe((reflected ? -1 : 1) * (counter ? 118 : 115));
            expect(s.direction).toBe(reflected ? 'bearish' : 'bullish');
            expect(s.decisionZone).toBe(reflected ? (counter ? 'green' : 'red') : (counter ? 'red' : 'green'));
            expect(s.confirmedAt).toBe(2460);
            expect(s.stage).toBe('trigger');
            expect(s.observation.balanceLineEntry).toBe('experimental-mql5-closed-bar');
            if (counter) {
                expect(profitunity(source, { ...p, balanceLookback: 1 }).signals).toEqual([]);
                expect(s.decisionZone).not.toBe(s.observation.zone);
            }
            expect(profitunity(source, { ...p, requireFractalContext: true }).signals).toEqual([]);
            prefixes(source, p);
            prefixes({ ...source, bars: source.bars.map(b => ({ ...b, availableAt: 10000 })), asOf: 10000 }, p);
        }
});
test('Balance threshold equality/ticks/no higher second reference, current median cannot leak into open decision', () => {
    const source = balanceFixture(true), p: ProfitunityOptions = { profile: 'ntd1998', features: ['balance'], balanceLookback: 2, requireFractalContext: false, gator: teeth };
    expect(source.bars[40].open).toBeLessThan((source.bars[40].high + source.bars[40].low) / 2);
    expect(profitunity(source, p).signals.length).toBe(1);
    const badSecond = { ...source, bars: source.bars.map((b, i) => i === 38 ? { ...b, high: 114, low: b.high + b.low - 114 } : b) };
    expect(profitunity(badSecond, p).signals).toEqual([]);
    const equal = { ...source, bars: source.bars.map((b, i) => i === 40 ? { ...b, high: 118, close: 115 } : b) };
    expect(profitunity(equal, p).signals).toEqual([]);
    const tick = { ...equal, bars: equal.bars.map((b, i) => i === 40 ? { ...b, high: 118.1 } : b) };
    expect(profitunity(tick, { ...p, breakTicks: 1 }).signals.length).toBe(1);
    expect(profitunity(tick, { ...p, breakTicks: 2 }).signals).toEqual([]);
    expect(profitunity({ ...source, bars: source.bars.map((b, i) => ({ ...b, closed: i !== 40 })) }, p).signals).toEqual([]);
});
test('Balance cannot substitute unready AO/AC or flat colours for a known gray zone', () => {
    const early = fixture([[10, 30, -10, 10], [10, 20, 0, 10], [11, 31, 10, 20]]), p: ProfitunityOptions = { profile: 'ntd1998', features: ['balance'], balanceLookback: 2, requireFractalContext: false, gator: teeth };
    const r = profitunity(early, p);
    expect(r.signals).toEqual([]);
    expect(r.observations.every(o => !o.zoneReady)).toBe(true);
    const flat = fixture([...Array.from({ length: 38 }, () => [10, 11, 9, 10] as [
            number,
            number,
            number,
            number
        ]), [10, 30, -10, 10], [10, 20, 0, 10], [11, 31, 10, 20]]);
    expect(profitunity(flat, p).signals).toEqual([]);
    expect(profitunity(flat, p).observations[39].zoneReady).toBe(true);
});
