# MOEX Margin Map V3.2 — data audit and model contract

Status: research/design baseline, 2026-12-29. This document does not change the published V2 or V3.1 page.

## Executive finding

The V3.1 live map is not a liquidation model. `scripts/oi-m5.cjs` collects aggregate `OPENPOSITION`, trade price and `QUANTITY` from the MOEX ISS futures trade tape. `scripts/oi-m5-v3.cjs` converts positive aggregate-OI changes into scenario price buckets using a volatility-derived offset. It has no long/short split, participant segment, entry-price distribution, client equity, broker risk category or liquidation threshold. Its output must remain labelled as a scenario OI map.

A materially better source has been confirmed on all three official MOEX perpetual-futures pages: the Open Positions panel publishes long/short positions split by individuals/legal entities, participant counts, daily changes, total open interest and a source update time. MOEX's 2026-12-22 announcement says the open-position service is updated every five minutes and published in real time. This is distinct from the quotes panel, which is delayed by 15 minutes.

## Sources and what they actually provide

### A. MOEX perpetual-futures pages — source content confirmed, machine API pending

Official pages:
- IMOEXF: https://www.moex.com/ru/derivatives/perpetual-futures/IMOEXF
- CNYRUBF: https://www.moex.com/ru/derivatives/perpetual-futures/CNYRUBF
- USDRUBF: https://www.moex.com/ru/derivatives/perpetual-futures/USDRUBF
- Market-wide open positions: https://www.moex.com/ru/derivatives/open-positions
- MOEX announcement (2026-12-22): https://www.moex.com/n107393

The page content has now been independently confirmed for all three exact perpetual SECIDs. It exposes FIZ/YUR long and short contract counts, participant counts, daily change in contracts and percent, total OI, and a displayed last-update time. The page-observed values for all three instruments reconcile: FIZ and YUR long-position counts sum to the same number as FIZ and YUR short-position counts, and the displayed aggregate open-position total is twice that one-sided sum. These are live page values and can change; do not hard-code them. The reconciliation invariant is `FIZ_LONG + YUR_LONG == FIZ_SHORT + YUR_SHORT` and `TOTAL_OI == FIZ_LONG + YUR_LONG + FIZ_SHORT + YUR_SHORT`.

MOEX's 2026-12-22 announcement states that open-position data is updated every five minutes and published in real time. The 15-minute delay shown on the perpetual pages applies to the quotes panel, not to the Open Positions panel. Preserve separate freshness metadata for each source. The page exposes a last-update time (UTC+3); raw timezone semantics and publication lag still need validation against captured responses.

MOEX explicitly confirms that current and historical positioning can be downloaded in CSV and XLSX. The announcement establishes this export capability but does not specify a stable API/XHR contract or retention window. The underlying JSON/XHR route, response schema/versioning, anonymous access/CORS behavior, export query parameters and historical depth remain unverified. The pages also show separate buy/sell initial-margin and risk-category-adjusted values, but this audit has not captured their machine-readable fields. Do not implement an HTML scraper or guess an API URL. First capture the supported CSV/XLSX exports for all three instruments and inspect the page's network requests; keep automated collection disabled until the source contract is reproducible.

### B. FUTOI / AlgoPack — historical intraday positioning, subject to entitlement and coverage

Documented endpoint:
`https://apim.moex.com/iss/analyticalproducts/futoi/securities`

Fields include `ticker`, `clgroup`, `pos`, `pos_long`, `pos_short`, `pos_long_num`, `pos_short_num`, `tradedate`, `tradetime`, and `systime`.

The current FUTOI field reference documents `TRADETIME` as `time:10` and `SYSTIME` as `datetime:19`; the public five-minute historical tool exposes data no newer than 15 days before the current date. Older MOEX FUTOI documentation describes a different legacy response with `MOMENT` and time-only `SYSTIME`, and its sample schema does not contain the modern `TRADEDATE` field. These are distinct schema variants, not interchangeable aliases. The current normalizer intentionally targets the modern schema and fails closed on the legacy shape until a real response fixture and explicit adapter are available. The endpoint requires authorized API access. FUTOI is documented as futures-underlying / short-code aggregate data and must not be treated as exact single-contract positioning without confirming its aggregation scope.

