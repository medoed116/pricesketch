import { createHash } from 'node:crypto';
import { killZones as current } from '../src/trading-intelligence/time/kill-zones';
import { killZones as baseline } from '../tests/helpers/kill-zones-08d2/kill-zones';
import { researchNewYorkProfile } from '../src/trading-intelligence/time/kill-zone-profiles';
import { killZoneResourceLimits } from '../src/trading-intelligence/time/kill-zone-limits';
import type { SmcInput } from '../src/trading-intelligence/smc/contracts';
const [mode, size, scenario] = process.argv.slice(2), count = Number(size), sizes = [500, 1000, 2000, 3264, 5000, 50000];
if (!['before', 'after'].includes(mode) || !sizes.includes(count) || !['minute', 'coarse', 'narrow64', 'broad64'].includes(scenario))
    throw new Error('Usage: before|after count minute|coarse|narrow64|broad64');
const step = scenario === 'coarse' ? 10800 : 60, start = Date.parse('2026-02-15T00:00:00Z') / 1000;
const profile = scenario.endsWith('64') ? { id: 'stress64', version: '1', provenance: 'custom' as const, timeZone: 'UTC', windows: Array.from({ length: 64 }, (_, i) => ({ id: 'w' + i, label: 'W', start: scenario === 'narrow64' ? '08:00' : '00:00', end: scenario === 'narrow64' ? '08:01' : '23:59' })) } : researchNewYorkProfile();
const memory = () => ({ rss: process.memoryUsage.rss(), heapUsed: process.memoryUsage().heapUsed, heapTotal: process.memoryUsage().heapTotal });
const initial = memory();
// Legacy не имеет preflight. Не запускаем заведомо опасный широкоперекрывающийся граф ради цифры.
if (mode === 'before' && scenario === 'broad64' && count > 500) {
    console.log(JSON.stringify({ schema: 'kz-hardening-benchmark-v1', mode, count, scenario, status: 'skip', reason: 'legacy has no output preflight; broad64 serialized graph may exceed256MiB at this size; not executed', runs: [], initial }));
    process.exit(0);
}
const input: SmcInput = { symbol: 'SYNTHETIC', timeframe: scenario === 'coarse' ? '3h' : '1m', tickSize: .1, version: 'bench-hardening-v1', asOf: start + count * step, bars: Array.from({ length: count }, (_, i) => ({ time: start + i * step, closeTime: start + (i + 1) * step, availableAt: start + (i + 1) * step, closed: true, open: 10, high: 12, low: 9, close: 11, volume: 1 })) };
const engine = mode === 'before' ? baseline : current, afterInput = memory(), fn = Intl.DateTimeFormat.prototype.formatToParts;
let calls = 0;
Intl.DateTimeFormat.prototype.formatToParts = function (...args: any[]) { calls++; return fn.apply(this, args as any); };
function digest(value: any) {
    const hash = createHash('sha256'), encoder = new TextEncoder();
    let bytes = 0;
    const emit = (s: string) => { bytes += encoder.encode(s).byteLength; hash.update(s); };
    const visit = (v: any) => {
        if (v === null || typeof v !== 'object') {
            emit(JSON.stringify(v));
            return;
        }
        if (Array.isArray(v)) {
            emit('[');
            for (let i = 0; i < v.length; i++) {
                if (i)
                    emit(',');
                visit(v[i]);
            }
            emit(']');
        }
        else {
            emit('{');
            let first = true;
            for (const k of Object.keys(v)) {
                if (!first)
                    emit(',');
                first = false;
                emit(JSON.stringify(k));
                emit(':');
                visit(v[k]);
            }
            emit('}');
        }
    };
    visit(value);
    return { sha256: hash.digest('hex'), jsonBytes: bytes };
}
const runs: any[] = [];
try {
    // Малый прогрев JIT/Intl, не результаты измеряемых повторов. Кеши ядра не глобальны.
    if (scenario !== 'broad64')
        engine({ ...input, bars: input.bars.slice(0, Math.min(50, count)) }, profile);
    for (let repetition = 0; repetition < 3; repetition++) {
        if (typeof Bun.gc === 'function')
            Bun.gc(true);
        calls = 0;
        const before = memory(), t = performance.now();
        let result: any;
        try {
            result = engine(input, profile);
        }
        catch (e) {
            runs.push({ repetition, status: 'refusal', reason: String(e), calculationMs: performance.now() - t, intlCalls: calls, before, afterCalculation: memory() });
            continue;
        }
        const calculationMs = performance.now() - t, afterCalculation = memory(), intlCalls = calls, h = performance.now(), full = digest(result), digestMs = performance.now() - h;
        let matches = 0, crossing = 0;
        for (const o of result.observations)
            for (const m of o.matches) {
                matches++;
                if (m.relation === 'crossing')
                    crossing++;
            }
        const instances = result.instances.length, observations = result.observations.length, afterDigest = memory();
        result = undefined;
        if (typeof Bun.gc === 'function')
            Bun.gc(true);
        runs.push({ repetition, status: 'ok', calculationMs, intlCalls, instances, observations, matches, crossing, ...full, digestMs, before, afterCalculation, afterDigest, afterReleaseGc: memory() });
    }
}
finally {
    Intl.DateTimeFormat.prototype.formatToParts = fn;
}
const stats = (key: string) => { const values = runs.map(r => r[key]).sort((a, b) => a - b); return { median: values[1], max: values.at(-1) }; };
console.log(JSON.stringify({ schema: 'kz-hardening-benchmark-v1', mode, count, scenario, status: runs.every(r => r.status === 'ok') ? 'ok' : 'refusal', runtime: process.versions, initial, afterInput, calculationMs: stats('calculationMs'), intlCalls: stats('intlCalls'), runs, maxRssKiB: process.resourceUsage().maxRSS, limits: killZoneResourceLimits, notes: 'isolated child per mode/size/scenario; three sequential runs; forced GC between repetitions; OS high-water RSS includes input/result/hash accounting; no mobile/RAM certification' }));
