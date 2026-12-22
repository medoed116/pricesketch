# TradingView drawing compatibility — phase 1

Baseline: main at 2409171bf59082dfc8b8e6dfd69a029d4ea3f38c. Scope: inventory and safe classification only. No runtime wiring, imports, storage migration, or finance/indicator changes.

## Evidence and limits

Official references (Advanced Charts API is not a tradingview.com export contract):

- https://www.tradingview.com/support/solutions/43000703396-drawing-tools-available-on-tradingview/
- https://www.tradingview.com/charting-library-docs/latest/api/interfaces/Charting_Library.CreateMultipointShapeOptions/
- https://www.tradingview.com/charting-library-docs/latest/ui_elements/drawings/drawings-api/
- https://www.tradingview.com/charting-library-docs/latest/customization/overrides/Drawings-Overrides/
- https://www.tradingview.com/support/solutions/43000518158-fibonacci-retracement-drawing-tool/
- https://www.tradingview.com/support/solutions/43000518137-trend-based-fib-extension-drawing-tool/
- https://www.tradingview.com/support/solutions/43000518117-parallel-channel-drawing-tool/
- https://www.tradingview.com/support/solutions/43000518095-trendline-drawing-tool/

The registry in src/drawings/tradingview-compatibility.ts enumerates candidate counterparts, not verified compatibility. Capture utilities are not persisted drawing types. The local ruler has no confirmed one-to-one counterpart in the documented shape enumeration. Missing types must remain unsupported, not be approximated. Example gaps: cross line, arrow, Gann family, Fibonacci channel/time tools, harmonic patterns, and specialized pitchfork variants.

## Findings from current source

| Area | PriceSketch | Required verification |
| --- | --- | --- |
| Coordinates | model.ts stores time/price; coordinates.ts rounds to two decimals on manual edit | Source time units, symbol/session mapping, future anchors, tick precision, TF/scale change |
| Line styles | model.ts stores color, width, dash; extensions and label fields | End styles, separate text styling, transparency, ray direction, per-tool semantics |
| Fibonacci | fibonacci.ts stores sorted numeric ratios; model has no typed per-level style | Formula direction, reverse/log modes, level visibility, colors, labels, fill; preserve legacy defaults |
| Visibility | appearance.ts stores discrete local timeframes | Map interval ranges without silently broadening visibility |
| Geometry | placement.ts has tool-specific point counts and anchor constraints | Same coordinates do not prove same shape; compare projection, drag and hit testing |
| Finance | info-line may hold positionLink, including portfolio projection ownership | Never assign positionLink, alerts or portfolio metadata from an external drawing; long/short graphics must stay non-financial |
| Storage | storage/drawings.ts uses IndexedDB by ticker; replaceDrawings clears the store | Never use replacement for import; append only after explicit preview and confirmation; preserve existing IDs and undo history |
| Groups | DrawingDocument has lines/undo/redo, no explicit group representation in model.ts | Design group semantics before accepting grouped import |

## Acceptance gates for later phases

1. Collect sanitized real source fixtures per tool from a user-authorized export/clipboard workflow. No credentials, private layouts, personal positions or full browser state in repository. Reject unknown format/version. API names alone do not establish export compatibility.
2. For each tool independently document anchor order/units, exact geometry, options/defaults, scale rules, visibility and editable handles. Verify against references and synthetic fixtures, including reverse direction and degenerate anchors. Keep legacy drawings unchanged.
3. Add explicit field allowlists and limits, validate finite coordinates and source symbol, report unsupported tools/options; no silent lossy conversion or automatic financial links. Build a read-only preview before append, with fresh local IDs and deduplication policy. No destructive backup restore.
4. Verify render/hit testing, edit, undo/redo, persistence/reload, zoom/pan and TF switch; compare both linear/log behavior where applicable. Test mobile Chromium at 390px and physical iPhone Safari/PWA before acceptance.
5. Run bun test, production build, worker smoke and repository CI for exact HEAD. Do not publish or merge unverified changes.

The first implementation deliberately has no import path and cannot change a user's chart.

## Independent implementation policy and scope

Use independently authored source, mathematics and SVG icons. Preserve the PriceSketch bottom-aligned sheet design. No copied proprietary code, images, icons or external quote feeds. Exclude symbol/sign, flag, image, post, idea, emojis, stickers and decorative icons as requested. Do not delete drawings, portfolio records, strategies or indicators in this PR. Existing manually drawn objects need not be migrated to future feature-specific formats, but deletion requires a separate explicit action.