References:
- https://docshub.moex.com/docs/protocols/ISS/data_mcp/tools_reference
- https://github.com/moexalgo/moexalgo.github.io/blob/main/docs/description/futoi.md
- https://github.com/moexalgo/algopack-skills/blob/main/skills/algopack-futoi/SKILL.md

### C. Contract and margin mechanics

MOEX's December 2026 perpetual-futures guide confirms:
- perpetual contracts are daily contracts with automatic prolongation;
- variation margin is settled through clearing;
- initial margin depends on exchange risk rates and client risk category;
- brokers may require more collateral than MOEX;
- portfolio offsets / inter-contract spreads can reduce required collateral;
- published reference margin is not an individual account's maintenance margin or liquidation threshold.

Reference: https://www.moex.com/media/files/rynki/4643-gid-vechnye-fyuchersy-dekabr-2026.pdf

### D. Perpetual-futures forced-execution events are not margin liquidations

MOEX's SPECTRA / PLAZA II protocol documents special trade flags for termination of perpetual-futures obligations: voluntary exercise, forced execution of an unmatched opposing position, linked-contract execution, and partial voluntary exercise with forced closure of one party. Clearing reports also expose `pos_enforcement_exec` and `pay_enforcement_exec` for this forced-exercise mechanism.

This is a contract-exercise / obligation-termination process, not evidence of broker margin liquidation. The word "forced" in these protocol fields must not be interpreted as a margin call, stop-out, liquidation, or an exchange-wide liquidation event. Do not add these counts to a liquidation series or use them to calibrate price-level liquidation zones. They may be investigated as a separate operational event series only if the corresponding authenticated clearing/trade data becomes available and its coverage is proven.

References:
- https://ftp.moex.com/pub/ClientsAPI/Spectra/CGate/test/docs/p2gate_en.html
- https://ftp.moex.com/pub/ClientsAPI/Spectra/Docs/p2gate_en.pdf

## Mapping and scope

The initial instrument scope remains exactly:
- IMOEXF
- CNYRUBF
- USDRUBF

Do not map these instruments to FUTOI underlyings by string similarity. Resolve exact official product codes and aggregation semantics from source metadata first. In particular, do not substitute Si or CNY quarterly-futures positioning for USDRUBF/CNYRUBF perpetual positions without explicitly modelling and labelling the basis / cross-contract relationship.

The official MOEX pages are confirmed as the source of current per-perpetual-contract positioning, with five-minute updates and downloadable CSV/XLSX history. The remaining gates are a reproducible machine-readable/export contract, historical retention, exact timestamps and same-time reconciliation against PriceSketch's ISS tape. Do not substitute FUTOI underlying aggregates for these exact perpetual-contract figures.

## Existing PriceSketch data already available — confirmed code audit

The repository already contains a useful part of the required source integration. This must be reused rather than replaced with a second independent feed.

### 1. Intraday open interest and price

`scripts/oi-m5.cjs` already requests the public ISS trade tape for the exact three SECIDs:
- `IMOEXF`
- `CNYRUBF`
- `USDRUBF`

It records five-minute OHLC for trade price and `OPENPOSITION`, plus trade volume and count. It reconciles completed sessions against RFUD daily history (`VOLUME`, `OPENPOSITION`, `CLOSE`) and marks only exact matches `verified`. The existing rolling archive and workflow are already operational infrastructure. Reuse its validated prices/OI and timestamps for the V3.2 historical matrix; do not build a parallel M5 tape collector.

Semantics: trade-tape `OPENPOSITION` is aggregate contract open interest, not long/short account totals. It does not identify which side opened/closed or whether a reduction was caused by liquidation.

### 2. Existing ISS margin metadata

`docs/trading-intelligence/market-audit-140/audit.json` contains a successful ISS metadata audit from 2026-12-17 for the relevant SECIDs. The response includes:
- `INITIALMARGIN` — exchange guarantee / initial-margin value in the security metadata;
- `IMTIME` — timestamp when that guarantee value was calculated;
- `PREVOPENPOSITION` — aggregate open positions from the previous trading day;
- contract multiplier / lot size, tick size and price limits.

The archived values in that dated audit are:
- IMOEXF: INITIALMARGIN 2,237.04 RUB;
- CNYRUBF: INITIALMARGIN 998.04 RUB;
- USDRUBF: INITIALMARGIN 12,574.33 RUB.

