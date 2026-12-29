/** Explicit session-calendar completeness guard for settlement D/W/M projections.
 * Expected dates must come from a separately verified MOEX trading-session source.
 * Never infer sessions from weekdays, gaps, or the candle series itself.
 */
export function verifyDailyCoverage(
  observedDates: readonly string[],
  expectedTradingDates: readonly string[],
  periodStart: string,
  periodEnd: string,
): { complete: true } | { complete: false; reason: string; dates: string[] } {
  const valid = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d)
    && !Number.isNaN(Date.parse(d + 'T00:00:00Z'))
    && new Date(d + 'T00:00:00Z').toISOString().slice(0, 10) === d;
  if (!valid(periodStart) || !valid(periodEnd) || periodStart > periodEnd)
    return { complete: false, reason: 'invalid-period', dates: [] };
  for (const dates of [observedDates, expectedTradingDates]) {
    if (dates.some(d => !valid(d) || d < periodStart || d > periodEnd) || new Set(dates).size !== dates.length)
      return { complete: false, reason: 'invalid-or-duplicate-dates', dates: [] };
  }
  // An empty expected set is not evidence of a closed market or a complete series.
  if (!expectedTradingDates.length)
    return { complete: false, reason: 'missing-calendar-evidence', dates: [] };
  const expected = new Set(expectedTradingDates), observed = new Set(observedDates);
  const missing = expectedTradingDates.filter(d => !observed.has(d)).sort();
  if (missing.length) return { complete: false, reason: 'missing-trading-days', dates: missing };
  const unexpected = observedDates.filter(d => !expected.has(d)).sort();
  if (unexpected.length) return { complete: false, reason: 'unexpected-trading-days', dates: unexpected };
  return { complete: true };
}
