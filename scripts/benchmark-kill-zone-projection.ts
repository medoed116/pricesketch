import { projectKillZones } from '../src/trading-intelligence/time/kill-zone-projection';
import { killZones } from '../src/trading-intelligence/time/kill-zones';
import { researchNewYorkProfile } from '../src/trading-intelligence/time/kill-zone-profiles';
import type { SmcInput } from '../src/trading-intelligence/smc/contracts';
const count = Number(process.argv[2]), scenario = process.argv[3] ?? 'minute', mode = process.argv[4] ?? 'projection';
if (![500, 1000, 2000, 3264, 5000, 50000].includes(count) || !['minute', '3h'].includes(scenario) || !['projection', 'batch'].includes(mode))
    throw Error('arguments');
const memory = () => ({ rss: process.memoryUsage().rss, heap: process.memoryUsage().heapUsed });
const baseline = memory(), step = scenario === 'minute' ? 60 : 10800, start = Date.parse('2026-02-15T00:00Z') / 1000;
const input: SmcInput = { symbol: 'SYNTHETIC', timeframe: scenario, version: '1', tickSize: .1, asOf: start + count * step, bars: Array.from({ length: count }, (_, i) => ({ time: start + i * step, closeTime: start + (i + 1) * step, availableAt: start + (i + 1) * step, closed: true, open: 100, close: 100, high: 102 + Math.sin(i), low: 98 - Math.cos(i), volume: 0 })) };
const afterInput = memory(), profile = researchNewYorkProfile(), runs: any[] = [];
for (let repeat = 0; repeat < 3; repeat++) {
    Bun.gc(true);
    const before = memory(), t = performance.now();
    let output: any;
    try {
        output = mode === 'projection' ? projectKillZones(input, profile, true) : killZones(input, profile);
        const elapsedMs = performance.now() - t, after = memory();
        let bytes = 2;
        // По records: без монолитной строки полного результата; byte count отдельно от calc.
        const countStart = performance.now();
        for (const [key, value] of Object.entries(output)) {
            bytes += Buffer.byteLength(JSON.stringify(key)) + 2;
            if (Array.isArray(value)) {
                bytes += 2;
                for (const item of value)
                    bytes += Buffer.byteLength(JSON.stringify(item)) + 1;
            }
            else
                bytes += Buffer.byteLength(JSON.stringify(value));
        }
        runs.push({ status: 'success', elapsedMs, before, after, byteCountMs: performance.now() - countStart, jsonBytesEstimate: bytes, boxes: output.boxes?.length, drawable: output.boxes?.filter((b: any) => b.high !== null).length, partial: output.boxes?.filter((b: any) => b.range === 'partial').length, unavailable: output.boxes?.filter((b: any) => b.range === 'unavailable').length, instances: output.instances?.length, observations: output.observations?.length });
    }
    catch (e) {
        runs.push({ status: 'refused', elapsedMs: performance.now() - t, error: String(e), before, after: memory() });
    }
    output = undefined;
    Bun.gc(true);
    runs.at(-1).afterGC = memory();
}
const times = runs.map(r => r.elapsedMs).sort((a, b) => a - b);
console.log(JSON.stringify({ environment: 'isolated cloud Bun; not iPhone', count, scenario, mode, baseline, afterInput, medianMs: times[1], maxMs: times[2], peakRssProcess: process.resourceUsage().maxRSS * 1024, runs }));
