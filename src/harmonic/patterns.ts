import type { MoexCandle } from '../data/moex';
import { ema } from '../trading-intelligence/math';
export const rules = {
    Gartley: { ab: [.618, .618], ad: [.786, .786], cd: [1.272, 1.618] },
    Bat: { ab: [.382, .5], ad: [.886, .886], cd: [1.618, 2.618] },
    Butterfly: { ab: [.786, .786], ad: [1.272, 1.618], cd: [1.618, 2.618] },
    Crab: { ab: [.382, .618], ad: [1.618, 1.618], cd: [2.24, 3.618] },
    'Deep Crab': { ab: [.886, .886], ad: [1.618, 1.618], cd: [2.24, 3.618] },
    Shark: { ab: [0, 1], ad: [.886, 1.13], cd: [1.618, 2.24] },
    Cypher: { ab: [.382, .618], ad: [.786, .786], cd: [0, 0] },
    'AB=CD': { ab: [0, 1], ad: [0, 0], cd: [1, 1] },
} as const;
export type Model = keyof typeof rules;
export interface Pivot {
    time: number;
    price: number;
    high: boolean;
    confirmedAt: number;
}
export interface Pattern {
    availableAt: number;
    experimental: boolean;
    id: string;
    name: Model;
    bull: boolean;
    points: Pivot[];
    low: number;
    high: number;
    d: number;
    sl: number;
    tp1: number;
    tp2: number;
    depth: number;
    touch?: number; touchConfirmedAt?:number;
    endedAt?: number; endedConfirmedAt?:number;
    status: 'forming' | 'in_prz' | 'completed' | 'invalidated';
}
// Последний бар может меняться. Равное плато закрепляем за первой вершиной.
export function pivots(bars: readonly MoexCandle[], depth: number): Pivot[] {
    const result: Pivot[] = [];
    if (!Number.isInteger(depth) || depth < 1)
        return result;
    for (let i = depth; i + depth + 1 < bars.length; i++) {
        const b = bars[i];
        let high = true, low = true;
        for (let j = i - depth; j <= i + depth && (high || low); j++) {
            if (j === i)
                continue;
            high &&= j < i ? b.high > bars[j].high : b.high >= bars[j].high;
            low &&= j < i ? b.low < bars[j].low : b.low <= bars[j].low;
        }
        if (high === low || result.at(-1)?.high === high)
            continue;
        result.push({ time: b.time, price: high ? b.high : b.low, high, confirmedAt: bars[i + depth + 1].time });
    }
    return result;
}
export function project(points: Pivot[], name: Model, tick: number, depth: number, tolerance = .04, bufferTicks = 1, basis: 'CD' | 'AD' = 'CD', sharkAnchor: .886 | 1.13 = .886, stopBasis: 'prz' | 'origin' = 'prz'): Pattern | undefined {
    if (points.length !== 4 || points.some(p => ![p.price, p.time, p.confirmedAt].every(Number.isFinite)) || !Number.isFinite(tolerance) || tolerance < 0 || tolerance > .25 || !Number.isFinite(bufferTicks) || bufferTicks < 0)
        return;
    const [x, a, b, c] = points.map(p => p.price);
    const sign = points[0].high ? -1 : 1;
    const xa = (a - x) * sign, ab = (a - b) * sign, bc = (c - b) * sign;
    const rule = rules[name];
    if (!(Number.isFinite(tick) && tick > 0 && ab > 0 && bc > 0))
        return;
    const within = (ratio: number, min: number, max: number) => ratio >= min - tolerance - Number.EPSILON*16*Math.max(1,Math.abs(ratio)) && ratio <= max + tolerance + Number.EPSILON*16*Math.max(1,Math.abs(ratio));
    const priceEpsilon=Math.max(tick*1e-9,Number.EPSILON*16*Math.max(1,...points.map(p=>Math.abs(p.price))));
    let lower: number, upper: number;
    if (name === 'Cypher') {
        if (!(xa > ab && within(ab / xa, .382, .618) && within((c - x) * sign / xa, 1.13, 1.414)))
            return;
        const xc = (c - x) * sign;
        lower = sign * c - xc * (.786 + tolerance);
        upper = sign * c - xc * (.786 - tolerance);
    }
    else if (name === 'AB=CD') {
        if (!within(bc / ab, .382, .886))
            return;
        lower = sign * c - ab * (1 + tolerance);
        upper = sign * c - ab * (1 - tolerance);
    }
    else {
        if (!(xa > ab && within(ab / xa, rule.ab[0], rule.ab[1])))
            return;
        if (name === 'Shark' ? !within(bc / ab, 1.13, 1.618) : !(ab > bc && within(bc / ab, .382, .886)))
            return;
        const adMin = name === 'Shark' ? sharkAnchor : rule.ad[0], adMax = name === 'Shark' ? sharkAnchor : rule.ad[1];
        lower = Math.max(sign * a - xa * (adMax + tolerance), sign * c - bc * (rule.cd[1] + tolerance));
        upper = Math.min(sign * a - xa * (adMin - tolerance), sign * c - bc * (rule.cd[0] - tolerance));
        if (name === 'Butterfly') {
            const zones = [1.272, 1.618].map(r => ({ low: Math.max(sign * a - xa * (r + tolerance), sign * c - bc * (rule.cd[1] + tolerance)), high: Math.min(sign * a - xa * (r - tolerance), sign * c - bc * (rule.cd[0] - tolerance)) })).filter(z => z.low <= z.high+priceEpsilon).sort((a, b) => (a.high - a.low) - (b.high - b.low));
            if (!zones.length)
                return;
            lower = zones[0].low;
            upper = zones[0].high;
        }
        if (name === 'Deep Crab') {
            const confluence = [1, 1.27, 1.618].map(r => ({ low: Math.max(lower, sign * c - ab * (r + tolerance)), high: Math.min(upper, sign * c - ab * (r - tolerance)) })).filter(z => z.low <= z.high+priceEpsilon).sort((a, b) => (a.high - a.low) - (b.high - b.low));
            if (!confluence.length)
                return;
            lower = confluence[0].low;
            upper = confluence[0].high;
        }
    }
    const lo = Math.ceil(lower / tick - 1e-9) * tick, hi = Math.floor(upper / tick + 1e-9) * tick;
    if (!(lo <= hi && hi < sign * b))
        return;
    if (!['Cypher', 'Shark', 'AB=CD'].includes(name) && (rule.ad[0] < 1 ? lo <= sign * x : hi >= sign * x))
        return;
    const round = (value: number) => Number((Math.round(value / tick) * tick).toPrecision(12));
    const d = round((lo + hi) / 2);
    const span = sign * (basis === 'CD' ? c : a) - d;
    const tp1 = round(d + .382 * span), tp2 = round(d + .618 * span);
    if (!(tp1 > hi && tp2 > tp1))
        return;
    return { availableAt: Math.max(...points.map(p => p.confirmedAt)), experimental: ['Deep Crab', 'Shark', 'Cypher', 'AB=CD'].includes(name), id: [name, ...points.map(p => p.time), sign, tick, depth, tolerance, bufferTicks, basis, sharkAnchor, stopBasis].join('/'), name, bull: sign === 1, points, depth,
        low: round(sign === 1 ? lo : -hi), high: round(sign === 1 ? hi : -lo), d: sign * d,
        sl: sign * round((stopBasis === 'origin' && name !== 'AB=CD' ? Math.min(lo, sign * x) : lo) - bufferTicks * tick), tp1: sign * tp1, tp2: sign * tp2, status: 'forming' };
}
// Возвращаем false для несостоявшейся структуры: в историю она не попадает.
export function advance(p: Pattern, bar: MoexCandle): boolean {
    if (p.endedAt !== undefined)
        return true;
    if (bar.time < p.availableAt)
        return true;
    const brokeC = p.bull ? bar.high > p.points[3].price : bar.low < p.points[3].price;
    const stopped = p.bull ? bar.low <= p.sl : bar.high >= p.sl;
    if (p.touch === undefined) {
        if (brokeC)
            return false;
        if (bar.low > p.high || bar.high < p.low)
            return !stopped;
        p.touch = bar.time;
        p.status = 'in_prz';
    }
    // По OHLC порядок внутри бара неизвестен. При конфликте первым учитываем SL,
    // а достижение цели подтверждаем только баром, следующим за касанием.
    if (stopped)
        p.status = 'invalidated';
    else if (bar.time > p.touch && (p.bull ? bar.high >= p.tp2 : bar.low <= p.tp2))
        p.status = 'completed';
    else if(brokeC) p.status='invalidated';
    else return true;
    p.endedAt = bar.time;
    return true;
}
function ratioError(p: Pattern, observedD: number): number {
    const [x, a, b, c] = p.points.map(point => point.price);
    const rule = rules[p.name];
    if (['Cypher', 'Shark', 'AB=CD'].includes(p.name))
        return Math.abs(observedD - p.d) / Math.max(p.high - p.low, Number.EPSILON);
    // Для диапазона любой коэффициент внутри него соответствует правилу.
    const distance = (value: number, [min, max]: readonly [
        number,
        number
    ]) => Math.max(0, min - Math.abs(value), Math.abs(value) - max);
    return distance((b - a) / (a - x), rule.ab) + distance((c - b) / (b - a), [.382, .886])
        + distance((observedD - c) / (c - b), rule.cd) + distance((observedD - a) / (a - x), rule.ad);
}
export const historyLimit = 25;
export const defaults = { minDepth: 5, maxDepth: 30, step: 5, tolerance: .04, bufferTicks: 1, basis: 'CD' as 'CD' | 'AD' };
export type HarmonicConfig = typeof defaults & {
    modelTolerance?: Partial<Record<Model, number>>;
    sharkAnchor?: .886 | 1.13;
    stopBasis?: 'prz' | 'origin';
    contextTrend?: 'off' | 'with' | 'against';
    levelDistanceTicks?: number;
};
export function detect(bars: readonly MoexCandle[], tick: number, config: HarmonicConfig = defaults, include: (p: Pattern) => boolean = () => true): Pattern[] {
    if (!Number.isInteger(config.minDepth) || config.minDepth < 1 || !Number.isInteger(config.maxDepth) || config.maxDepth < config.minDepth || !Number.isInteger(config.step) || config.step < 1 || config.levelDistanceTicks !== undefined && (!Number.isFinite(config.levelDistanceTicks) || config.levelDistanceTicks < 0))
        return [];
    const trend = new Map(ema(bars.slice(0, -1).map(b => ({ time: b.time, value: b.close })), 13).map(p => [p.time, p.value]));
    const winners = new Map<boolean, {
        pattern: Pattern;
        error: number;
    }>();
    const history = new Map<string, Pattern>();
    const indices = new Map(bars.map((bar, i) => [bar.time, i]));
    for (let depth = config.minDepth; depth <= config.maxDepth && config.step > 0; depth += config.step) {
        const swing = pivots(bars, depth);
        for (let end = 3; end < swing.length; end++) {
            const points = swing.slice(end - 3, end + 1);
            const [x, a, , c] = points.map(point => indices.get(point.time)!);
            const deadline = c + Math.min(40, 2.5 * (a - x));
            const nextConfirmation = swing[end + 1]?.confirmedAt ?? Infinity;
            for (const name of Object.keys(rules) as Model[]) {
                const p = project(points, name, tick, depth, config.modelTolerance?.[name] ?? config.tolerance, config.bufferTicks, config.basis, config.sharkAnchor, config.stopBasis);
                if (!p)
                    continue;
                let observedD = points[3].price;
                let valid = true;
                // Окно правого подтверждения не является историей известных входов.
                const first = bars.findIndex(b => b.time >= p.availableAt);
                if (first < 0)
                    continue;
                if (config.contextTrend && config.contextTrend !== 'off') {
                    const last = trend.get(bars[first - 1]?.time), before = trend.get(bars[first - 2]?.time);
                    if (last === undefined || before === undefined || last === before || (config.contextTrend === 'with' ? (p.bull ? last < before : last > before) : (p.bull ? last > before : last < before)))
                        continue;
                }
                if (config.levelDistanceTicks && !swing.slice(0, end).some(v => v.confirmedAt <= p.availableAt && v.high !== p.bull && v.price >= p.low - config.levelDistanceTicks! * tick && v.price <= p.high + config.levelDistanceTicks! * tick))
                    continue;
                const hidden = bars.slice(c + 1, first);
                if (hidden.some(b => b.low <= p.high && b.high >= p.low || (p.bull ? b.high > points[3].price || b.low <= p.sl : b.low < points[3].price || b.high >= p.sl)))
                    continue;
                for (let i = first; i < bars.length - 1; i++) {
                    const bar = bars[i];
                    if (p.touch === undefined) {
                        if (i > deadline || bar.time >= nextConfirmation) {
                            valid = false;
                            break;
                        }
                        observedD = p.bull ? Math.min(observedD, bar.low) : Math.max(observedD, bar.high);
                    }
                    valid = advance(p, bar);
                    if(p.touch===bar.time)p.touchConfirmedAt=bars[i+1].time;
                    if(p.endedAt===bar.time)p.endedConfirmedAt=bars[i+1].time;
                    if (!valid || p.endedAt !== undefined)
                        break;
                }
                if (!valid || !include(p))
                    continue;
                if (p.endedAt !== undefined) {
                    history.set(p.id, p);
                    continue;
                }
                const error = ratioError(p, observedD);
                const last = winners.get(p.bull);
                if (!last || (p.status !== last.pattern.status ? p.status === 'in_prz' :
                    error < last.error || (error === last.error && points[3].time > last.pattern.points[3].time))) {
                    winners.set(p.bull, { pattern: p, error });
                }
            }
        }
    }
    const recent = [...history.values()].sort((a, b) => b.endedAt! - a.endedAt!).slice(0, historyLimit);
    return [...Array.from(winners.values(), winner => winner.pattern), ...recent];
}
