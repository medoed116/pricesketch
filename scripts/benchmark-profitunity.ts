import { profitunity, profitunityFamilies, defaultProfile } from '../src/trading-intelligence/profitunity/engine';
import { calculateProfitunity } from '../src/trading-intelligence/profitunity/transport';
import type { SmcInput } from '../src/trading-intelligence/smc/contracts';
for (const size of [500, 5000]) {
    const input: SmcInput = { symbol: 'PF-BENCH', timeframe: '1', version: '1', tickSize: .01, asOf: size * 60, bars: Array.from({ length: size }, (_, i) => { const open = 100 + Math.sin(i * .31) * 5, close = 100 + Math.sin((i + 1) * .31) * 5; return { time: i * 60, closeTime: (i + 1) * 60, availableAt: (i + 1) * 60, closed: true, open, high: Math.max(open, close) + (i % 5 + 1) * .2, low: Math.min(open, close) - (i % 7 + 1) * .15, close, volume: 10 + i % 7 }; }) };
    const start = performance.now(), result = profitunity(input, { profile: 'ntd1998' }), coreMs = performance.now() - start;
    const begin = performance.now(), response = calculateProfitunity({ requestId: 1, input, jobs: profitunityFamilies.filter(family => family !== 'balance').map(family => ({ family, options: { profile: defaultProfile(family) }, observations: family === 'dimensions' })) });
    console.log(JSON.stringify({ size, coreMs, signals: result.signals.length, observations: result.observations.length, adapterMs: performance.now() - begin, transportOk: response.ok, ...(response.ok ? { transportedSignals: response.entries.reduce((sum, e) => sum + e.signals.length, 0) } : { refusal: response.error }), scope: 'cloud batch timing; not Worker RTT, retained RAM, phone or author equivalence' }));
}
