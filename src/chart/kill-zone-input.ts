import type { MoexCandle } from '../data/moex';
import { candleCloseTime } from '../data/candle-close';
import { timeframes } from '../data/instruments';
import type { Timeframe } from '../data/instruments';
import type { SmcInput } from '../trading-intelligence/smc/contracts';
import type { KillZoneProfile } from '../trading-intelligence/time/kill-zone-profiles';
import { canonicalTimeContext, normalizeKillZoneProfile } from '../trading-intelligence/time/kill-zone-profiles';
/** Последний бар исключён; следующий бар подтверждает наличие истории, но не задаёт её closeTime. */
export function killZoneChartInput(data: readonly MoexCandle[], symbol: string, frame: string, tickSize: number, version: string, now: number): SmcInput {
    if (!timeframes.includes(frame as Timeframe))
        throw new RangeError('Unsupported Kill Zones timeframe');
    return { symbol, timeframe: frame, tickSize, version, asOf: now, bars: data.slice(0, -1).map((b, i) => {
            const closeTime = candleCloseTime(b.time, frame as Timeframe);
            if (closeTime <= b.time || closeTime > data[i + 1].time)
                throw new RangeError('Invalid MOEX candle boundary for Kill Zones');
            return { ...b, closeTime, closed: closeTime <= now && data[i + 1].time <= now, availableAt: now };
        }) };
}
/** Сравнивается ограниченное окно, не вся история графика; wall clock сам по себе не новая ревизия данных. */
export class KillZoneInputTracker {
    private key?: string;
    private revision = 0;
    refreshAt = Infinity;
    clear() { this.key = undefined; this.refreshAt = Infinity; }
    prepare(data: readonly MoexCandle[], symbol: string, frame: string, tick: number, profile: KillZoneProfile, now: number, dataVersion?: number) {
        const normalized = normalizeKillZoneProfile(profile), input = killZoneChartInput(data, symbol, frame, tick, 'pending', now);
        const key = canonicalTimeContext({ symbol, frame, tick, dataVersion: dataVersion ?? null, profile: normalized, bars: input.bars.map(({ availableAt, ...bar }) => bar) });
        if (key === this.key && now < this.refreshAt)
            return undefined;
        if (key !== this.key)
            this.revision++;
        this.key = key;
        this.refreshAt = Infinity;
        input.version = `kill-zone-chart-${dataVersion ?? 'unknown'}-${this.revision}`;
        return { input, profile: normalized };
    }
}
