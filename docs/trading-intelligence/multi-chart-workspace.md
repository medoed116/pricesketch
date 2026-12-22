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

## Phase 2a — disposable read-only price view

Shared visual options extracted verbatim into price-chart.ts and reused by the original controller.
price-view.ts renders an independent candle, bar or line series, receives validated snapshots from its caller, keeps mode changes local, and preserves the logical range on type changes and snapshots with unchanged market/version/first timestamp. An empty snapshot clears data. No history fetch, chart UI, persistence, drawings, finance, alerts or indicators are installed. No footprint until it can be safely isolated. Tick precision follows existing instrument metadata. The display timezone is shared, with an unsubscribed listener on disposal. A container has one owner; dispose is idempotent, removes the library chart, and rejects later callbacks. This is not a full replacement for mountChart and not yet mounted by the application.

An isolated browser harness exercises three simultaneous actual chart views, type and market changes, daily/intraday axes, range preservation, empty snapshots, repeated disposal/remount and shared timezone changes. It runs in the existing Chromium/WebKit CI job at 390px, before the unchanged full application regression scenario. No private or real market data. Physical iPhone and memory profiling remain outstanding. Next: independent market request ownership and visible layout shell, then centrally owned editable drawings.

## Phase 2b — auxiliary market source and per-pane request lifecycle

The new request pool coalesces concurrent manifest requests and same-version/ticker/timeframe page-0 requests, tracks consumers separately, cancels transport only when the last consumer leaves, and bounds requests to 10 seconds even if a transport ignores abort. Entries are removed after settlement; no stale response cache. The source reuses loadMarketPage validation and freezes shared snapshots. Each pane owns selection and cancellation independently; switching selection publishes loading without old-market candles, refresh retains the same market snapshot on error, regressing versions/timestamps are rejected, and disposed panes cannot publish late results. No writes to IndexedDB or legacy preferences. No changes to the original market screen, financial or drawing services. This is an initial latest-page loader; historical pagination, automatic polling, deduplication with the primary chart and persistent cache reuse are still separate integration work.

Unit tests cover coalescing, cancellation, timeout, retry, version/grid validation, rapid switches, refresh errors and disposal. Next: mount the layout shell with shared source and per-pane controllers, wire visible-only polling and test real DOM/network behavior.

## Phase 3a — first visible split-screen workspace

Primary A remains the existing complete chart and retains the original bottom toolbar and all singleton services. The layout button opens seven choices; B/C have their own per-pane settings dialog (all instruments/timeframes, candles/bars/line) and refresh button. The native dialogs use the existing mobile bottom-close geometry. Settings for hidden slots survive layout changes in memory; initial B/C inherit the primary selection at the first split. The grid does not reparent or remount A during switching; single mode uses display:contents to preserve its original flex layout. Auxiliary charts share a request source, poll every 30 seconds only while visible and the document is active, and dispose subscriptions and outstanding consumer requests on removal. Data age is shown as the published snapshot timestamp; no demo substitute on errors. Auxiliary views initially display recent bars at readable spacing. No persistent workspace writes, no changes to primary data/financial/drawing storage or global controls. Auxiliary indicators, drawing projection/editing, footprint, deep pagination, persistent layout, synchronized cursors and overlay comparison remain gated. Primary chart and B/C do not yet share in-flight requests.

Existing Chromium/WebKit application harness is extended with synthetic feeds, independent selection, refresh, all seven layouts at 320/390/430 px and landscape, disposal/reopen, and preservation of the original IndexedDB drawing document. Real iPhone Safari/PWA visual and gesture acceptance remains required.

## Phase 3a follow-up — price scale and primary control ownership

Based on the first physical iPhone acceptance: reuse the primary chart's price-axis gesture controller on auxiliary charts. Add an abortable listener lifetime so closing and reopening a secondary chart does not accumulate window listeners. Explicitly enable time/price axis scaling and reset on auxiliary chart views; preserve auto/manual state during same-market refresh, reset on market change. In split mode move the existing A ticker/timeframe buttons into a local header within A and return them to their original toolbar in single mode. No duplicate IDs or new selection logic; remaining trade/drawing controls belong to A. Browser checks exercise isolated axis-touch gating, A timeframe changes in both directions with actual request verification and unchanged B/C selections, geometry and restoration of the original toolbar. Physical iPhone gestures still require acceptance.

