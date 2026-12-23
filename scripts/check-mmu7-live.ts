import { findInstrument } from '../src/data/instruments';
import { findContracts, loadMoexHistory } from './market-moex';

// Live diagnostic, requires network access to MOEX ISS.
const instrument = findInstrument('MMU7');
const reference = findInstrument('MMH7');
if (!reference || reference.series || reference.contract !== 'MMH7') throw new Error('Invalid MMH7 reference routing');
if (!instrument || instrument.contract !== 'MMU7' || instrument.series) throw new Error('Invalid MMU7 routing');
const contracts = await findContracts(instrument);
if (contracts.length) throw new Error('MMU7 must use a direct FORTS contract');
const till = new Date().toISOString().slice(0,10);
let failures = 0;
for (const interval of ['1m','10m','1h','1D'] as const) {
  for (const candidate of [reference, instrument]) {
  try {
    const candles = await loadMoexHistory(candidate, [], interval, '2026-12-01', till);
    let previous = -Infinity;
    for (const c of candles) {
      if (!Number.isFinite(c.time) || c.time <= previous || ![c.open,c.high,c.low,c.close,c.volume].every(Number.isFinite)
        || c.high < Math.max(c.open,c.close,c.low) || c.low > Math.min(c.open,c.close,c.high) || c.volume < 0)
        throw new Error('Invalid OHLCV or ordering');
      previous = c.time;
    }
    console.log(JSON.stringify({ticker:candidate.ticker,interval,count:candles.length,first:candles[0]??null,last:candles.at(-1)??null}));
    if (!candles.length) throw new Error('No candles returned');
  } catch (error) { failures++; console.error(candidate.ticker+' '+interval+': '+String(error)); }
  }
}
if (failures) { console.error('Live MMH7/MMU7 comparative diagnostic failed: '+failures+' intervals'); process.exitCode = 1; }
