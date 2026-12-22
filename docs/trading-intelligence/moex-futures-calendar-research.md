# MOEX authoritative futures session calendar — research, 2026-12-22

## Official source, not inferred from candles

MOEX publishes a machine-readable calendar through ISS. Official manual:
https://www.moex.com/files/4rkd3yjkghfhqz4h7g8rewetx4

- `/iss/calendars/futures?show_all_days=1&iss.only=off_days&from=YYYY-MM-DD&till=YYYY-MM-DD`:
  `off_days.tradedate,is_traded,trade_session_date,reason,updatetime`.
  `reason=W` denotes weekend additional session; `trade_session_date` is its assigned trading date; `reason=T` is a transferred trading day, not a weekend additional session. Null is **unknown**, not a closure.
- `/iss/calendars/futures/securities`: `securities.forts` lists `secid,expiration_date,end_date,weekend_session` (official manual: 0=eligible, 1=not eligible for weekend session). Need check exact JSON table shape and historical behavior, do not assume this is a per-date historical eligibility feed.
- `/iss/calendars/futures/session`: `session_schedule` includes `tradedate,secid,boardid,type,time_from,time_till,updatetime`. Verify whether historical queries are supported and how pagination works.
- MOEX says weekend futures trading belongs to the **next main-session trading day**: https://www.moex.com/ru/derivatives/weekend-session
- MOEX official 2026 calendar describes changed dates and weekend sessions: https://www.moex.com/media/files/news/kratkij-torg-kalendar.pdf

## Critical distinction

Calendar *calendar date* != session's *assigned trade date* != candle `begin` date. E.g. Saturday 2026-12-19 and Sunday 2026-12-20 weekend trades may contribute to Monday 2026-12-21 native daily candle. Never expect separate daily candles for weekend dates merely because `is_traded=1`. Never derive expected dates from raw candles being checked.

## Proposed independent verifier (NOT connected)

1. Fetch full-year authoritative calendar with `show_all_days=1`, page through responses, validate schema and every calendar day, capture URL, retrieval time, `updatetime`, content hash and source version. Treat absent/null days as unknown; fail closed.
2. Map each active calendar date to `trade_session_date` if supplied, else itself. Deduplicate **assigned** trading dates for expected native daily candle grid; keep all contributing calendar sessions as provenance.
3. Join contract lifetime and per-instrument weekend eligibility. Treat uncertainty about historical eligibility or exceptional halts as unknown, not expected/missing. Avoid asserting a day had trades merely because market was open.
4. Compare against native MOEX RFUD daily candles and independent RFUD `TRADEDATE/SETTLEPRICE`. Validate observed dates and settlement separately. Never use TradingView as the calendar authority.
5. Only after real responses and multiple contracts are audited, replace the temporary `SettlementCoverageEvidence` string label with verifiable typed provenance and enable W/M projections. Do not touch positions, SMC/ICT, alerts, raw data, chart UI, or merge PR #207.

## Open verification work

- Live ISS endpoint availability, rate limits, response pagination and data license/terms.
- Whether `futures/securities` reflects current eligibility only or historical date-scoped snapshots.
- Session exceptions, instrument suspension and low-liquidity zero-trade days.
- Differences between native daily date grouping and TradingView session grouping.
- Latest completed trading date and provisional weekly/monthly handling.
