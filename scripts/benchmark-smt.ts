import { smtDivergence } from '../src/trading-intelligence/smc/smt';
import type { SmcInput } from '../src/trading-intelligence/smc/contracts';

const size = Number(process.argv[2]);
if (![500, 5000, 50000].includes(size)) throw new RangeError('Expected 500, 5000 or 50000');

function sample(symbol: string, offset: number): SmcInput {
  const bars = Array.from({ length: size }, (_, i) => {
    const time = 60 * i + offset;
    const price = 100 + 5 * Math.sin(i * Math.PI / 4) + (offset ? -1 : 1) * (i % 256) / 100;
    return { time, closeTime: time + 60, availableAt: time + 60, closed: true,
      open: price, high: price + 1, low: price - 1, close: price, volume: 1 };
  });
  return { symbol, bars, timeframe: '1m', tickSize: offset ? .05 : .01, version: 'fixture', asOf: size * 60 + 1 };
}

const a = sample('A', 0), b = sample('B', 1);
const start = performance.now();
const result = smtDivergence(a, b, {
  pivot: { left: 2, right: 2, scale: 'swing', equalPolicy: 'reject' },
  correlation: 'positive', toleranceSeconds: 1, maxSpanSeconds: 600,
});
const ms = performance.now() - start;
console.log(JSON.stringify({ bun: Bun.version, size, ms: +ms.toFixed(3), pairs: result.pairs.length,
  events: result.events.length, peakRssKiB: process.resourceUsage().maxRSS }));
