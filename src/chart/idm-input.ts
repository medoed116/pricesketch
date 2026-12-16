import type { MoexCandle } from '../data/moex';
import { candleCloseTime } from '../data/candle-close';
import type { Timeframe } from '../data/instruments';
import type { SmcInput } from '../trading-intelligence/smc/contracts';

export interface IdmBoundaryConflict { begin: number; scheduledEnd: number; nextBegin: number }

/** После конфликта нужен новый прогрев: через неизвестный бар нельзя переносить структуру. */
export function idmChartInput(data: readonly MoexCandle[], symbol: string, timeframe: Timeframe,
  tickSize: number, version: string, receivedAt: number) {
  const bars: SmcInput['bars'][number][] = [];
  const archiveEnds: number[] = [];
  const conflicts: IdmBoundaryConflict[] = [];
  for (let i = 0; i + 1 < data.length && data[i + 1].time <= receivedAt; i++) {
    const b = data[i], nextBegin = data[i + 1].time;
    if (nextBegin <= b.time) throw new RangeError('Нарушен порядок свечей IDM');
    const closeTime = candleCloseTime(b.time, timeframe);
    if (closeTime <= b.time || closeTime > nextBegin) {
      conflicts.push({ begin: b.time, scheduledEnd: closeTime, nextBegin });
      if (bars.length > (archiveEnds.at(-1) ?? 0)) archiveEnds.push(bars.length);
      continue;
    }
    bars.push({ ...b, closeTime, closed: true, availableAt: receivedAt });
  }
  const input: SmcInput = { bars, symbol, timeframe, tickSize, version, asOf: receivedAt };
  return { input, conflicts, archiveEnds };
}