Added price, date and combined range drawings with two time/price anchors, signed price change, percent, elapsed UTC time and candle-span estimate. These are PriceSketch-native implementations using shared style and history. Exact TradingView option parity, touch acceptance and persistence integration still need verification.

Lightweight Charts v5.3.0: NOTICE text and link already existed inside About; moved outside collapsed data source panel and included upstream NOTICE/LICENSE in public/licenses. Verify other dependency licenses separately before any wider distribution.

## Channel variants and modified Schiff

Independently implemented finite flat-top/bottom and disjoint parallel channels, with three anchors and explicit degenerate-case rejection, plus modified Schiff median starting at the A/B midpoint. Existing Andrews geometry is unchanged. References: https://www.tradingview.com/support/solutions/43000791603-flat-top-bottom-drawing-tool/ ; https://www.tradingview.com/support/solutions/43000791604-disjoint-channel-drawing-tool/ ; https://www.tradingview.com/support/solutions/43000791609-modified-schiff-pitchfork-drawing-tool/ . Native semantics: flat channel uses same horizontal extent as the inclined edge and disallows crossing; disjoint uses a second independent origin and the same segment vector. Advanced per-line options and alerts are not implemented. Public Schiff and Inside articles give overlapping/conflicting origin descriptions, so do not claim parity or add those variants until independently verified. Fixed the previous CI parser error by placing the test type assertion on the same line as its expression.

## Fibonacci native style options

Added independent per-level visibility, custom color, opacity; global reverse, left/right extension, trend line, price/ratio labels, percentage labels and band opacity. Existing drawings without options preserve their linear calculations and legacy ratios. Editing uses a separate Apply button for styles (save ratio list first); hidden levels are not projected or hit-tested. Backup validates options without changing financial restoration. Logarithmic calculation, template management, custom level text and individual line thickness remain deferred. Public feature references: https://www.tradingview.com/support/solutions/43000518158-fibonacci-retracement-drawing-tool/ and https://www.tradingview.com/support/solutions/43000518137-trend-based-fib-extension-drawing-tool/. Reverse extension reflects about the third anchor. Fixed TypeScript union complexity in createDrawing by narrowing special cases first, then asserting the shared plain-object branch.

## Native Fibonacci time zones, fan and channel

Added separate catalog cards and editable anchored geometry. Time zones use bar-axis spacing (not elapsed calendar days), default Fibonacci integer sequence; fan rays intersect the second-anchor time at a linear price fraction; channel level 0 is the baseline and level 1 passes through the third anchor in projected coordinates. Shared level styling and visibility; inapplicable controls hidden. Fan extension follows anchor direction; time zones omit offscreen levels. This is a native implementation, not a claim of full TradingView Speed Resistance Fan parity (grid, logarithmic calculation and advanced settings are deferred). No financial or indicator code changes. Tests cover geometry, reversed time anchors, invalid anchors and fills.

## Fibonacci time extension and radial drawings

Added three-anchor trend-based time projection (C + ratio × (B−A) in projected bar-axis units), concentric circles centered at A with B as radius reference, and semicircular speed-resistance arcs centered at B facing A (reverse flips the half-plane). Radial geometry is fixed in UTC seconds and linear price: semiaxes are sqrt(2) × |B.time−A.time| and sqrt(2) × |B.price−A.price|, with the reference at phase zero on the 1.0 contour. Each sampled market point is projected separately, including across gaps in the time axis. Zoom, pan and panel aspect do not redefine the contour; it may appear stretched. Anchors must differ on both axes; previously saved degenerate draft drawings have no contour until edited. Curves use fixed sample phases (256 segments per circle, 128 per arc); fully offscreen bounds are culled, unprojectable levels are omitted; visible level colors, opacity and ratios use shared editor. Radial fills and full-circle toggle for arcs not implemented; positive radii only, circle reverse/extension/price labels hidden. These are native interpretations, not verified exact TradingView geometry. Public references: https://www.tradingview.com/support/solutions/43000518136-trend-based-fib-time-drawing-tool/ ; https://www.tradingview.com/support/solutions/43000518159-fib-circles-drawing-tool/ ; https://www.tradingview.com/support/solutions/43000518157-fib-speed-resistance-arcs/ . Gann and spiral deferred until scale behavior is specified.
