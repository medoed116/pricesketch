# MOEX Margin Map V3.2 — data audit and model contract

Status: research/design baseline, 2026-12-29. This document does not change the published V2 or V3.1 page.

## Executive finding

The V3.1 live map is not a liquidation model. `scripts/oi-m5.cjs` collects aggregate `OPENPOSITION`, trade price and `QUANTITY` from the MOEX ISS futures trade tape. `scripts/oi-m5-v3.cjs` converts positive aggregate-OI changes into scenario price buckets using a volatility-derived offset. It has no long/short split, participant segment, entry-price distribution, client equity, broker risk category or liquidation threshold. Its output must remain labelled as a scenario OI map.

A better source exists for the three selected perpetual futures: MOEX's official perpetual-futures product pages publish open-position statistics split into individuals/legal entities and long/short, plus participant counts. The pages state a 15-minute delay. The exact machine-readable endpoint used by those pages has not yet been verified; do not scrape an assumed endpoint or silently depend on page HTML.

## Sources and what they actually provide

### A. MOEX perpetual-futures pages — candidate source, not yet machine-validated

Official product pages to inspect:
- IMOEXF: https://www.moex.com/ru/derivatives/perpetual-futures/IMOEXF
- CNYRUBF: https://www.moex.com/ru/derivatives/perpetual-futures/CNYRUBF
- USDRUBF: https://www.moex.com/ru/derivatives/perpetual-futures/USDRUBF

The product pages are the correct first place to investigate current perpetual-contract positioning and margin context. However, this audit has **not** captured a reproducible machine-readable response from these pages. Do not treat a visual page label, an inferred embedded request, or a search snippet as a verified API contract. The exact availability of FIZ/YUR long/short quantities, participant counts, total OI, risk-category margin values, update cadence, delay, and historical retention for all three perpetual tickers remains unverified until raw responses are captured and reconciled.

These pages remain a candidate source only. The V3.2 collector must fail closed until the schema and entitlement are proven for each exact instrument.

### B. FUTOI / AlgoPack — historical intraday positioning, subject to entitlement and coverage

Documented endpoint:
`https://apim.moex.com/iss/analyticalproducts/futoi/securities`

Fields include `ticker`, `clgroup`, `pos`, `pos_long`, `pos_short`, `pos_long_num`, `pos_short_num`, `tradedate`, `tradetime`, and `systime`.

The current MOEX Documentation Hub describes public five-minute history with a minimum 15-day delay; the Starter token also has T-15-day access. The endpoint requires an authorized API token. FUTOI is documented as futures-underlying / short-code aggregate data and must not be treated as exact single-contract positioning without confirming its aggregation scope. The MOEX AlgoPack documentation describes FIZ/YUR segmentation and aggregation across active series for an underlying. This source is therefore suitable for delayed historical research/calibration if the exact asset coverage and token entitlement are confirmed; it is not a substitute for the current perpetual-page feed.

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

## Mapping and scope

The initial instrument scope remains exactly:
- IMOEXF
- CNYRUBF
- USDRUBF

Do not map these instruments to FUTOI underlyings by string similarity. Resolve exact official product codes and aggregation semantics from source metadata first. In particular, do not substitute Si or CNY quarterly-futures positioning for USDRUBF/CNYRUBF perpetual positions without explicitly modelling and labelling the basis / cross-contract relationship.

The official MOEX pages are the first candidate to investigate for per-perpetual-contract statistics, but no such dataset is considered confirmed until raw responses are captured and reconciled. The endpoint, response schema, CORS/access policy, update cadence, delay and historical retention remain implementation gates.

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
1. Identify the official machine-readable endpoint behind each of the three MOEX perpetual-futures pages, or obtain a documented supported API route.
2. Verify the same schema and instrument identity for all three instruments; verify timestamp timezone, publication delay, CORS/authentication, update cadence and failure behavior.
3. Capture and validate real source responses; check cohort arithmetic against total OI and the published daily-change fields.
4. Confirm which margin values are available for each risk category and whether they are current.
5. Establish a durable snapshot archive and verify the actual historical depth/cadence before offering 12h/24h/3d/7d/30d selectors.
6. Implement deterministic unit tests with real-shape fixtures and explicit missing/stale/mismatch cases.
7. Only then implement the price × time matrix and the V3.2 interface.

## Current status

- V3.1 source audit: complete; it is a scenario map based on aggregate OI changes, not a liquidation map.
- MOEX perpetual-page machine-readable field audit: not yet complete; pages identified, raw source schema unverified.
- FUTOI schema and access-delay audit: complete at documentation level.
- Programmatic endpoint discovery and live response validation: pending.
- Position-to-risk model validation: pending.
- V3.2 collector, model, UI and browser acceptance: not yet implemented.
