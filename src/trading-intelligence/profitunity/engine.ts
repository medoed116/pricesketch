import { alligator, fractals, williamsOscillators } from '../../chart/williams';
import { closedPrefix, epsilon, identity, nonnegative, positiveInteger, validateInput } from '../smc/contracts';
import type { EventTime, SmcInput } from '../smc/contracts';
export const profitunityFamilies = ['divergent', 'wise', 'fractals', 'ao', 'ac', 'zones', 'dimensions'] as const;
export type ProfitunityFamily = typeof profitunityFamilies[number];
export type Side = 'bullish' | 'bearish';
export type Colour = 'green' | 'red' | 'neutral';
export interface GatorLine {
    period: number;
    shift: number;
}
export interface ProfitunityOptions {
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
    const requested = supplied.features ?? [...profitunityFamilies];
    if (!Array.isArray(requested) || !Array.from(requested).every(k => profitunityFamilies.includes(k)) || new Set(requested).size !== requested.length)
        throw new RangeError('Invalid Profitunity features');
    const features = profitunityFamilies.filter(k => requested.includes(k));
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
    return { features, gator: normalizedGator, requireGator: bool('requireGator', true), requireOppositeAo: bool('requireOppositeAo', false), requireSquat: bool('requireSquat', false), minLipsDistanceTicks, filterFractalTeeth: bool('filterFractalTeeth', true), excludeGapBreaks: bool('excludeGapBreaks', true), breakTicks, strictSequence: bool('strictSequence', true), setupMaxAge };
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
    mfi?: number;
    squat?: boolean;
    balanceLineEntry: 'unverified';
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
export type ProfitunitySignalKind = 'divergent' | 'wise-1' | 'wise-2' | 'wise-3' | 'fractal-break' | 'ao-zero' | 'ao-saucer' | 'ao-twin' | 'ac' | 'zone';
export interface ProfitunitySignal extends EventTime {
    id: string;
    kind: ProfitunitySignalKind;
    direction: Side;
    time: number;
    price: number;
    sourceIndex: number;
    sourceTime: number;
    comparisonIndex?: number;
    evidence: 'secondary-reconstruction' | 'platform-definition' | 'project-observation';
    observation: ProfitunityObservation;
    lipsDistance?: number;
    lipsDistanceTicks?: number;
    firstId?: string;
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
    const config = { schema: 'profitunity-research-v1', tickSize: input.tickSize, ...parameters }, key = (suffix: string) => identity(input, config, suffix);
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
        second?: ProfitunitySignal;
    } | undefined;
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
        const observation: ProfitunityObservation = { index: i, time: bar.time, confirmedAt: bar.closeTime, availableAt: prefix.arrivals[i], jaw, teeth, lips, ao: a, ac: c, aoColour, acColour, zone, mfi, squat, balanceLineEntry: 'unverified' };
        observations.push(observation);
        aoGreen = aoColour === 'green' ? aoGreen + 1 : 0;
        aoRed = aoColour === 'red' ? aoRed + 1 : 0;
        acGreen = acColour === 'green' ? acGreen + 1 : 0;
        acRed = acColour === 'red' ? acRed + 1 : 0;
        if (acColour !== 'green')
            acBuyEmitted = false;
        if (acColour !== 'red')
            acSellEmitted = false;
        const emit = (kind: ProfitunitySignalKind, direction: Side, sourceIndex = i, links: Partial<ProfitunitySignal> = {}): ProfitunitySignal => {
            const event: ProfitunitySignal = { id: key(`${kind}/${direction}/${bar.time}/${sourceIndex}`), kind, direction, index: i, time: bar.time, price: direction === 'bullish' ? bar.low : bar.high, sourceIndex, sourceTime: bars[sourceIndex].time, confirmedAt: bar.closeTime, availableAt: prefix.arrivals[i], evidence: kind.startsWith('wise') || kind === 'divergent' ? 'secondary-reconstruction' : kind === 'zone' ? 'project-observation' : 'platform-definition', observation, ...links };
            signals.push(event);
            return event;
        };
        if (setup && parameters.setupMaxAge !== null && i - setup.first.index > parameters.setupMaxAge)
            setup = undefined;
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
                emit('wise-3', b.direction, b.level.index, { ...links, firstId: setup?.first.id, secondId: setup?.second?.id });
                setup = undefined;
            }
        }
        if (has('wise'))
            for (const direction of ['bullish', 'bearish'] as const) {
                const streak = direction === 'bullish' ? aoGreen : aoRed;
                if (streak === 3 && (parameters.strictSequence ? setup && !setup.second && setup.first.direction === direction && setup.first.index < i - 2 : true)) {
                    const second = emit('wise-2', direction, i - 2, { firstId: setup?.first.id });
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
        if (has('zones') && zone !== 'neutral' && zone !== prev?.zone)
            emit('zone', zone === 'green' ? 'bullish' : 'bearish');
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
    return { parameters, processedBars: bars.length, signals, observations, evidenceStatus: { booksComplete: false, wiseMen: 'secondary-reconstruction' as const, angulation: 'official-distance-concept-2021' as const,
            distanceAnchor: 'nearest-bar-edge-project-convention' as const, balanceLineEntry: 'unverified' as const } };
}