### Active-pane toolbar routing (revised after further iPhone feedback)

Select a pane by interacting with its canvas or heading. The selected heading is highlighted. The original A controls remain in the bottom toolbar when A is selected; B/C have separate ticker/frame/type controls routed to their settings. Primary-only tools are gated on B/C, with a visible notice, instead of silently modifying A. The primary drawing HUD and harmonic navigation card are hidden while an auxiliary slot is selected, without changing their engine state. Collapse to A when the selected slot disappears. This is an intermediate step, not full per-pane drawings/indicators. The published snapshot timestamp remains truthful: page-zero polling is not yet equivalent to the primary tail-update and history path. Manual price scaling is retained across data version updates for the same market. Browser tests cover selection, actual requests, independent labels/types and guarding primary-only actions.

## Phase 3b.1 — auxiliary history and tail updates

Auxiliary loaders now use manifest-version/ticker/frame/page coalescing, page-zero initial selection, tail refresh with page-zero recovery for missing or disjoint tails, and same-publication older-page loading. A new data version starts a fresh page-zero history; overlapping tails replace the authoritative suffix and retain older candles. Page indexes restart at one after a new publication to avoid skipping shifted pages; scans of overlap are bounded. Different publication timestamps are never mixed during older-page loading. The renderer anchors its logical viewport to a shared candle after prepending and follows a new last candle only when already viewing the tail. Leftward scrolling near the beginning triggers history fetch. All cancellation and error-retention contracts remain. B/C display source data age rather than implying live exchange streaming. Browser fixture uses a distinct older page and a revised tail; unit tests cover gap recovery, version replacement, publication mismatch and disposal. This phase intentionally does not change primary IndexedDB writes, A's request path, the countdown, or collection rapid mode; shared persistent cache and candle countdown are separate follow-ups. No real-time data entitlement changes.

## Phase 3b.2 — independent candle countdown

The auxiliary price view reuses the primary chart countdown and the existing MOEX session/boundary calculation for candle, bar and line series. Each view binds its latest validated candle, frame and publication session metadata; absent metadata or empty data clears the timer. The original callable primary API remains compatible. On chart-type changes the previous primitive, timer, visibility listener and badge are disposed before attaching the replacement. Closing a pane disposes the same resources. The isolated browser harness exercises a deterministic open session, all three series types, independent panes, candle boundary, closed session, empty data and disposal. Persistent cache and polling parity remain separate. This branch builds on PR #184 and must be integrated only after its exact base is accepted.

## Phase 3b.3 — shared cache and polling parity

After #186, all price views use one versioned IndexedDB candle store with atomic reconciliation, rather than separate persistent histories. Auxiliary pollers now reuse the primary market poller (30 s normal, 15 s during collection, bounded failure backoff and a 10 s polling deadline). Collection mode is shared as a boolean, never as token or private account information. Rapid and manual refresh use no-store; normal refresh uses no-cache, with separate coalescing keys to prevent stale transport reuse. Closing a pane removes its timers and listeners; visibility/pagehide suspend requests, resume refreshes on return. Cancellation preserves the last confirmed history and prevents late responses from changing a new selection. The primary market path retains its existing behavior. Browser fixture exercises shared collection refresh without any external API action. Unit regressions cover external timeout, paused history, and freshness-specific request coalescing. All updates still depend on published data availability; no streaming exchange entitlement or offline restore is added.

## Phase 3c.1 — committed drawing projections

B/C reuse the existing drawing primitive and time/price projection for candle, bar and line views. The existing ticker-keyed document is read without creating a writer, and successfully committed saves/imports notify local read-only projections. Timeframe visibility is respected, ticker changes clear the old scene immediately, and late reads are generation-gated. Ordinary drawings are displayed; linked position lines and long/short position overlays are excluded until financial projection ownership is designed. No alerts or editing tools are mounted on auxiliary charts. Mode change and disposal detach the primitive and subscriptions. The browser harness exercises actual IndexedDB reads, same-instrument different-frame visibility, committed changes, market isolation, renderer changes and unchanged source document. This is groundwork for routing edit commands; it does not yet allow drawing in B/C.

