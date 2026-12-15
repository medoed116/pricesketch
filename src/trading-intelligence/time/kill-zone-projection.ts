import type { SmcInput } from '../smc/contracts';
import { validateInput } from '../smc/contracts';
import { planKillZoneIntervals, identifier } from './kill-zone-intervals';
import { canonicalTimeContext, normalizeKillZoneProfile } from './kill-zone-profiles';
import type { KillZoneProfile } from './kill-zone-profiles';
import type { KillZoneSkippedWindow } from './kill-zone-contracts';
/** Собственные пределы проекции; диагностическая глубина не доступна production Worker. */
export const killZoneProjectionLimits = Object.freeze({ productionBars: 500, diagnosticBars: 50000, boxes: 4000, characters: 4 * 1024 * 1024 });
export interface KillZoneBox {
    id: string;
    windowId: string;
    label: string;
    start: number;
    end: number;
    high: number | null;
    low: number | null;
    status: 'current' | 'ended';
    range: 'observed' | 'partial' | 'unavailable';
    containedBars: number;
    crossingBars: number;
    /** Подтверждённая непрерывная временная покрытость не гарантирует полноту рыночных данных. */
    coveredThrough: number | null;
}
export interface KillZoneProjection {
    schema: 'kill-zone-projection-v1';
    contextId: string;
    processedBars: number;
    asOf: number;
    dataCompleteness: 'unknown';
    boxes: KillZoneBox[];
    skippedWindows: KillZoneSkippedWindow[];
}
const limit = (ok: boolean, reason: string) => { if (!ok)
    throw new RangeError('KILL_ZONE_PROJECTION_LIMIT: ' + reason); };
