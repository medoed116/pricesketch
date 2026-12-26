export const snapshotLifetimeMs = 35 * 60_000;

export type MarketFreshness = 'closed' | 'unknown' | 'stale-snapshot' | 'quiet-market' | 'recent-trade';

/**
 * The timestamp of the last trade is not the timestamp of the last successful data collection.
 * A liquid market can have no trades for hours; only the snapshot timestamp measures
 * whether our published collection is current.
 */
export function marketFreshness(input: {
  closed: boolean;
  lastMinute?: number;
  updatedAt: string;
  nowMs: number;
  maxSnapshotAgeMs?: number;
  quietTradeAgeMs?: number;
}): MarketFreshness {
  if (input.closed) return 'closed';
  const published = Date.parse(input.updatedAt);
  if (!Number.isFinite(published)) return 'unknown';
  if (input.nowMs - published > (input.maxSnapshotAgeMs ?? snapshotLifetimeMs)) return 'stale-snapshot';
  if (input.lastMinute === undefined || !Number.isFinite(input.lastMinute)) return 'unknown';
  if (input.nowMs - input.lastMinute * 1000 > (input.quietTradeAgeMs ?? 20 * 60_000)) return 'quiet-market';
  return 'recent-trade';
}