## Phase 3c.2 — basic auxiliary drawing creation

A remains the sole owner and writer of all ticker documents. B/C send an append command with explicit ticker and time/price anchors to the existing engine; it applies the command to the current in-memory document through the original save and undo path. The auxiliary renderer uses the existing projection and magnet setting, with no second drawing engine. The initial tool set is trend line, horizontal and vertical lines, and rectangle. The active-pane drawing button opens a scoped picker; clicks place anchors, selection change cancels unfinished placement, and save success is shown only after the primary engine confirms storage. Linked positions, alerts, full editing and undo controls on B/C are not enabled in this phase. Browser checks verify a real saved trend line, shared undo history, unrelated primary document unchanged and cancellation on pane change.

## Phase 3c.3 — basic drawing editing

B/C reuse existing shape hit-testing and translation, with a transient preview and one commit per drag. Edit and delete commands include the expected drawing and are checked against the current owner document; stale commands, locked and alert-bearing drawings are rejected. The shared undo/redo stack is available from B/C only when a step preserves all protected objects (including financial and unsupported drawing types). This phase is limited to the four basic tools; full style/coordinate dialogs, the other tool families, alert and portfolio integration are not enabled. Tests cover stale edits, stable identity, deletion, undo/redo, protected objects and browser gestures.

## Phase 3c.4 — fixed-anchor drawing catalog

B/C now use 37 fixed-anchor non-financial tools from the existing drawing model: lines, channels and pitchforks, all eight Fibonacci tools, all five Elliott patterns, fixed geometry and measurements including range volume. The existing placement steps determine anchor count; every partial anchor is validated with the actual pane's transform (including projected degeneracy checks), and range-volume anchors snap to candle time as on A. Existing hit-testing, translation and owner commands remain in use. Invalid points can be retried without losing earlier anchors. The temporary auxiliary catalog is grouped and scrollable; full shared catalog/style controls, freehand brush, path, text/capture, alerts and financial tools remain separate work. Tests cover all 37 command types plus actual browser placement of Fibonacci extension, parallel channel and Elliott ABC, and undo without changing A.

## Phase 3c.5 — variable-anchor drawings and text

B/C expose 43 non-financial drawing types. Path supports explicit completion with at least two anchors; brush collects a single captured pointer gesture with transient preview. A 1,024-point limit bounds new auxiliary freeform drawings; no write until completion. Text, note, price note and comment use a separate scoped input dialog, with price note initially empty as on A. Text editing uses the guarded owner command and existing undo stack; text length capped at 160, as on A. Closing the dialog, changing pane/market, or canceling a gesture discards drafts. Tests exercise variable length, validation, stale text commands and actual browser path/brush/note placement and cancellation. Candle capture, full styling/coordinates, financial objects, alerts and shared catalog remain separate tasks.

## Phase 3c.6 — auxiliary OHLC capture

B/C use the original candle capture and painter with local pane selection state. Capture three adjacent candles or a range of 1–20 actual loaded candles; first range endpoint is an exact timestamp, not an index. Capture ignores magnet, exits placement mode on success, and is cleared on pane/market/layout change or explicit dismissal. The existing painter checks OHLC against refreshed data, flags changed or missing bars, and falls back to a short message when the card cannot fit in a small pane. No drawings, history, financial data or preferences are written. Tests cover reverse endpoints, history prepend, missing/changed bars, provisional candle, limits and browser selection/cancel.

## Phase 3c.7 — basic drawing settings and coordinates

B/C can edit the selected non-financial drawing's color, thickness, dash and label via a scoped form. The owner applies one guarded style command, preserving all other fields and undo history. Coordinates use the active chart timezone and existing projection validation; untouched values retain exact stored precision, and range-volume endpoints use the existing candle snapping. Brush coordinate editing is excluded, as on A. No writes when closing the form without applying. Stale selection, pane/market changes and protected drawings cannot overwrite data. Specialized Fibonacci levels, Elliott degree, appearance/frame settings, lock/unlock, alert and financial actions and final shared dialog routing are subsequent work. Added command and browser regression checks for style, coordinates and undo.