/** Preflight до postMessage: допускает только ограниченные численные OHLC records. */
export function preflightKillZoneProjection(input: SmcInput, profile: KillZoneProfile, diagnostic = false) {
    limit(Array.isArray(input?.bars) && input.bars.length <= (diagnostic ? killZoneProjectionLimits.diagnosticBars : killZoneProjectionLimits.productionBars), 'input bars');
    for (const s of [input.symbol, input.timeframe, input.version])
        limit(typeof s === 'string' && s.length <= 256, 'context text');
    if (Object.keys(input).some(k => !['symbol', 'timeframe', 'version', 'tickSize', 'asOf', 'bars'].includes(k)))
        throw new Error('Unexpected projection input field');
    for (let i = 0; i < input.bars.length; i++) {
        const b = input.bars[i];
        if (!Object.hasOwn(input.bars, i) || !b || Object.keys(b).some(k => !['time', 'closeTime', 'open', 'high', 'low', 'close', 'volume', 'availableAt', 'closed'].includes(k)))
            throw new Error('Invalid projection bar');
        for (const k of ['time', 'closeTime', 'open', 'high', 'low', 'close', 'availableAt'] as const)
            if (!Number.isFinite(b[k]))
                throw new Error('Non-finite projection bar');
        if (b.volume !== undefined && !Number.isFinite(b.volume))
            throw new Error('Invalid volume');
    }
    validateInput(input);
    return normalizeKillZoneProfile(profile);
}
export function killZoneProjectionContext(input: SmcInput, profile: KillZoneProfile) {
    return canonicalTimeContext({ algorithm: 'kill-zone-projection-v1', symbol: input.symbol, timeframe: input.timeframe, version: input.version, tickSize: input.tickSize, profile });
}
/** Никакого KillZonesResult/observations graph: сразу диапазоны по общему interval plan. */
export function projectKillZones(input: SmcInput, profile: KillZoneProfile, diagnostic = false): KillZoneProjection {
    const normalized = preflightKillZoneProjection(input, profile, diagnostic);
    const { p, key, prefix, intervals, skipped } = planKillZoneIntervals(input, normalized);
    limit(intervals.length <= killZoneProjectionLimits.boxes, 'boxes');
    let characters = killZoneProjectionContext(input, p).length;
    for (const w of intervals)
        characters += w.idLength + p.windows[w.order].label.length + p.windows[w.order].id.length + 128;
    for (const s of skipped)
        characters += s.windowId.length + s.anchorDate.length + 128;
    limit(characters <= killZoneProjectionLimits.characters, 'payload characters');
    const boxes = intervals.map(w => {
        let high: number | null = null, low: number | null = null, containedBars = 0, crossingBars = 0, coveredThrough: number | null = null, gap = false;
        for (let i = w.lo; i < w.hi; i++) {
            const b = input.bars[i];
            if (b.time < w.start || b.closeTime > w.end) {
                crossingBars++;
                continue;
            }
            if (b.time !== (coveredThrough ?? w.start))
                gap = true;
            containedBars++;
            high = high === null ? b.high : Math.max(high, b.high);
            low = low === null ? b.low : Math.min(low, b.low);
            coveredThrough = b.closeTime;
        }
        const status = input.asOf >= w.end ? 'ended' : 'current';
        const range = !containedBars ? 'unavailable' : gap || crossingBars > 0 || status === 'ended' && coveredThrough !== w.end ? 'partial' : 'observed';
        return { id: identifier(p, key, w.day, p.windows[w.order], w.start, w.end).id, windowId: p.windows[w.order].id, label: p.windows[w.order].label, start: w.start, end: w.end, high, low, status, range, containedBars, crossingBars, coveredThrough } as KillZoneBox;
    });
    return { schema: 'kill-zone-projection-v1', contextId: killZoneProjectionContext(input, p), processedBars: prefix.length, asOf: input.asOf, dataCompleteness: 'unknown', boxes, skippedWindows: skipped };
}
/** Полная проверка полученной плоской проекции до атомарной публикации. */
export function validateKillZoneProjection(v: KillZoneProjection, contextId: string, asOf: number, count: number) {
    if (!v || Object.keys(v).some(k => !['schema', 'contextId', 'processedBars', 'asOf', 'dataCompleteness', 'boxes', 'skippedWindows'].includes(k)) || v.schema !== 'kill-zone-projection-v1' || v.contextId !== contextId || v.asOf !== asOf || v.dataCompleteness !== 'unknown' || !Number.isSafeInteger(v.processedBars) || v.processedBars < 0 || v.processedBars > count || !Array.isArray(v.boxes) || !Array.isArray(v.skippedWindows))
        throw new Error('Invalid projection metadata');
    limit(v.boxes.length <= killZoneProjectionLimits.boxes && v.skippedWindows.length <= 100000, 'result collections');
    let characters = contextId.length;
    const ids = new Set<string>();
    for (let i = 0; i < v.boxes.length; i++) {
        const b = v.boxes[i];
        if (!Object.hasOwn(v.boxes, i) || !b || Object.keys(b).length !== 12 || Object.keys(b).some(k => !['id', 'windowId', 'label', 'start', 'end', 'high', 'low', 'status', 'range', 'containedBars', 'crossingBars', 'coveredThrough'].includes(k)))
            throw new Error('Invalid box shape');
        if (typeof b.id !== 'string' || !b.id.startsWith('kill-zone/v1/') || ids.has(b.id) || typeof b.windowId !== 'string' || b.windowId.length > 80 || typeof b.label !== 'string' || b.label.length > 120 || !Number.isFinite(b.start) || !Number.isFinite(b.end) || b.end <= b.start || b.status !== (asOf >= b.end ? 'ended' : 'current') || !['observed', 'partial', 'unavailable'].includes(b.range))
            throw new Error('Invalid session box');
        if (![b.containedBars, b.crossingBars].every(n => Number.isSafeInteger(n) && n >= 0 && n <= count) || b.containedBars + b.crossingBars === 0 || b.containedBars + b.crossingBars > count)
            throw new Error('Invalid counts');
        if (b.containedBars ? b.range === 'unavailable' || !Number.isFinite(b.high) || !Number.isFinite(b.low) || b.high! < b.low! || !Number.isFinite(b.coveredThrough) || b.coveredThrough! <= b.start || b.coveredThrough! > Math.min(b.end, asOf) : b.range !== 'unavailable' || b.high !== null || b.low !== null || b.coveredThrough !== null)
            throw new Error('Invalid range');
        ids.add(b.id);
        characters += b.id.length + b.windowId.length + b.label.length + 128;
        limit(characters <= killZoneProjectionLimits.characters, 'payload characters');
    }
    for (let i = 0; i < v.skippedWindows.length; i++) {
        const s = v.skippedWindows[i];
        if (!Object.hasOwn(v.skippedWindows, i) || !s || Object.keys(s).length !== 3 || typeof s.windowId !== 'string' || typeof s.anchorDate !== 'string' || s.reason !== 'nonexistent-local-boundary')
            throw new Error('Invalid skipped window');
        characters += s.windowId.length + s.anchorDate.length + 128;
        limit(characters <= killZoneProjectionLimits.characters, 'payload characters');
    }
}