These are historical values from 2026-12-17, not current values. The existing collector `scripts/oi-m5.cjs` does not currently persist refreshed `INITIALMARGIN` / `IMTIME` alongside its live M5 snapshots. The V3.2 work should extend/reuse the existing ISS metadata request and persist freshness/provenance, rather than treating this archived audit as live margin.

The official ISS documentation defines `INITIALMARGIN` as the guarantee amount and `IMTIME` as its calculation time. This is not a liquidation price, not a universal maintenance-margin threshold, and not an account-specific collateral requirement. MOEX's risk calculation can be portfolio-based and account/client-category dependent; portfolio offsets and broker overlays matter.

The MOEX public FIX interface separately documents `InitialMarginOnBuy` and `InitialMarginOnSell` for futures. That is a potentially useful side-specific margin input, but it is **not** part of the currently implemented ISS `INITIALMARGIN` field and is not currently collected by PriceSketch. Access/entitlement and a supported data route must be verified before implementation.

### 3. Existing position engine is not market positioning data

`src/position-engine/` already supports per-position `goPerUnit` and deliberately returns `marginUnknown` when it is absent. This is a local portfolio calculator, not a feed of aggregate market positions. Do not use the user's private position/journal data as input to a public market heatmap, and do not change that financial engine for this task.

### 4. V2 is not available as source code in this repository

`docs/trading-intelligence/moex-margin-map-v2-backup.md` explicitly says V2's source is not present in the repository; it preserves only the external hosted URL. Therefore, this code audit can reuse V3.1's ISS tape and the archived market audit, but cannot claim to have inspected V2's internal calculations.

## V3.2 model layers

1. **Observed positioning** — FIZ/YUR long and short contracts, participant counts, total OI, source timestamp and delay. Preserve source units and provenance.
2. **Observed margin context** — current MOEX initial-margin values by side/risk category where the source provides them. Never label these as maintenance margin or liquidation prices.
3. **Scenario risk field** — estimate price-stress bands separately for long and short cohorts. Any assumed capital buffer / risk multiplier must be visible, configurable and clearly identified as a scenario, not an observed account property.
4. **Historical heatmap** — append immutable timestamped snapshots and combine them with matching price history. Each cell must be derived from an actual snapshot/time and price bin; never stretch a current snapshot over historical columns.
5. **Presentation** — CoinGlass-style price × time heatmap, current-price line, latest right-hand profile, instrument and range selectors, source freshness, and cell tooltip. Long-risk and short-risk layers must be distinguishable. If no trustworthy historical snapshots exist for a selected range, show the available period honestly.

## Non-negotiable semantics

- Do not call a cell "actual liquidations" or a dollar liquidation amount.
- Do not infer participant-level leverage or entry price from cohort totals.
- Do not infer a long/short split from total OI.
- Do not convert initial margin into a liquidation distance without a separately justified model.
- Do not mix perpetual and quarterly contract positioning without an explicit basis model.
- Preserve the existing V2 and V3.1 URLs/data. V3.2 is a separate follow-up implementation.
- Do not expose API tokens in browser code, static JSON, logs, or committed files. Any authenticated collector must run server-side / in CI using a secret and publish only sanitized derived data.

## Implementation gates

Before enabling the new map:
1. Capture the supported MOEX CSV/XLSX exports and identify a reproducible machine-readable endpoint or stable export route for each of the three perpetual contracts.
2. Verify the same schema and instrument identity for all three instruments; verify timestamp timezone, publication delay, CORS/authentication, update cadence and failure behavior.
3. Capture and validate real source responses; check cohort arithmetic against total OI and the published daily-change fields.
4. Confirm which margin values are available for each risk category and whether they are current.
5. Establish a durable snapshot archive and verify the actual historical depth/cadence before offering 12h/24h/3d/7d/30d selectors.
6. Implement deterministic unit tests with real-shape fixtures and explicit missing/stale/mismatch cases.
7. Only then implement the price × time matrix and the V3.2 interface.

## Current status

- V3.1 source audit: complete; it is a scenario map based on aggregate OI changes, not a liquidation map.
- MOEX perpetual positioning source: page fields and five-minute publication cadence confirmed for all three instruments; CSV/XLSX export capability confirmed; raw export/API schema, historical depth and live automated access still pending.
- FUTOI schema and access-delay audit: complete at documentation level.
- Programmatic endpoint discovery and live response validation: pending.
- Position-to-risk model validation: pending.
- V3.2 collector, model, UI and browser acceptance: not yet implemented.
