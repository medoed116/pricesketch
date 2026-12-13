import type { BounceSetup } from './bounce-strategy';
import type { LevelEngine } from './level-engine';
import type { MoexCandle } from '../data/moex';
import { gerchikParameters, type GerchikOptions } from './gerchik-options';
export interface BreakoutSetup extends Omit<BounceSetup, 'strategy'> {
    strategy: 'BREAKOUT';
    mode: 'IMPULSE' | 'RETEST';
    baseStart: number;
    breakoutIndex: number;
}
export function BreakoutStrategy(bars: readonly MoexCandle[], i: number, snapshot: (index: number) => ReturnType<LevelEngine['snapshot']>, tick: number, options: Partial<GerchikOptions> = {}): BreakoutSetup[] {
    const params = gerchikParameters(options);
    const results: BreakoutSetup[] = [];
    for (let trigger = Math.max(4, i - 3); trigger <= i; trigger++) {
        const day = snapshot(trigger);
        const atr = day.atrD1;
        if (!atr || day.passedAtrPercent === null || day.passedAtrPercent > params.maxPassedPercent || tick > .15 * atr)
            continue;
        for (const level of day.levels.filter(l => !l.isBroken && l.confirmedAt <= bars[trigger - 3].time)) {
            const long = level.side === 'resistance';
            const sign = long ? 1 : -1;
            const p = level.price;
            const base = bars.slice(trigger - 3, trigger);
            const high = Math.max(...base.map(b => b.high));
            const low = Math.min(...base.map(b => b.low));
            if (high - low > params.baseWidthFraction * atr || base.some(b => sign * (b.close - p) > 0))
                continue;
            if (long ? p - high > .02 * atr || high > p + tick : low - p > .02 * atr || low < p - tick)
                continue;
            const edges = base.map(b => long ? b.low : b.high);
            if (edges.some((v, n) => n > 0 && sign * (v - edges[n - 1]) <= 0))
                continue;
            const bar = bars[trigger];
            const range = bar.high - bar.low;
            const wick = long ? bar.high - bar.close : bar.close - bar.low;
            if (range <= 0 || sign * (bar.close - p) <= 0
                || sign * (bar.close - p) < .5 * Math.abs(bar.close - bar.open)
                || bar.open < low || bar.open > high || sign * (bar.close - p) < tick
                || sign * (bar.close - bar.open) < params.bodyFraction * range || wick > .2 * range)
                continue;
            const current = snapshot(i);
            const stop = Math.max(params.stopFraction * atr, tick);
            const mode = i === trigger ? 'IMPULSE' : 'RETEST';
            const luft = stop * (mode === 'IMPULSE' ? .05 : .2);
            if (mode === 'RETEST') {
                const after = bars.slice(trigger + 1, i + 1);
                if (after.some(b => sign * ((long ? b.low : b.high) - p) < 0))
                    continue;
                const gap = sign * ((long ? bars[i].low : bars[i].high) - p);
                if (gap > luft || sign * (bars[i].close - p) <= 0)
                    continue;
                if (after.slice(0, -1).some(b => sign * ((long ? b.low : b.high) - p) <= luft))
                    continue;
            }
            const entry = p + sign * luft;
            const targets = current.levels.filter(l => !l.isBroken && l.side === level.side)
                .map(l => sign * (l.price - entry)).filter(d => d > tick);
            const distance = targets.length && current.remainingAtrPoints !== null
                ? Math.min(Math.min(...targets), current.remainingAtrPoints) : null;
            const rr = distance === null ? null : distance / (stop + luft);
            const reason = current.atrExhausted ? 'ATR' : rr === null ? 'NO_TARGET' : rr < params.minRR ? 'INSUFFICIENT_RR' : null;
            results.push({ strategy: 'BREAKOUT', mode, baseStart: trigger - 3, breakoutIndex: trigger,
                direction: long ? 'LONG' : 'SHORT', levelPrice: p, bars: { bsuIndex: trigger - 3, bpu1Index: trigger, bpu2Index: i },
                entryPrice: entry, stopLoss: p - sign * stop, takeProfit: distance === null ? null : entry + sign * distance,
                luftSize: luft, riskRewardRatio: rr, atrUsedPercent: current.passedAtrPercent, valid: reason === null, rejectionReason: reason });
        }
    }
    return results;
}
export interface FalseBreakoutSetup extends Omit<BounceSetup, 'strategy'> {
    strategy: 'FALSE_BREAKOUT';
    breakoutIndex: number;
}
/** Односвечный ложный пробой. OHLC не доказывают фактическую ликвидность. */
export function FalseBreakoutStrategy(bars: readonly MoexCandle[], i: number, day: ReturnType<LevelEngine['snapshot']>, tick: number, options: Partial<GerchikOptions> = {}): FalseBreakoutSetup[] {
    const p = gerchikParameters(options), b = bars[i], prior = bars[i - 1];
    if (!b || !prior || i >= bars.length - 1 || !(tick > 0))
        return [];
    const eps = Math.max(tick * 1e-9, Number.EPSILON * Math.max(1, Math.abs(b.high), Math.abs(b.low)) * 8), out: FalseBreakoutSetup[] = [];
    for (const level of day.levels) {
        if (level.isBroken || level.confirmedAt > prior.time)
            continue;
        const long = level.side === 'support', s = long ? 1 : -1, L = level.price;
        const penetration = long ? L - b.low : b.high - L;
        if (penetration <= eps || penetration + eps < p.falseBreakTicks * tick || s * (prior.close - L) < -eps || s * (b.open - L) < -eps || s * (b.close - L) < -eps || b.low > L + eps || b.high < L - eps)
            continue;
        const entry = b.close, stop = (long ? b.low : b.high) - s * tick, risk = s * (entry - stop);
        const targets = day.levels.filter(l => !l.isBroken && l.confirmedAt <= prior.time && l.side !== level.side).map(l => s * (l.price - entry)).filter(d => d > tick);
        const distance = targets.length ? Math.min(...targets) : null, rr = distance === null ? null : distance / risk;
        const reason = day.atrExhausted ? 'ATR' : rr === null ? 'NO_TARGET' : rr < p.minRR ? 'INSUFFICIENT_RR' : null;
        out.push({ strategy: 'FALSE_BREAKOUT', breakoutIndex: i, direction: long ? 'LONG' : 'SHORT', levelPrice: L, bars: { bsuIndex: i - 1, bpu1Index: i, bpu2Index: i }, entryPrice: entry, stopLoss: stop, takeProfit: distance === null ? null : entry + s * distance, luftSize: tick, riskRewardRatio: rr, atrUsedPercent: day.passedAtrPercent, valid: reason === null, rejectionReason: reason });
    }
    return out;
}
