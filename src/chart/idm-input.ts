import type { MoexCandle } from '../data/moex';
import { candleCloseTime } from '../data/candle-close';
import type { Timeframe } from '../data/instruments';
import type { SmcInput } from '../trading-intelligence/smc/contracts';

/** Время получения снимка — верхняя граница доступности. Последняя свеча всегда исключена. */
export function idmChartInput(data: readonly MoexCandle[], symbol: string, timeframe: Timeframe,
  tickSize: number, version: string, receivedAt: number): SmcInput {
  const bars = [];
  for (let i = 0; i + 1 < data.length && data[i + 1].time <= receivedAt; i++) {
    const b = data[i];
    const closeTime = candleCloseTime(b.time, timeframe);
    if (closeTime <= b.time || closeTime > data[i + 1].time)
      throw new RangeError('Неизвестная граница закрытия свечи IDM');
    bars.push({ ...b, closeTime, closed: true, availableAt: receivedAt });
  }
  return { bars, symbol, timeframe, tickSize, version, asOf: receivedAt };
}
