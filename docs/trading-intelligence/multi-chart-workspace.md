# Multi-chart workspace — phase 1

Baseline: 9fbe4beebdb1a4e64d46fb86b2ec6ffc083f6624 (PR #178). Pure workspace model only, no runtime changes.

## Current dependencies

- main.ts mounts one #chart and one market screen.
- chart/candlesticks.ts owns market state but also mounts chart-type dialogs, timezone selector, drawings, indicators, countdown and price-scale controls. No complete disposal contract is exposed.
- chart/chart-types.ts uses global DOM IDs and handlers. Multiple full mounts would compete for controls.
- ui/market-screen.ts owns one requested/displayed selection and legacy preferences. Portfolio manager and poller must remain singletons.
- data/market-polling.ts registers a visibility listener; chart/price-scale.ts registers global gesture handlers. Both need disposal before repeated mounts.
- drawings/engine.ts maintains its own ticker documents and write queues. storage/drawings.ts writes whole documents by ticker; independent writers can overwrite changes. Centralize ownership, undo/redo, alerts and financial projections before multiple editable views.
- Cache market data by ticker/timeframe/grid version, share immutable snapshots and in-flight requests, cancel stale results. Keep source version validation.
- Existing SMC/ICT, position engine, data collection, backup and single-chart behavior are unchanged.

## Contract

Stable slots a/b/c with independent instrument, timeframe, type and active pane. Seven layout IDs: single, two rows/columns, three rows/columns, one above two, one left of two. These identify logical layouts, not implemented CSS. Hidden slots retain settings but must release live resources. Initial slot A inherits legacy selection when wired; B/C initially copy it. Same ticker in multiple slots is valid, but drawing ownership is shared per ticker. Versioned decoding is all-or-nothing; no storage writes in this phase.

## Delivery gates

1. Pure model and tests (this PR).
2. Extract disposable renderer, separate shared controls and singleton services; preserve single-chart behavior.
3. Layout shell and active-pane routing; independent loading, request cancellation and resource release. Start candles/bars/line; gate footprint until its lifecycle is verified.
4. Central drawing and portfolio projection ownership; regression cases for same ticker/different TF, edit, undo/redo, reload, financial invariants.
5. Optional UTC-based time/crosshair sync, independent axes by default. Overlay comparison needs separate normalization and axis semantics.
6. Persist workspace separately from legacy preferences; validate backup integration and corruption recovery.
7. iPhone Safari/PWA layout, rotation, touch gestures, repeated switching, slow network and memory/Worker cleanup.

Each runtime phase requires unit tests, production build, Worker smoke, exact-HEAD CI and UI acceptance before publication.
