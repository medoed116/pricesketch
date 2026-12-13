import type { MoexCandle } from '../data/moex';
import { ema, macd } from '../trading-intelligence/math';
import { closedPrefix, validateInput } from '../trading-intelligence/smc/contracts';
import type { SmcInput } from '../trading-intelligence/smc/contracts';
import { createMtfTimeline, synchronizeTimeframes } from '../trading-intelligence/smc/multi-timeframe';
export interface ElderContext {
    ltf: SmcInput;
    htf: SmcInput;
    forcePeriod?: number;
    impulseFilter?: boolean;
    screenRule?: 'slope' | 'sign';
    maxAge?: number;
}
export type ElderImpulse = 'green' | 'red' | 'blue';
/** Формула FI; первого фиктивного наблюдения с нулём нет. Seed — SMA ядра. */
export function forceIndex(candles: readonly MoexCandle[], period = 2) {
    return ema(candles.slice(1).map((b, i) => ({ time: b.time, value: (b.close - candles[i].close) * b.volume })), period);
}
export function elderImpulse(candles: readonly MoexCandle[]) {
    const closes = candles.map(b => ({ time: b.time, value: b.close }));
    const average = new Map(ema(closes, 13).map(p => [p.time, p.value]));
    const hist = macd(closes, 12, 26, 9).filter(p => p.histogram !== undefined);
    return hist.map((p, i) => {
        const prior = hist[i - 1], a = average.get(p.time)!, before = prior ? average.get(prior.time)! : a;
        const impulse: ElderImpulse = prior && a > before && p.histogram! > prior.histogram! ? 'green' : prior && a < before && p.histogram! < prior.histogram! ? 'red' : 'blue';
        return { time: p.time, impulse, histogram: p.histogram!, slope: prior ? p.histogram! - prior.histogram! : 0, ema: a };
    });
}
export type ElderStatus = 'STRONG BUY' | 'EARLY BUY' | 'EARLY SELL' | 'STRONG SELL' | 'WAIT';
export type ElderOscillator = 'stochastic' | 'force';
export type ElderOutcome = 'tp' | 'sl' | 'in-progress' | 'not-activated';
export interface ElderSignal {
    status: ElderStatus;
    candleTime: number;
    confirmedAt?:number;
    availableAt?:number;
    entry?: number;
    stop?: number;
}
export interface ElderScanSignal extends ElderSignal {
    historical: boolean;
    flatFiltered: boolean;
    ready: boolean;
    warmup: number;
}
export interface ElderHistoryEvent extends ElderSignal {
    index: number;
    side: 'buy' | 'sell';
    outcome: ElderOutcome;
    maxR?: number;
}
export interface ElderHistory {
    events: ElderHistoryEvent[];
    screen1: 'BULL' | 'BEAR' | 'NEUTRAL';
    oscillatorValue?: number;
    ready: boolean;
    warmup: number;
    flatFiltered: boolean;
}
const stopLookback = 20;
export const elderWarmupBars = 35;
const warmup = elderWarmupBars;
function stochastic(candles: readonly MoexCandle[]): {
    k: number[];
    d: number[];
} {
    const raw = candles.map((candle, index) => {
        let low = Infinity, high = -Infinity;
        for (let i = Math.max(0, index - 4); i <= index; i++) {
            low = Math.min(low, candles[i].low);
            high = Math.max(high, candles[i].high);
        }
        return high === low ? 50 : (candle.close - low) / (high - low) * 100;
    });
    const d = raw.map((_, index) => {
        const from = Math.max(0, index - 2);
        return (raw[from] + (from < index ? raw[from + 1] : 0) + (from + 1 < index ? raw[index] : 0)) / (index - from + 1);
    });
    return { k: raw, d };
}
function buildSeries(candles: readonly MoexCandle[], oscillator: ElderOscillator, context?: ElderContext) {
    const n = candles.length, bullish = Array<boolean>(n).fill(false), bearish = Array<boolean>(n).fill(false), known = Array<boolean>(n).fill(false);
    const impulse = Array<ElderImpulse>(n).fill('blue');
    const times:Array<{confirmedAt:number;availableAt:number}|undefined>=Array(n);
    if (context) {
        validateInput(context.ltf);
        validateInput(context.htf);
        if (context.ltf.bars.length > candles.length || context.ltf.bars.some((b, i) => (['time', 'open', 'high', 'low', 'close', 'volume'] as const).some(k => b[k] !== candles[i][k])))
            throw new RangeError('Elder LTF mismatch');
        const prefix = closedPrefix(context.htf), source = context.htf.bars.slice(0, prefix.length);
        const values = elderImpulse(source), byTime = new Map(source.map((b, i) => [b.time, i]));
        const timeline = createMtfTimeline(context.htf, { key: 'elder', calculator: 'impulse', parameters: { ema: 13, macd: [12, 26, 9] } }, values.slice(1).map(v => { const index = byTime.get(v.time)!; return { ...v, index, confirmedAt: source[index].closeTime, availableAt: prefix.arrivals[index] }; }), e => ({ histogram: e.histogram, slope: e.slope, impulse: e.impulse }));
        const sync = synchronizeTimeframes(context.ltf, context.htf, timeline, { maxAge: context.maxAge });
        for (const d of sync.decisions) {
            if (d.status !== 'known')
                continue;
            const v = d.record!.value;
            known[d.index] = true;
            times[d.index]={confirmedAt:d.confirmedAt,availableAt:d.availableAt};
            impulse[d.index] = v.impulse;
            bullish[d.index] = (context.screenRule === 'sign' ? v.histogram > 0 : v.slope > 0) && (!context.impulseFilter || v.impulse !== 'red');
            bearish[d.index] = (context.screenRule === 'sign' ? v.histogram < 0 : v.slope < 0) && (!context.impulseFilter || v.impulse !== 'green');
        }
    }
    const closes = candles.map(b => ({ time: b.time, value: b.close }));
    const average = new Map(ema(closes, 26).map(p => [p.time, p.value]));
    const m = new Map(macd(closes, 12, 26, 9).map(p => [p.time, p]));
    const stoch = oscillator === 'stochastic' ? stochastic(candles) : undefined;
    const fi = new Map(forceIndex(candles, context?.forcePeriod ?? 2).map(p => [p.time, p.value]));
    return { bullish, bearish, known, impulse, times, slowEma: candles.map(b => average.get(b.time) ?? NaN), macd: candles.map(b => m.get(b.time)?.macd ?? NaN), signal: candles.map(b => m.get(b.time)?.signal ?? NaN), oscillator: stoch?.k ?? candles.map(b => fi.get(b.time) ?? NaN), stochasticSignal: stoch?.d };
}
function isFlat(candles: readonly MoexCandle[], series: ReturnType<typeof buildSeries>, index: number): boolean {
    const from = Math.max(1, index - 13);
    let range = 0, count = 0;
    for (let i = from; i <= index; i++) {
        const candle = candles[i], previousClose = candles[i - 1].close;
        range += Math.max(candle.high - candle.low, Math.abs(candle.high - previousClose), Math.abs(candle.low - previousClose));
        count++;
    }
    const atr = count ? range / count : 0;
    if (!atr)
        return true;
    const slope = Math.abs(series.slowEma[index] - series.slowEma[Math.max(0, index - 5)]) / atr;
    const histogram = Math.abs(series.macd[index] - series.signal[index]) / atr;
    return slope < 0.08 && histogram < 0.04;
}
function atIndex(candles: readonly MoexCandle[], series: ReturnType<typeof buildSeries>, oscillator: ElderOscillator, index: number, filterFlat: boolean): ElderSignal {
    const latest = candles[index], prior = candles[index - 1];
    const fallback: ElderSignal = { status: 'WAIT', candleTime: latest?.time ?? 0 };
    if (!latest || !prior || index < warmup)
        return fallback;
    if (!series.known[index])
        return fallback;
    const bullish = series.bullish[index], bearish = series.bearish[index];
    const value = series.oscillator[index], previous = series.oscillator[index - 1];
    const line = series.stochasticSignal?.[index] ?? 0;
    const longSetup = oscillator === 'force' ? previous < 0 : previous < 20;
    const shortSetup = oscillator === 'force' ? previous > 0 : previous > 80;
    const longTurning = oscillator === 'force' ? value < 0 && value > previous : value < 20 && value > previous;
    const shortTurning = oscillator === 'force' ? value > 0 && value < previous : value > 80 && value < previous;
    const from = Math.max(0, index - stopLookback + 1);
    let low = Infinity, high = -Infinity;
    for (let i = from; i <= index; i++) {
        low = Math.min(low, candles[i].low);
        high = Math.max(high, candles[i].high);
    }
    let signal = fallback;
    if (bullish && longSetup && latest.close > prior.high && (oscillator !== 'stochastic' || value > line))
        signal = { status: 'STRONG BUY', candleTime: latest.time, entry: latest.close, stop: low };
    else if (bearish && shortSetup && latest.close < prior.low && (oscillator !== 'stochastic' || value < line))
        signal = { status: 'STRONG SELL', candleTime: latest.time, entry: latest.close, stop: high };
    else if (bullish && longTurning)
        signal = { status: 'EARLY BUY', candleTime: latest.time, entry: latest.close, stop: low };
    else if (bearish && shortTurning)
        signal = { status: 'EARLY SELL', candleTime: latest.time, entry: latest.close, stop: high };
    return filterFlat && signal.status !== 'WAIT' && isFlat(candles, series, index) ? fallback : {...signal,...series.times[index]};
}
export function elderSignal(candles: readonly MoexCandle[], oscillator: ElderOscillator, filterFlat = false, context?: ElderContext): ElderSignal {
    const index = candles.length - 2;
    if (index < 3 || candles.length < warmup)
        return { status: 'WAIT', candleTime: candles[index]?.time ?? 0 };
    return atIndex(candles, buildSeries(candles, oscillator, context), oscillator, index, filterFlat);
}
function outcome(candles: readonly MoexCandle[], index: number, side: 'buy' | 'sell', entry: number, stop: number): {
    outcome: ElderOutcome;
    maxR?: number;
} {
    const risk = Math.abs(entry - stop);
    if (!risk)
        return { outcome: 'not-activated' };
    const target = side === 'buy' ? entry + 1.5 * risk : entry - 1.5 * risk;
    let active = false;
    let targetReached = false;
    let maxR = 0;
    for (let i = index + 1; i < candles.length - 1; i++) {
        const candle = candles[i];
        active ||= side === 'buy' ? candle.high >= entry : candle.low <= entry;
        if (!active)
            continue;
        maxR = Math.max(maxR, side === 'buy' ? (candle.high - entry) / risk : (entry - candle.low) / risk);
        // Если обе границы попали в диапазон одной свечи, считаем консервативно по SL.
        if (side === 'buy' ? candle.low <= stop : candle.high >= stop)
            return { outcome: targetReached ? 'tp' : 'sl', maxR };
        if (side === 'buy' ? candle.high >= target : candle.low <= target)
            targetReached = true;
    }
    return active ? { outcome: targetReached ? 'tp' : 'in-progress', maxR } : { outcome: 'not-activated' };
}
export function elderHistory(candles: readonly MoexCandle[], oscillator: ElderOscillator, limit = 30, filterFlat = true, context?: ElderContext): ElderHistory {
    const lastClosed = candles.length - 2;
    const empty: ElderHistory = { events: [], screen1: 'NEUTRAL', ready: false, warmup, flatFiltered: false };
    if (lastClosed < 0)
        return empty;
    const series = buildSeries(candles, oscillator, context);
    empty.ready = lastClosed >= warmup && series.known[lastClosed];
    const currentValue = series.oscillator[lastClosed];
    const rawCurrent = lastClosed >= warmup ? atIndex(candles, series, oscillator, lastClosed, false) : undefined;
    const filteredCurrent = lastClosed >= warmup && filterFlat ? atIndex(candles, series, oscillator, lastClosed, true) : undefined;
    const flatFiltered = Boolean(rawCurrent && rawCurrent.status !== 'WAIT' && filteredCurrent?.status === 'WAIT');
    if (lastClosed < warmup)
        return { ...empty, oscillatorValue: currentValue };
    const screen1 = series.bullish[lastClosed] ? 'BULL' : series.bearish[lastClosed] ? 'BEAR' : 'NEUTRAL';
    const candidates: {
        signal: ElderSignal;
        index: number;
    }[] = [];
    let previous: ElderStatus = 'WAIT';
    for (let i = warmup; i <= lastClosed; i++) {
        const signal = atIndex(candles, series, oscillator, i, filterFlat);
        const found = signal.status === 'STRONG BUY' || signal.status === 'EARLY BUY' || signal.status === 'STRONG SELL' || signal.status === 'EARLY SELL';
        const priorFound = previous === 'STRONG BUY' || previous === 'EARLY BUY' || previous === 'STRONG SELL' || previous === 'EARLY SELL';
        if (found && (!priorFound || previous !== signal.status))
            candidates.push({ signal, index: i });
        previous = signal.status;
    }
    const events = candidates.slice(-limit).map(({ signal, index }) => {
        const side: 'buy' | 'sell' = signal.status.endsWith('SELL') ? 'sell' : 'buy';
        const entry = signal.entry!;
        return { ...signal, entry, index, side, ...outcome(candles, index, side, entry, signal.stop!) };
    });
    return { events, screen1, oscillatorValue: currentValue, ready: empty.ready, warmup, flatFiltered };
}
/** Scanner view: prefer the latest closed bar, then fall back to the newest signal in its loaded history. */
export function elderScanSignal(candles: readonly MoexCandle[], oscillator: ElderOscillator, filterFlat = true, context?: ElderContext): ElderScanSignal {
    const history = elderHistory(candles, oscillator, 30, filterFlat, context), latest = elderSignal(candles, oscillator, filterFlat, context);
    const prior = latest.status === 'WAIT' ? history.events.at(-1) : undefined;
    return { status: prior?.status ?? latest.status, candleTime: prior?.candleTime ?? latest.candleTime, entry: prior?.entry ?? latest.entry, stop: prior?.stop ?? latest.stop, historical: Boolean(prior), flatFiltered: history.flatFiltered, ready: history.ready, warmup: history.warmup };
}
/** Данные отображения только по закрытым свечам, без отдельного расчётного алгоритма. */
export function elderChartData(candles: readonly MoexCandle[], context?: ElderContext) {
    const series = buildSeries(candles, 'force', context);
    return { force: forceIndex(candles.slice(0, context?Math.min(candles.length-1,closedPrefix(context.ltf).length):-1), context?.forcePeriod ?? 2), impulse: candles.slice(0, -1).flatMap((b, i) => series.known[i] ? [{ time: b.time, color: series.impulse[i] === 'green' ? '#36c8a5' : series.impulse[i] === 'red' ? '#ef7083' : '#4a9ff5' }] : []) };
}
