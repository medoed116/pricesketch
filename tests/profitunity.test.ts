import { expect, test } from 'bun:test';
import { profitunity as calculate, profitunityParameters, profitunityFamilies } from '../src/trading-intelligence/profitunity/engine';
import { calculateProfitunity, preflightProfitunity, profitunityLimits } from '../src/trading-intelligence/profitunity/transport';
import { defaultProfitunityConfig, restoreProfitunityConfig } from '../src/chart/profitunity-settings';
import { alligator, fractals, williamsOscillators } from '../src/chart/williams';
import { fixture, wise, wiseRows, mirror, expectedAo, expectedWise } from './fixtures/profitunity/manual';
import type { Row } from './fixtures/profitunity/manual';
import type { ProfitunityOptions } from '../src/trading-intelligence/profitunity/engine';
import type { SmcInput } from '../src/trading-intelligence/smc/contracts';
// В старых локальных примерах явно выбираем независимый профиль и standalone NTD-условия.
function profitunity(input: SmcInput, options: ProfitunityOptions = {}) {
    const features = options.features ?? [];
    const profile = options.profile ?? (features.some(f => ['ao', 'ac', 'zones', 'dimensions', 'balance'].includes(f)) ? 'ntd1998' : features.includes('divergent') ? 'profitunity2021' : 'tc2004');
    return calculate(input, { profile, ...(profile === 'ntd1998' ? { requireFractalContext: false } : {}), ...options });
}
test('Manual complete OHLC: first/second/third wise men and bullish/bearish mirrors, links and times', () => {
    for (const reflected of [false, true]) {
        const source = reflected ? mirror(wise) : wise, r = profitunity(source, { features: ['wise'] });
        expect(r.signals.map(({ kind, index, sourceIndex }) => ({ kind, index, sourceIndex }))).toEqual(expectedWise);
        for (const e of r.signals) {
            expect(e.direction).toBe(reflected ? 'bearish' : 'bullish');
            expect(e.confirmedAt).toBe((e.index + 1) * 60);
            expect(e.availableAt).toBe((e.index + 1) * 60);
            expect(e.time).toBe(e.index * 60);
            expect(e.sourceTime).toBe(e.sourceIndex * 60);
            expect(e.evidence).toBe('experimental-secondary-reconstruction');
            expect(e.observation).toBe(r.observations[e.index]);
        }
        const [one, confirmation, two, three] = r.signals;
        expect(confirmation.firstId).toBe(one.id);
        expect(two.firstConfirmationId).toBe(confirmation.id);
        expect(three.firstConfirmationId).toBe(confirmation.id);
        expect(one.lipsDistance).toBe(4);
        expect(one.lipsDistanceTicks).toBe(40);
        expect(two.firstId).toBe(one.id);
        expect(three.firstId).toBe(one.id);
        expect(three.secondId).toBe(two.id);
        expect(three.fractalConfirmationIndex).toBe(47);
        expect(three.price).toBe(reflected ? -130 : 130);
        expect(three.overlap).toBe(true);
        expect(three.gap).toBe(false);
        expect(r.observations[47][reflected ? 'fractalLow' : 'fractalHigh']!.index).toBe(45);
    }
});
test('Independent numerical Williams audit: rational AO, AC warmup, SMA seed/visible shift and strict fractals', () => {
    const r = profitunity(wise, { features: ['dimensions'] }), old = williamsOscillators(wise.bars);
    for (const e of expectedAo)
        expect(r.observations[e.index].ao!).toBeCloseTo(e.value, 11);
    expect(r.observations[32].ao).toBeUndefined();
    expect(r.observations[33].ao).toBe(0);
    expect(r.observations[36].ac).toBeUndefined();
    expect(r.observations[37].ac).toBe(0);
    expect(r.observations[19].jaw).toBeUndefined();
    expect(r.observations[20].jaw).toBe(100);
    expect(r.observations[11].teeth).toBeUndefined();
    expect(r.observations[12].teeth).toBe(100);
    expect(r.observations[6].lips).toBeUndefined();
    expect(r.observations[7].lips).toBe(100);
    const byTime = new Map(r.observations.map(o => [o.time, o]));
    for (const p of old.ao)
        expect(byTime.get(Number(p.time))!.ao).toBe(p.value);
    for (const p of old.ac)
        expect(byTime.get(Number(p.time))!.ac).toBe(p.value);
    for (const [key, period, shift] of [['jaw', 13, 8], ['teeth', 8, 5], ['lips', 5, 3]] as const)
        for (const p of alligator(wise.bars, period, shift))
            expect(byTime.get(Number(p.time))![key]).toBe(p.value);
    const rising = fixture(Array.from({ length: 21 }, (_, i) => [i + 1, i + 1, i + 1, i + 1] as Row));
    expect(alligator(rising.bars, 13, 8)[0].value).toBe(7);
    const f = fixture([[2, 3, 1, 2], [3, 4, 2, 3], [4, 5, 3, 4], [3, 4, 2, 3], [2, 3, 1, 2]]);
    expect(fractals(f.bars).filter(p => p.position === 'aboveBar').map(p => p.time)).toEqual([120]);
    const equal = { ...f, bars: f.bars.map((b, i) => i === 3 ? { ...b, high: 5 } : b) };
    expect(fractals(equal.bars).filter(p => p.position === 'aboveBar')).toEqual([]);
});
test('Divergent Bar is not generic Reversal/Pin: body colour irrelevant, midpoint strict, Gator side and angulation filters', () => {
    const p: ProfitunityOptions = { features: ['divergent'] };
    expect(profitunity(wise, p).signals.map(s => s.index)).toEqual([40]);
    const red = { ...wise, bars: wise.bars.map((b, i) => i === 40 ? { ...b, open: 95.5 } : b) };
    expect(profitunity(red, p).signals.length).toBe(1);
    const midpoint = { ...wise, bars: wise.bars.map((b, i) => i === 40 ? { ...b, close: 93 } : b) };
    expect(profitunity(midpoint, p).signals).toEqual([]);
    expect(profitunity(wise, { ...p, minLipsDistanceTicks: 40 }).signals.length).toBe(1);
    expect(profitunity(wise, { ...p, minLipsDistanceTicks: 41 }).signals).toEqual([]);
    expect(profitunity(wise, { ...p, requireOppositeAo: true, requireSquat: true }).signals.length).toBe(1);
    const zeroVolume = { ...wise, bars: wise.bars.map(b => ({ ...b, volume: 0 })) };
    expect(profitunity(zeroVolume, { ...p, requireSquat: true }).signals).toEqual([]);
    expect(profitunity(zeroVolume, p).observations.every(o => o.mfi === undefined && o.squat === undefined)).toBe(true);
    const early = fixture([[6, 7, 5, 6], [5.5, 6, 4, 5.5]]);
    expect(profitunity(early, p).signals).toEqual([]);
    expect(profitunity(early, { ...p, requireGator: false }).signals.length).toBe(1);
});
test('Three colours need four AO values; warmup, independent vs strict sequence, expiry and repeated run', () => {
    expect(profitunity({ ...wise, bars: wise.bars.slice(0, 43) }, { features: ['wise'] }).signals.map(s => s.kind)).toEqual(['wise-1', 'wise-1-break']);
    expect(profitunity(wise, { features: ['wise'], setupMaxAge: 3 }).signals.map(s => s.kind)).toEqual(['wise-1', 'wise-1-break']);
    expect(profitunity(wise, { features: ['wise'], firstBreakTicks: 1 }).signals.map(s => s.kind)).toEqual(['wise-1', 'wise-1-break', 'wise-2', 'wise-3']);
    expect(() => calculate(wise, { profile: 'tc2004', features: ['wise'], minLipsDistanceTicks: 41 })).toThrow();
    const noFirst = { ...wise, bars: wise.bars.map((b, i) => i === 40 ? { ...b, close: 93 } : b) };
    expect(profitunity(noFirst, { features: ['wise'] }).signals).toEqual([]);
    expect(profitunity(noFirst, { features: ['wise'], strictSequence: false }).signals.some(s => s.kind === 'wise-2')).toBe(true);
    expect(profitunity(wise, { features: ['wise'] }).signals.filter(s => s.kind === 'wise-2').length).toBe(1);
    const flat = fixture(Array.from({ length: 45 }, () => [100, 101, 99, 100] as Row));
    const r = profitunity(flat);
    expect(r.signals).toEqual([]);
    expect(r.observations[40].aoColour).toBe('neutral');
    expect(r.observations[40].acColour).toBe('neutral');
});
test('Confirmed fractal only, equal extrema, dual ambiguity, gap flags/filters and consumed levels', () => {
    const p: ProfitunityOptions = { features: ['fractals'], filterFractalTeeth: false, excludeGapBreaks: false };
    const source = fixture([[5, 6, 4, 5], [5, 7, 3, 5], [5, 10, 0, 5], [5, 7, 3, 5], [5, 6, 4, 5], [5, 11, -1, 5], [5, 12, -2, 5]]);
    const r = profitunity(source, p);
    expect(r.signals.map(s => [s.index, s.direction, s.sourceIndex, s.fractalConfirmationIndex])).toEqual([[5, 'bullish', 2, 4], [5, 'bearish', 2, 4]]);
    expect(profitunity(source, { ...p, features: ['wise'], strictSequence: false }).signals.filter(s => s.kind === 'wise-3')).toEqual([]);
    const gap = fixture([[5, 6, 4, 5], [5, 7, 3, 5], [5, 10, 0, 5], [5, 7, 3, 5], [5, 6, 4, 5], [12, 13, 11, 12]]);
    const event = profitunity(gap, p).signals[0];
    expect(event.gap).toBe(true);
    expect(event.overlap).toBe(false);
    expect(profitunity(gap, { ...p, excludeGapBreaks: true }).signals).toEqual([]);
    const equality = { ...source, bars: source.bars.map((b, i) => i === 5 ? { ...b, high: 10, low: 0 } : b) };
    expect(profitunity(equality, p).signals.map(s => s.index)).toEqual([6, 6]);
    expect(profitunity(source, { ...p, filterFractalTeeth: true }).signals).toEqual([]);
});
test('AO zero/saucer and AC/zone combinations use existing oscillator values and no open data', () => {
    const r = profitunity(wise, { features: ['ao', 'ac', 'zones', 'dimensions'] });
    expect(r.signals.find(s => s.kind === 'ao-zero' && s.direction === 'bullish')?.index).toBe(41);
    expect(r.signals.some(s => s.kind === 'ac')).toBe(true);
    expect(r.signals.some(s => s.kind === 'zone')).toBe(true);
    for (const s of r.signals.filter(s => s.kind === 'ac')) {
        const o = s.observation;
        expect(o.ac).not.toBe(0);
        expect(o.acColour).toBe(s.direction === 'bullish' ? 'green' : 'red');
    }
    for (const o of r.observations) {
        expect(o.balanceLineEntry).toBe('requires-lookback');
        if (o.zone !== 'neutral') {
            expect(o.aoColour).toBe(o.zone);
            expect(o.acColour).toBe(o.zone);
        }
    }
    expect(r.signals.some(s => String(s.kind).includes('balance'))).toBe(false);
    expect(r.evidenceStatus.booksComplete).toBe(false);
});
function prefixEquality(source: SmcInput, p: ProfitunityOptions) {
    const full = profitunity(source, p);
    for (let n = 0; n <= source.bars.length; n++) {
        const r = profitunity({ ...source, bars: source.bars.slice(0, n) }, p);
        expect(r.signals).toEqual(full.signals.filter(s => s.index < n));
        expect(r.observations).toEqual(full.observations.slice(0, r.processedBars));
    }
    for (const asOf of [0, 59, 60, 2039, 2040, 2399, 2400, 2459, 2460, 2639, 2640, 2939, 2940, 10000]) {
        const r = profitunity({ ...source, asOf }, p);
        expect(r.signals).toEqual(full.signals.filter(s => s.confirmedAt <= asOf && s.availableAt <= asOf));
        expect(r.observations).toEqual(full.observations.slice(0, r.processedBars));
    }
}
test('Every historical prefix/asOf, delayed/batch/open, mirrors and snapshot immutability', () => {
    for (const source of [wise, mirror(wise)]) {
        prefixEquality(source, {});
        prefixEquality({ ...source, bars: source.bars.map(b => ({ ...b, availableAt: 10000 })) }, {});
        prefixEquality({ ...source, bars: source.bars.map((b, i) => ({ ...b, availableAt: i === 20 ? 10000 : b.availableAt })) }, {});
        const open = { ...source, bars: source.bars.map((b, i) => ({ ...b, closed: i !== 43 })) };
        expect(profitunity(open).signals).toEqual(profitunity({ ...source, bars: source.bars.slice(0, 43) }).signals);
        const first = profitunity(source), copy = structuredClone(first);
        const last = source.bars.at(-1)!;
        profitunity({ ...source, bars: [...source.bars, { ...last, time: last.time + 60, closeTime: last.closeTime + 60, availableAt: last.availableAt + 60 }] });
        expect(first).toEqual(copy);
    }
});
test('Canonical parameters/ID, tick/version isolation, negative/small/large prices, gaps and irregular duration', () => {
    const p: ProfitunityOptions = { features: ['wise'], strictSequence: true }, base = profitunity(wise, p);
    expect(profitunity(wise, { strictSequence: true, features: ['wise'], gator: { lips: { shift: 3, period: 5 }, teeth: { shift: 5, period: 8 }, jaw: { shift: 8, period: 13 } } })).toEqual(base);
    expect(profitunity({ ...wise, asOf: wise.asOf + 1000 }, p)).toEqual(base);
    for (const context of [{ ...wise, tickSize: .2 }, { ...wise, version: '2' }])
        expect(profitunity(context, p).signals[0].id).not.toBe(base.signals[0].id);
    for (const factor of [1e-8, 1e6]) {
        const s = { ...wise, tickSize: wise.tickSize * factor, bars: wise.bars.map(b => ({ ...b, open: b.open * factor, high: b.high * factor, low: b.low * factor, close: b.close * factor })) };
        expect(profitunity(s, p).signals.map(s => [s.kind, s.index])).toEqual(expectedWise.map(s => [s.kind, s.index]));
    }
    const irregular = { ...wise, asOf: 1e7, bars: wise.bars.map((b, i) => ({ ...b, time: i * i * 100, closeTime: i * i * 100 + 30, availableAt: i * i * 100 + 30 })) };
    expect(profitunity(irregular, p).signals.map(s => s.index)).toEqual([40, 41, 44, 48]);
});
test('Runtime parameter/numerical validation, no arbitrary angulation threshold, empty results and old API untouched', () => {
    expect(profitunityParameters().minLipsDistanceTicks).toBeNull();
    expect(profitunityParameters().setupMaxAge).toBeNull();
    expect(profitunity(fixture([])).signals).toEqual([]);
    for (const p of [[], { features: ['bad'] }, { features: ['wise', 'wise'] }, { requireGator: 'yes' }, { gator: { jaw: { period: 0, shift: 8 }, teeth: { period: 8, shift: 5 }, lips: { period: 5, shift: 3 } } }, { breakTicks: Infinity }, { minLipsDistanceTicks: NaN }, { setupMaxAge: 0 }])
        expect(() => profitunityParameters(p as any)).toThrow();
    expect(() => profitunityParameters({ breakTicks: 2 }, 1e308)).toThrow();
    const overflow = { ...wise, bars: wise.bars.map(b => ({ ...b, open: 1e308, high: 1.1e308, low: 9e307, close: 1e308 })) };
    expect(() => profitunity(overflow)).toThrow('Non-finite');
});
test('Structured clone full graph/aliases, disabled families, payload refusal/recovery and persistent configuration', () => {
    const jobs = [{ family: 'wise' as const, options: {}, observations: true }];
    const result = calculateProfitunity(structuredClone({ requestId: 1, input: wise, jobs }));
    expect(result.ok).toBe(true);
    if (result.ok) {
        const entry = result.entries[0];
        const batch = profitunity(wise, { features: ['wise'] });
        expect(entry.signals).toEqual(batch.signals);
        expect(entry.observations).toEqual(batch.observations);
        for (const s of entry.signals)
            expect(s.observation).toBe(entry.observations[s.index]);
        const copy = structuredClone(entry);
        copy.signals[0].price = 0;
        expect(entry.signals[0].price).not.toBe(0);
        expect(Object.hasOwn(entry.observations[0], 'jaw')).toBe(true);
    }
    expect(calculateProfitunity({ requestId: 2, input: wise, jobs: [] })).toEqual({ requestId: 2, ok: true, entries: [] });
    const huge = fixture(Array.from({ length: profitunityLimits.bars + 1 }, () => [100, 101, 99, 100] as Row));
    expect(() => preflightProfitunity(huge, jobs)).toThrow('лимит');
    expect(calculateProfitunity(null as any).ok).toBe(false);
    expect(calculateProfitunity({ requestId: 3, input: wise, jobs: [{ ...jobs[0], options: { breakTicks: -1 } }] }).ok).toBe(false);
    expect(calculateProfitunity({ requestId: 4, input: wise, jobs }).ok).toBe(true);
    const d = defaultProfitunityConfig(), saved = { ...d, enabled: true, bullish: '#123456', options: { setupMaxAge: 10 } };
    expect(restoreProfitunityConfig(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
    expect(restoreProfitunityConfig({ enabled: 'yes', markerSize: Infinity, bullish: 'red' })).toEqual(d);
});
import { fromAoTargets, fromAcTargets } from './fixtures/profitunity/manual';
test('Independent complete OHLC construction: AO saucer/zero/twin peaks with exact expected chronology and mirrors', () => {
    const targets = [-5, -8, -4, -6, -2, 2, 3, 1, 2, 5, 3, 4, 2], source = fromAoTargets(targets);
    const expected = [['ao-saucer', 'bearish', 37, 35], ['ao-twin', 'bullish', 38, 37], ['ao-zero', 'bullish', 39, 39], ['ao-saucer', 'bullish', 42, 40], ['ao-saucer', 'bullish', 45, 43], ['ao-twin', 'bearish', 46, 45]];
    for (const reflected of [false, true]) {
        const r = profitunity(reflected ? mirror(source) : source, { features: ['ao'] });
        for (let i = 0; i < targets.length; i++)
            expect(r.observations[34 + i].ao!).toBeCloseTo((reflected ? -1 : 1) * targets[i], 9);
        expect(r.signals.map(s => [s.kind, s.direction, s.index, s.sourceIndex])).toEqual(expected.map(([kind, direction, index, sourceIndex]) => [kind, reflected ? (direction === 'bullish' ? 'bearish' : 'bullish') : direction, index, sourceIndex]));
        expect(r.signals.filter(s => s.kind === 'ao-twin').map(s => [s.comparisonIndex, s.sourceIndex])).toEqual([[35, 37], [43, 45]]);
        prefixEquality(reflected ? mirror(source) : source, { features: ['ao'] });
    }
});
test('AC independent 2/3-colour rules, threshold reduction on sign crossing, one signal per continuous run, mirrored', () => {
    for (const [targets, events] of [
        [[1, 2, 3, 1, .5, .25], [[39, 'bullish'], [43, 'bearish']]],
        [[-4, -3, -2, 1], [[41, 'bullish']]],
        [[-4, -3, -2, -1, 1], [[41, 'bullish']]],
        [[-1, -2, -3], [[39, 'bearish']]],
    ] as [
        number[],
        [
            number,
            string
        ][]
    ][]) {
        for (const reflected of [false, true]) {
            const raw = fromAcTargets(targets), source = reflected ? mirror(raw) : raw, r = profitunity(source, { features: ['ac'] });
            for (let i = 0; i < targets.length; i++)
                expect(r.observations[38 + i].ac!).toBeCloseTo((reflected ? -1 : 1) * targets[i], 8);
            expect(r.signals.map(s => [s.index, s.direction])).toEqual(events.map(([index, d]) => [index, reflected ? (d === 'bullish' ? 'bearish' : 'bullish') : d]));
            prefixEquality(source, { features: ['ac'] });
        }
    }
});
test('Opposite divergent bar replaces wise context while an independent valid old fractal can still break', () => {
    const source = { ...wise, bars: wise.bars.map((b, i) => i === 44 ? { ...b, open: 125, high: 126, low: 124, close: 124.5 } : b) };
    const r = profitunity(source, { features: ['wise', 'fractals'] });
    expect(r.signals.some(s => s.kind === 'wise-1' && s.index === 44 && s.direction === 'bearish')).toBe(true);
    expect(r.signals.filter(s => s.kind === 'wise-3')).toEqual([]);
    expect(r.signals.filter(s => s.kind === 'fractal-break').map(s => [s.index, s.sourceIndex, s.direction])).toEqual([[48, 45, 'bullish']]);
    prefixEquality(source, { features: ['wise', 'fractals'] });
});
test('Teeth is checked at decision time; a filtered first attack cannot reappear after the line moves back', () => {
    const rows = [...wiseRows.slice(0, 48), [135, 140, 130, 135], [129, 132, 126, 129]] as Row[];
    const source = fixture(rows), gator = { jaw: { period: 13, shift: 8 }, teeth: { period: 1, shift: 0 }, lips: { period: 5, shift: 3 } };
    expect(profitunity(source, { features: ['fractals'], gator, filterFractalTeeth: true }).signals).toEqual([]);
    expect(profitunity(source, { features: ['fractals'], gator, filterFractalTeeth: false }).signals.map(s => [s.index, s.price])).toEqual([[48, 130]]);
});
test('Output budget rejects the entire payload before publication and recovery accepts a small valid request', () => {
    const raw = fixture(Array.from({ length: 1000 }, (_, i) => i % 2 ? [9, 11, -1, 1] : [9, 10, 0, 9]) as Row[]), source = { ...raw, symbol: 'X'.repeat(4000) };
    const jobs = [{ family: 'divergent' as const, options: { requireGator: false }, observations: false }];
    const result = calculateProfitunity({ requestId: 9, input: source, jobs });
    expect(result.ok).toBe(false);
    expect(result).not.toHaveProperty('entries');
    if (!result.ok)
        expect(result.error).toContain('бюджет');
    expect(calculateProfitunity({ requestId: 10, input: wise, jobs: [{ ...jobs[0], options: {} }] }).ok).toBe(true);
});
test('Legacy fractional flat arithmetic does not manufacture coloured runs or signals', () => {
    for (const price of [.1, .3, -.1, 1e-8, 1e8]) {
        const source = fixture(Array.from({ length: 80 }, () => [price, price, price, price] as Row));
        source.tickSize = Math.max(Math.abs(price) * 1e-4, 1e-12);
        const r = profitunity(source);
        expect(r.signals).toEqual([]);
        expect(r.observations.every(o => o.aoColour === 'neutral' && o.acColour === 'neutral')).toBe(true);
    }
});
