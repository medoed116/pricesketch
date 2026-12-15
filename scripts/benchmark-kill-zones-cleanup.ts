import { killZones as current } from '../src/trading-intelligence/time/kill-zones';
import { killZones as baseline } from '../tests/helpers/kill-zones-08d2/kill-zones';
import { researchNewYorkProfile } from '../src/trading-intelligence/time/kill-zone-profiles';
import type { SmcInput } from '../src/trading-intelligence/smc/contracts';
const [mode, scenario] = process.argv.slice(2);
if (!['before', 'after'].includes(mode) || !['minute', 'coarse'].includes(scenario))
    throw new Error('before|after minute|coarse');
const phase = () => ({ rss: process.memoryUsage.rss(), heapUsed: process.memoryUsage().heapUsed, heapTotal: process.memoryUsage().heapTotal }), initial = phase(), n = 50000, step = scenario === 'minute' ? 60 : 10800, start = Date.parse('2026-02-15T00:00:00Z') / 1000;
const input: SmcInput = { symbol: 'SYNTHETIC', timeframe: scenario === 'minute' ? '1m' : '3h', version: 'cleanup-v1', tickSize: .1, asOf: start + n * step, bars: Array.from({ length: n }, (_, i) => ({ time: start + i * step, closeTime: start + (i + 1) * step, availableAt: start + (i + 1) * step, closed: true, open: 10, high: 12, low: 9, close: 11, volume: 1 })) };
const engine = mode === 'before' ? baseline : current, p = researchNewYorkProfile(), afterInput = phase();
// Отдельная функция завершает stack frame с graph references до GC в вызывающем коде.
function run() { const t = performance.now(), r = engine(input, p); return { calculationMs: performance.now() - t, observations: r.observations.length, instances: r.instances.length, afterCalculation: phase() }; }
const runs = [];
for (let i = 0; i < 3; i++) {
    if (typeof Bun.gc === 'function')
        Bun.gc(true);
    const before = phase(), r = run();
    if (typeof Bun.gc === 'function')
        Bun.gc(true);
    runs.push({ repetition: i, before, ...r, afterReturnedGc: phase() });
}
console.log(JSON.stringify({ schema: 'kill-zones-cleanup-v1', mode, scenario, count: n, initial, afterInput, runs, maxRssKiB: process.resourceUsage().maxRSS, notes: 'separate process, no reference result/hash/serialization retained; forced GC after function returns; phase RSS and whole-process high-water, not precise engine RAM or release guarantee' }));
