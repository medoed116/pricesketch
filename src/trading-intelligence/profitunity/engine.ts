import { alligator, fractals, williamsOscillators } from '../../chart/williams';
import { closedPrefix, epsilon, identity, nonnegative, positiveInteger, validateInput } from '../smc/contracts';
import type { EventTime, SmcInput } from '../smc/contracts';
import { profileFeatures, profitunityFamilies, profitunityProfiles, supports } from './profiles';
import type { ProfitunityFamily, ProfitunityProfile } from './profiles';
export { profitunityFamilies, defaultProfile } from './profiles';
export type { ProfitunityFamily, ProfitunityProfile } from './profiles';
export type Side = 'bullish' | 'bearish';
export type Colour = 'green' | 'red' | 'neutral';
export interface GatorLine {
    period: number;
    shift: number;
}
export interface ProfitunityOptions {
    profile?: ProfitunityProfile;
    balanceLookback?: number | null;
    zoneLimit?: 6 | 8 | null;
    requireFractalContext?: boolean;
    firstBreakTicks?: number;
    features?: readonly ProfitunityFamily[];
    gator?: {
        jaw: GatorLine;
        teeth: GatorLine;
        lips: GatorLine;
    };
    requireGator?: boolean;
    requireOppositeAo?: boolean;
    requireSquat?: boolean;
    minLipsDistanceTicks?: number | null;
    filterFractalTeeth?: boolean;
    excludeGapBreaks?: boolean;
    breakTicks?: number;
    strictSequence?: boolean;
    setupMaxAge?: number | null;
}
export function profitunityParameters(supplied: ProfitunityOptions = {}, tickSize = 1) {
    if (!supplied || typeof supplied !== 'object' || Array.isArray(supplied) || !Number.isFinite(tickSize) || tickSize <= 0)
        throw new RangeError('Invalid Profitunity context');
    const profile = supplied.profile ?? 'tc2004';
    if (!profitunityProfiles.includes(profile))
        throw new RangeError('Invalid Profitunity profile');
    const requested = supplied.features ?? [...profileFeatures[profile]].filter(k => k !== 'balance');
    if (!Array.isArray(requested) || !Array.from(requested).every(k => profitunityFamilies.includes(k)) || new Set(requested).size !== requested.length)
        throw new RangeError('Invalid Profitunity features');
    const features = profitunityFamilies.filter(k => (requested as readonly string[]).includes(k));
    if (features.some(f => !supports(profile, f)))
        throw new RangeError('Feature belongs to a different Profitunity edition');
    const line = (x: GatorLine) => {
        positiveInteger(x.period);
        if (!Number.isSafeInteger(x.shift) || x.shift < 0)
            throw new RangeError('Invalid Gator shift');
        return { period: x.period, shift: x.shift };
    };
    const gator = supplied.gator ?? { jaw: { period: 13, shift: 8 }, teeth: { period: 8, shift: 5 }, lips: { period: 5, shift: 3 } };
    const normalizedGator = { jaw: line(gator.jaw), teeth: line(gator.teeth), lips: line(gator.lips) };
    const bool = (key: keyof ProfitunityOptions, fallback: boolean) => {
        const v = supplied[key];
        if (v !== undefined && typeof v !== 'boolean')
            throw new RangeError(`Invalid ${key}`);
        return v === undefined ? fallback : v as boolean;
    };
    const minLipsDistanceTicks = supplied.minLipsDistanceTicks ?? null, setupMaxAge = supplied.setupMaxAge ?? null, breakTicks = supplied.breakTicks ?? 0;
    if (minLipsDistanceTicks !== null) {
        nonnegative(minLipsDistanceTicks);
        nonnegative(minLipsDistanceTicks * tickSize);
    }
    if (setupMaxAge !== null)
        positiveInteger(setupMaxAge);
    nonnegative(breakTicks);
    nonnegative(breakTicks * tickSize);
    const firstBreakTicks = supplied.firstBreakTicks ?? 0, balanceLookback = supplied.balanceLookback ?? null;
    const zoneLimit = supplied.zoneLimit === undefined ? 6 : supplied.zoneLimit;
    nonnegative(firstBreakTicks);
    nonnegative(firstBreakTicks * tickSize);
    if (balanceLookback !== null)
        positiveInteger(balanceLookback);
    if (zoneLimit !== null && zoneLimit !== 6 && zoneLimit !== 8)
        throw new RangeError('Zone limit: 6, 8 or experimental null');
    if (profile !== 'ntd1998' && balanceLookback !== null)
        throw new RangeError('Balance Line belongs to NTD1998');
    if (features.includes('balance') && balanceLookback === null)
        throw new RangeError('Задайте глубину поиска Balance Line; источник не определяет default');
    if (profile !== 'profitunity2021' && (minLipsDistanceTicks !== null || supplied.requireSquat === true))
        throw new RangeError('Distance/Squat filter belongs to Profitunity2021');
    if (profile !== 'tc2004' && firstBreakTicks !== 0)
        throw new RangeError('First wise man belongs to TC2004');
    return { profile, firstBreakTicks, balanceLookback, zoneLimit, requireFractalContext: bool('requireFractalContext', profile === 'ntd1998'), features, gator: normalizedGator, requireGator: bool('requireGator', true), requireOppositeAo: bool('requireOppositeAo', false), requireSquat: bool('requireSquat', false), minLipsDistanceTicks, filterFractalTeeth: bool('filterFractalTeeth', true), excludeGapBreaks: bool('excludeGapBreaks', true), breakTicks, strictSequence: bool('strictSequence', true), setupMaxAge };
}
export interface ProfitunityObservation extends EventTime {
    time: number;
    jaw?: number;
    teeth?: number;
    lips?: number;
    ao?: number;
    ac?: number;
    aoColour: Colour;
    acColour: Colour;
    zone: Colour;
    zoneReady: boolean;
    mfi?: number;
    squat?: boolean;
    profile: ProfitunityProfile;
    balanceLineEntry: 'not-applicable' | 'requires-lookback' | 'experimental-mql5-closed-bar';
    fractalContext?: {
        id: string;
        index: number;
        direction: Side;
    };
    fractalHigh?: {
        id: string;
        index: number;
        price: number;
        confirmationIndex: number;
    };
    fractalLow?: {
        id: string;
        index: number;
        price: number;
        confirmationIndex: number;
    };
}
export type ProfitunitySignalKind = 'divergent' | 'wise-1' | 'wise-1-break' | 'wise-1-cancelled' | 'wise-1-ambiguous' | 'wise-2' | 'wise-3' | 'fractal-break' | 'ao-zero' | 'ao-saucer' | 'ao-twin' | 'ac' | 'zone' | 'balance-break';
export interface ProfitunitySignal extends EventTime {
    id: string;
    kind: ProfitunitySignalKind;
    direction: Side;
    time: number;
    price: number;
    sourceIndex: number;
    sourceTime: number;
    comparisonIndex?: number;
    profile: ProfitunityProfile;
    stage: 'setup' | 'trigger' | 'observation';
    evidence: 'experimental-secondary-reconstruction' | 'experimental-mql5-reconstruction' | 'platform-definition' | 'project-observation';
    contextFractalId?: string;
    referenceIndices?: number[];
    decisionZone?: Colour;
    decisionTeeth?: number;
    observation: ProfitunityObservation;
    lipsDistance?: number;
    lipsDistanceTicks?: number;
    firstId?: string;
    firstConfirmationId?: string;
    secondId?: string;
    fractalId?: string;
    fractalConfirmationIndex?: number;
    overlap?: boolean;
    gap?: boolean;
}
interface Level {
    id: string;
    index: number;
    price: number;
    confirmationIndex: number;
    qualified: boolean;
}
export function profitunity(input: SmcInput, supplied: ProfitunityOptions = {}) {
    validateInput(input);
    const parameters = profitunityParameters(supplied, input.tickSize), prefix = closedPrefix(input), bars = input.bars.slice(0, prefix.length);
    const config = { schema: 'profitunity-research-v2', tickSize: input.tickSize, ...parameters }, key = (suffix: string) => identity(input, config, suffix);
    const maps = {} as Record<'jaw' | 'teeth' | 'lips', Map<number, number>>;
    for (const name of ['jaw', 'teeth', 'lips'] as const)
        maps[name] = new Map(alligator(bars, parameters.gator[name].period, parameters.gator[name].shift).map(p => [Number(p.time), p.value]));
    const oscillator = williamsOscillators(bars), ao = new Map(oscillator.ao.map(p => [Number(p.time), p.value])), ac = new Map(oscillator.ac.map(p => [Number(p.time), p.value]));
    const indices = new Map(bars.map((b, i) => [b.time, i])), confirmations = new Map<number, {
        index: number;
        price: number;
        direction: Side;
    }[]>();
    for (const f of fractals(bars)) {
        const index = indices.get(Number(f.time))!, confirmationIndex = index + 2;
        const list = confirmations.get(confirmationIndex) ?? [];
        list.push({ index, price: f.price, direction: f.position === 'aboveBar' ? 'bullish' : 'bearish' });
        confirmations.set(confirmationIndex, list);
    }
    const signals: ProfitunitySignal[] = [], observations: ProfitunityObservation[] = [];
    let upper: Level | undefined, lower: Level | undefined;
    let setup: {
        first: ProfitunitySignal;
        confirmed?: ProfitunitySignal;
        second?: ProfitunitySignal;
    } | undefined;
    let fractalContext: {
        id: string;
        index: number;
        direction: Side;
    } | undefined;
    let zoneGreen = 0, zoneRed = 0;
    const consumedBalances = new Set<string>();
    let acBuyEmitted = false, acSellEmitted = false;
    let aoGreen = 0, aoRed = 0, acGreen = 0, acRed = 0, negativeTrough: {
        index: number;
        value: number;
    } | undefined, positivePeak: {
        index: number;
        value: number;
    } | undefined;
    const has = (family: ProfitunityFamily) => parameters.features.includes(family);
    for (let i = 0; i < bars.length; i++) {
        const bar = bars[i], prior = bars[i - 1], a = ao.get(bar.time), c = ac.get(bar.time), prev = observations[i - 1], old = observations[i - 2];
        const jaw = maps.jaw.get(bar.time), teeth = maps.teeth.get(bar.time), lips = maps.lips.get(bar.time);
        const e = epsilon(input, bar.high, bar.low, bar.close, jaw ?? 0, teeth ?? 0, lips ?? 0);
        if ([a, c, jaw, teeth, lips].some(v => v !== undefined && !Number.isFinite(v)))
            throw new RangeError('Non-finite Williams calculation');
        // Цвет — строгое изменение, ровное значение не подменяется зелёным.
        const colour = (value: number | undefined, previous: number | undefined): Colour => value === undefined || previous === undefined || value === previous ? 'neutral' : value > previous ? 'green' : 'red';
        const aoColour = colour(a, prev?.ao), acColour = colour(c, prev?.ac), zone = aoColour === acColour ? aoColour : 'neutral';
        const mfi = bar.volume > 0 ? (bar.high - bar.low) / bar.volume : undefined;
        if (mfi !== undefined && !Number.isFinite(mfi))
            throw new RangeError('Non-finite BW MFI');
        const squat = mfi === undefined || prev?.mfi === undefined ? undefined : mfi < prev.mfi && bar.volume > prior.volume;
        const observation: ProfitunityObservation = { index: i, time: bar.time, confirmedAt: bar.closeTime, availableAt: prefix.arrivals[i], jaw, teeth, lips, ao: a, ac: c, aoColour, acColour, zone, zoneReady: a !== undefined && c !== undefined && prev?.ao !== undefined && prev?.ac !== undefined, mfi, squat, profile: parameters.profile, balanceLineEntry: parameters.profile !== 'ntd1998' ? 'not-applicable' : parameters.balanceLookback === null ? 'requires-lookback' : 'experimental-mql5-closed-bar', fractalContext };
        observations.push(observation);
        aoGreen = aoColour === 'green' ? aoGreen + 1 : 0;
        aoRed = aoColour === 'red' ? aoRed + 1 : 0;
        acGreen = acColour === 'green' ? acGreen + 1 : 0;
        acRed = acColour === 'red' ? acRed + 1 : 0;
        zoneGreen = zone === 'green' ? zoneGreen + 1 : 0;
        zoneRed = zone === 'red' ? zoneRed + 1 : 0;
        if (acColour !== 'green')
            acBuyEmitted = false;
        if (acColour !== 'red')
            acSellEmitted = false;
        const emit = (kind: ProfitunitySignalKind, direction: Side, sourceIndex = i, links: Partial<ProfitunitySignal> = {}): ProfitunitySignal => {
            const event: ProfitunitySignal = { id: key(`${kind}/${direction}/${bar.time}/${sourceIndex}`), kind, direction, index: i, time: bar.time, price: direction === 'bullish' ? bar.low : bar.high, sourceIndex, sourceTime: bars[sourceIndex].time, confirmedAt: bar.closeTime, availableAt: prefix.arrivals[i], profile: parameters.profile, stage: kind === 'wise-1' || kind === 'divergent' || kind.startsWith('ao-') || kind === 'ac' || kind === 'wise-2' ? 'setup' : kind === 'wise-1-cancelled' || kind === 'wise-1-ambiguous' ? 'observation' : 'trigger', evidence: kind.startsWith('wise') || kind === 'divergent' ? 'experimental-secondary-reconstruction' : kind === 'zone' || kind === 'balance-break' ? 'experimental-mql5-reconstruction' : 'platform-definition', observation, ...links };
            signals.push(event);
            return event;
        };
        if (setup && parameters.setupMaxAge !== null && i - setup.first.index > parameters.setupMaxAge)
            setup = undefined;
        // Подтверждение I проверяется только на последующих закрытых барах.
        if (has('wise') && setup && !setup.confirmed && setup.first.index < i) {
            const first = setup.first, source = bars[first.index], up = first.direction === 'bullish';
            const entry = up ? source.high : source.low;
            const distance = up ? bar.high - entry : entry - bar.low;
            const crossed = distance > e && distance + e >= parameters.firstBreakTicks * input.tickSize;
            const invalid = up ? bar.low < source.low - e : bar.high > source.high + e;
            const gap = up ? bar.low > entry + e : bar.high < entry - e;
            if (invalid) {
                emit(crossed ? 'wise-1-ambiguous' : 'wise-1-cancelled', first.direction, first.index, { firstId: first.id });
                setup = undefined;
            }
            else if (crossed) {
                if (gap && parameters.excludeGapBreaks) {
                    emit('wise-1-cancelled', first.direction, first.index, { firstId: first.id, gap: true, overlap: false });
                    setup = undefined;
                }
                else
                    setup.confirmed = emit('wise-1-break', first.direction, first.index, { firstId: first.id, price: entry, gap, overlap: !gap });
            }
        }
        const directions: Side[] = [];
        if (prior && bar.high - bar.low > e) {
            const mid = bar.low + (bar.high - bar.low) / 2;
            if (bar.low < prior.low - e && bar.close > mid + e)
                directions.push('bullish');
            if (bar.high > prior.high + e && bar.close < mid - e)
                directions.push('bearish');
        }
        const divergent = directions.filter(direction => {
            const gatorReady = jaw !== undefined && teeth !== undefined && lips !== undefined;
            if (parameters.requireGator && (!gatorReady || (direction === 'bullish' ? bar.high >= Math.min(jaw!, teeth!, lips!) - e : bar.low <= Math.max(jaw!, teeth!, lips!) + e)))
                return false;
            if (parameters.requireOppositeAo && (direction === 'bullish' ? aoColour !== 'red' : aoColour !== 'green'))
                return false;
            if (parameters.requireSquat && !squat)
                return false;
            if (parameters.minLipsDistanceTicks !== null) {
                if (lips === undefined)
                    return false;
                const distance = direction === 'bullish' ? lips - bar.high : bar.low - lips;
                if (distance + e < parameters.minLipsDistanceTicks * input.tickSize)
                    return false;
            }
            return true;
        });
        const breaks: {
            direction: Side;
            level: Level;
            gap: boolean;
            overlap: boolean;
        }[] = [];
        for (const direction of ['bullish', 'bearish'] as const) {
            const level = direction === 'bullish' ? upper : lower;
            if (!level)
                continue;
            const distance = direction === 'bullish' ? bar.high - level.price : level.price - bar.low;
            if (distance <= e || distance + e < parameters.breakTicks * input.tickSize)
                continue;
            // Первое проникновение расходует уровень, даже если текущий фильтр не пропускает сигнал.
            if (direction === 'bullish')
                upper = undefined;
            else
                lower = undefined;
            const gap = direction === 'bullish' ? bar.low > level.price + e : bar.high < level.price - e;
            const overlap = bar.low <= level.price + e && bar.high >= level.price - e;
            const qualified = !parameters.filterFractalTeeth || level.qualified && teeth !== undefined && (direction === 'bullish' ? level.price > teeth + e : level.price < teeth - e);
            if (qualified && (!parameters.excludeGapBreaks || !gap))
                breaks.push({ direction, level, gap, overlap });
        }
        for (const b of breaks) {
            const links = { fractalId: b.level.id, fractalConfirmationIndex: b.level.confirmationIndex, price: b.level.price, overlap: b.overlap, gap: b.gap };
            if (has('fractals'))
                emit('fractal-break', b.direction, b.level.index, links);
            if (has('wise') && breaks.length === 1 && !divergent.some(d => d !== b.direction) && (parameters.strictSequence ? setup?.second && setup.first.direction === b.direction && setup.second.index < i : true)) {
                emit('wise-3', b.direction, b.level.index, { ...links, firstId: setup?.first.id, firstConfirmationId: setup?.confirmed?.id, secondId: setup?.second?.id });
                setup = undefined;
            }
        }
        if (has('wise'))
            for (const direction of ['bullish', 'bearish'] as const) {
                const streak = direction === 'bullish' ? aoGreen : aoRed;
                if ((parameters.strictSequence ? streak >= 3 && setup?.confirmed && !setup.second && setup.first.direction === direction && setup.confirmed.index < i - 2 : streak === 3)) {
                    const second = emit('wise-2', direction, i - 2, { firstId: setup?.first.id, firstConfirmationId: setup?.confirmed?.id });
                    if (setup)
                        setup.second = second;
                }
            }
        for (const direction of divergent) {
            const distance = lips === undefined ? undefined : direction === 'bullish' ? lips - bar.high : bar.low - lips;
            const ticks = distance === undefined ? undefined : distance / input.tickSize;
            if (ticks !== undefined && !Number.isFinite(ticks))
                throw new RangeError('Non-finite angulation tick distance');
            const links = { lipsDistance: distance, lipsDistanceTicks: ticks };
            if (has('divergent'))
                emit('divergent', direction, i, links);
            if (has('wise')) {
                const first = emit('wise-1', direction, i, links);
                setup = { first };
            }
        }
        if (has('ao') && a !== undefined && prev?.ao !== undefined) {
            if (prev.ao < 0 && a > 0)
                emit('ao-zero', 'bullish');
            if (prev.ao > 0 && a < 0)
                emit('ao-zero', 'bearish');
            if (old?.ao !== undefined) {
                if (old.ao > 0 && prev.ao > 0 && a > 0 && prev.ao < old.ao && a > prev.ao)
                    emit('ao-saucer', 'bullish', i - 2);
                if (old.ao < 0 && prev.ao < 0 && a < 0 && prev.ao > old.ao && a < prev.ao)
                    emit('ao-saucer', 'bearish', i - 2);
                if (a < 0 && prev.ao < 0 && old.ao < 0 && prev.ao < old.ao && prev.ao < a) {
                    if (negativeTrough && prev.ao > negativeTrough.value)
                        emit('ao-twin', 'bullish', i - 1, { comparisonIndex: negativeTrough.index });
                    negativeTrough = { index: i - 1, value: prev.ao };
                }
                if (a > 0 && prev.ao > 0 && old.ao > 0 && prev.ao > old.ao && prev.ao > a) {
                    if (positivePeak && prev.ao < positivePeak.value)
                        emit('ao-twin', 'bearish', i - 1, { comparisonIndex: positivePeak.index });
                    positivePeak = { index: i - 1, value: prev.ao };
                }
            }
        }
        if (a !== undefined && a >= 0)
            negativeTrough = undefined;
        if (a !== undefined && a <= 0)
            positivePeak = undefined;
        if (has('ac') && c !== undefined) {
            if (!acBuyEmitted && (c > 0 && acGreen >= 2 || c < 0 && acGreen >= 3)) {
                emit('ac', 'bullish');
                acBuyEmitted = true;
            }
            if (!acSellEmitted && (c < 0 && acRed >= 2 || c > 0 && acRed >= 3)) {
                emit('ac', 'bearish');
                acSellEmitted = true;
            }
        }
        const contextAllows = (direction: Side) => !parameters.requireFractalContext || fractalContext?.direction === direction;
        if (has('zones') && prior && zone !== 'neutral') {
            const direction: Side = zone === 'green' ? 'bullish' : 'bearish', count = zone === 'green' ? zoneGreen : zoneRed;
            if (count >= 2 && (parameters.zoneLimit === null || count <= parameters.zoneLimit) && (direction === 'bullish' ? bar.close > prior.close + e : bar.close < prior.close - e) && contextAllows(direction))
                emit('zone', direction, i - 1, { contextFractalId: fractalContext?.id });
        }
        if (has('balance') && prior && prev.zoneReady && prev.aoColour !== 'neutral' && prev.acColour !== 'neutral' && parameters.balanceLookback !== null) {
            // Уровень зависит от прежних биржевых баров и текущего open; фактическое получение учтено в availableAt.
            const decisionTeeth = maps.teeth.get(parameters.gator.teeth.shift === 0 ? prior.time : bar.time), decisionZone = prev.zone;
            if (decisionTeeth !== undefined)
                for (const direction of ['bullish', 'bearish'] as const) {
                    const up = direction === 'bullish';
                    if (!contextAllows(direction) || (up ? bar.open <= decisionTeeth + e : bar.open >= decisionTeeth - e))
                        continue;
                    const needed = decisionZone === (up ? 'green' : 'red') ? 1 : 2;
                    let price = bar.open;
                    const references: number[] = [];
                    for (let j = i - 1; j >= Math.max(0, i - parameters.balanceLookback) && references.length < needed; j--) {
                        const value = up ? bars[j].high : bars[j].low;
                        if (up ? value > price + e && value > decisionTeeth + e : value < price - e && value < decisionTeeth - e) {
                            price = value;
                            references.push(j);
                        }
                    }
                    if (references.length !== needed)
                        continue;
                    const sourceIndex = references.at(-1)!, consumed = `${direction}/${needed}/${sourceIndex}`;
                    const distance = up ? bar.high - price : price - bar.low;
                    if (!consumedBalances.has(consumed) && distance > e && distance + e >= parameters.breakTicks * input.tickSize) {
                        consumedBalances.add(consumed);
                        emit('balance-break', direction, sourceIndex, { price, referenceIndices: references, decisionZone, decisionTeeth, contextFractalId: fractalContext?.id, overlap: true, gap: false });
                    }
                }
        }
        if (breaks.length === 1)
            fractalContext = { id: key(`fractal-break/${breaks[0].direction}/${bar.time}/${breaks[0].level.index}`), index: i, direction: breaks[0].direction };
        else if (breaks.length > 1)
            fractalContext = undefined;
        // Уровни подтверждения текущего бара поступают после всех его пробоев.
        for (const f of confirmations.get(i) ?? []) {
            const level: Level = { id: key(`fractal/${f.direction}/${bars[f.index].time}`), index: f.index, price: f.price, confirmationIndex: i, qualified: teeth !== undefined && (f.direction === 'bullish' ? f.price > teeth + e : f.price < teeth - e) };
            if (f.direction === 'bullish')
                upper = level;
            else
                lower = level;
        }
        observation.fractalHigh = upper;
        observation.fractalLow = lower;
    }
    return { parameters, processedBars: bars.length, signals, observations, evidenceStatus: {
            profile: parameters.profile, experimental: true, booksComplete: false,
            wiseMen: parameters.profile === 'tc2004' ? 'experimental-secondary-reconstruction' : 'not-applicable',
            angulation: parameters.profile === 'profitunity2021' ? 'official-distance-concept-2021' : 'unverified-or-not-applicable',
            distanceAnchor: 'nearest-bar-edge-project-convention',
            balanceLineEntry: parameters.profile === 'ntd1998' ? 'experimental-mql5-139' : 'not-applicable'
        } };
}
