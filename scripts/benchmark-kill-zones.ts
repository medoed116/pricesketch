import { killZones } from '../src/trading-intelligence/time/kill-zones';
import { researchNewYorkProfile } from '../src/trading-intelligence/time/kill-zone-profiles';
import type { SmcInput } from '../src/trading-intelligence/smc/contracts';
const count = Number(process.argv[2]), scenario = process.argv[3];
if (![500, 5000, 50000].includes(count) || !['minute', 'coarse-overlap'].includes(scenario))
    throw new Error('Usage: bun benchmark-kill-zones.ts 500|5000|50000 minute|coarse-overlap');
const phase = () => ({ rss: process.memoryUsage.rss(), heapUsed: process.memoryUsage().heapUsed, heapTotal: process.memoryUsage().heapTotal });
const baseline = phase(), step = scenario === 'minute' ? 60 : 10800, start = Date.parse('2026-02-15T00:00:00Z') / 1000;
const input: SmcInput = { symbol: 'SYNTHETIC', timeframe: scenario === 'minute' ? '1m' : '3h', tickSize: .1, version: 'benchmark-v1', asOf: start + count * step, bars: Array.from({ length: count }, (_, i) => ({ time: start + i * step, closeTime: start + (i + 1) * step, availableAt: start + (i + 1) * step, closed: true, open: 10, high: 12, low: 9, close: 11, volume: 1 })) };
const afterInput = phase(), begin = performance.now(), result = killZones(input, researchNewYorkProfile()), calculationMs = performance.now() - begin, afterCalculation = phase();
// Пишем JSON по одному record: полная монолитная строка результата не удерживается.
const encoder = new TextEncoder();
let jsonBytes = 0, matches = 0, contained = 0, crossing = 0;
function size(v: any): number { if (v === null || typeof v !== 'object')
    return encoder.encode(JSON.stringify(v)).byteLength; let n = 2; if (Array.isArray(v)) {
    for (let i = 0; i < v.length; i++)
        n += (i ? 1 : 0) + size(v[i]);
}
else {
    let i = 0;
    for (const k of Object.keys(v))
        n += (i++ ? 1 : 0) + encoder.encode(JSON.stringify(k)).byteLength + 1 + size(v[k]);
} return n; }
const serializeStart = performance.now();
jsonBytes = size(result);
const byteCountMs = performance.now() - serializeStart;
for (const o of result.observations)
    for (const m of o.matches) {
        matches++;
        if (m.relation === 'contained')
            contained++;
        else
            crossing++;
    }
if (result.processedBars !== count || scenario === 'coarse-overlap' && (!matches || !crossing))
    throw new Error('Benchmark generator did not create stated load');
console.log(JSON.stringify({ schema: 'kill-zones-benchmark-v1', runtime: process.versions, count, scenario, calculationMs, byteCountMs, instances: result.instances.length, observations: result.observations.length, matches, contained, crossing, skipped: result.skippedWindows.length, jsonBytes, baseline, afterInput, afterCalculation, afterByteCount: phase(), maxRssKiB: process.resourceUsage().maxRSS, memoryNote: 'isolated process; phase/OS high-water RSS, not exact engine retained memory; JSON bytes are not RAM' }));