## Phase 3c.8 — advanced auxiliary drawing settings

B/C use the existing Fibonacci level parser, defaults, options validator and shared per-level appearance editor (scoped IDs; A defaults unchanged). Advanced settings add levels, reversal, extension, per-level visibility/color/opacity, Elliott degree/connecting lines, trend-line extensions, text appearance and timeframe visibility. Each settings section commits independently through the guarded owner command. Lock/unlock is explicit; locked shapes can be selected for unlocking but not moved, deleted or edited. History may reverse a pure lock change, but cannot modify/delete/resurrect a locked object or change an alert-bearing or financial object. Unit regressions cover invalid parameters and lock history; browser checks exercise lock/unlock and appearance with undo. Templates, financial/alert actions and shared catalog remain separate work.

## Phase 3c.9 — shared drawing style templates

Extract the existing A per-tool LocalStorage schema into a shared validated reader/writer without changing keys. B/C can save the committed drawing's color, width and dash and apply a saved template as one guarded owner edit. Templates never include coordinates, text, labels, alerts, finance or identity. Opening a form does not save a template, and unsaved form controls are not copied. Reusing the legacy key makes A/B/C interoperable and retains existing templates. No changes to automatic style defaults on new drawings. Tests cover legacy keys, storage failures, invalid templates, no unrelated changes, undo and browser application/save.

## Phase 3d.1 — read-only financial projections

B/C render the existing ticker's committed position drawings (active linked data lines, closed slices, long/short risk tools) through the same primitive and financial math as A. Auto-follow computes only a transient second anchor from each pane's loaded candles; closed slices and stored entry/exit coordinates do not change. The global average-entry switch notifies all mounted views, and the existing layer and timeframe semantics are preserved. Average entry uses the complete committed ticker document and that pane's last close, so displays can differ when timeframes have different last prices. Invalid valuation data hides the average rather than inventing a specification. No additional position engine, alert runtime, portfolio writes, journal mutations or balance changes. All financial objects remain excluded from auxiliary edit commands and protected history. Tests cover projection isolation, no mutation, financial edit protection, and actual IndexedDB/browser updates and renderer changes. Financial creation/actions and alert routing are subsequent tasks.

## Phase 3d.2 — shared portfolio controls on B/C

A new Positions control on the active auxiliary pane opens the existing single position manager directly on its entry tab, initialized from the ready pane's ticker and last candle. No additional manager, position store, balance or journal. A's ongoing refresh is cached separately and cannot overwrite the auxiliary entry form. Editing an existing record is also protected against a ticker mismatch. Leaving an edit resets the entry context; closing the auxiliary dialog restores the latest primary market. The entry form cannot reopen while a save is pending. The global open positions and journal tabs retain their existing operations, fees and confirmations. Auxiliary control is disabled without a ready matching snapshot; candle price is a reference, not a broker execution quote. Direct selection of linked lines and creating risk/data drawings remain separate from this portfolio entry point. Browser regression uses a synthetic position on B, primary refresh, one partial close, a single shared record/journal and restored A entry context.

## Phase 3d.3 — risk drawings and financial line navigation

Enable all 46 drawing tools in B/C, including unlinked data lines and Long/Short risk geometry. These are drawings, not actual trades. Shared owner validates anchors and supports style/move/delete/undo on them. Linked lines remain excluded from ordinary edits and protected history. Portfolio-owned lines can be selected in editing mode; the Position/Journal button resolves the exact ticker, position and drawing ID in the current single manager, then opens and highlights the corresponding record. Unknown, legacy, hidden or removed records fail closed; no guessed linking or financial writes occur on selection. Existing edit/close/delete confirmations remain in the single manager. Direct promotion of a data drawing into a trade, inline financial line handle editing and financial badge settings remain separate work. Unit tests cover identity resolution and financial protections; browser tests exercise creation of the three added unlinked tools without portfolio side effects.
