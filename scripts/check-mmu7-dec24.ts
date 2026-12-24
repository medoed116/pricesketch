import { findInstrument } from '../src/data/instruments';
import { loadMoexHistory } from './market-moex';

const instrument = findInstrument('MMU7');
if (!instrument || instrument.series || instrument.contract !== 'MMU7')
  throw new Error('MMU7 instrument routing is invalid');

let failures = 0;
for (const interval of ['1m', '10m', '1h'] as const) {
  try {
    const candles = await loadMoexHistory(instrument, [], interval, '2026-12-24', '2026-12-24');
    console.log(JSON.stringify({ ticker: 'MMU7', interval, date: '2026-12-24', count: candles.length, lastTwelve: candles.slice(-12) }));
    if (!candles.length) throw new Error('MOEX returned zero candles');
  } catch (error) {
    failures++;
    console.error('MMU7', interval, String(error));
  }
}
if (failures) process.exitCode = 1;
