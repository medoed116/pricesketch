# Separate settlement-price display projection (not enabled)

## Evidence: MMM7, December 2026

Independent official archive queries in [diagnostic PR #154](https://github.com/medoed116/pricesketch/pull/154), [run 51129282679](https://github.com/medoed116/pricesketch/actions/runs/51129282679), confirmed that TradingView daily closes for 2, 4, 11 and 21 December equal MOEX `SETTLEPRICE`, not `CLOSE`. The four sampled High/Low pairs matched exactly. The 21 December open and volume did not.

Published minute artifact [run 51110827752](https://github.com/medoed116/pricesketch/actions/runs/51110827752): 19–21 December observed minute candles: O 2278.65, H 2281.25, L 2232, C 2232.10, V 2726. First observed minute is Saturday 09:59 MSK (O 2278.65, V 1). Excluding this one minute gives O 2277, H 2281.25, L 2232, C 2232.10, V 2725; together with SETTLEPRICE 2238.80, this matches TradingView's displayed OHLC and rounded 2.73K volume. Native daily volume 3017 differs from minute volume. This is observed evidence, not a general or proven TradingView session algorithm. In particular no fixed weekday/weekend time filter is introduced. The exchange's session rules should be sourced by actual trading date before implementing such reconstruction.

## Contract

- Preserve raw OHLCV unchanged. The module is not linked to chart, collection, persistence, indicators, alerts, portfolio or price engine.
- Decode historical RFUD rows by explicit security and trading date. Do not infer settlement from CLOSE, do not substitute missing values, reject duplicate/malformed rows and incompatible dates/identity.
- Current Moscow calendar date remains provisional/raw even if the evening settlement is already available; a past date without a confirmed settlement disables the projection.
- A settlement outside the observed High/Low cannot be represented as OHLC without changing observed extrema: disable projection rather than fabricate prices.
- D/W/M projections retain untouched Open, High, Low, Volume; weekly/monthly aggregation uses the final day's projected close, with explicit provisional flag if the current candle is present. Callers must supply full validated daily history covering the aggregation boundaries; pagination/trading-date completeness is not solved by this module.
- The displayed projection must never alter execution/position pricing, latest-trade line, or persisted raw history.
- Future integration: collect and validate a separate version-matched settlement stream, deal with continuous-contract identity/rollovers and missing historical data, audit all instruments, specify chart/indicator identity, expose optional mode with unavailable/provisional status and browser tests. No change to SMC/ICT implementation. No claim of full TradingView equality.

## W/M coverage gate (draft, not integrated)

`projectSettlementHistory(..., coverage)` now fails closed for W/M unless a nonempty `source` and explicit `expectedTradingDates` cover the **entire** first-to-last weekly/monthly calendar bucket. It compares the dates of raw daily candles to this independent session set; missing, duplicate, unexpected and malformed dates fail. A synthetic calendar in tests proves guard behavior, **not** actual MOEX schedule completeness. The caller must obtain authoritative, instrument/board-aware trading dates; never derive `expectedTradingDates` from the raw candles being checked. A simple source label is not authenticated provenance. For a currently open W/M period this gate intentionally blocks display until a policy for provisional partial periods and trusted future session dates is designed. Daily projection remains unchanged. No runtime chart integration, and no claim of TradingView equivalence.
