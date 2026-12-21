# Drawing library roadmap

Scope changed: native PriceSketch drawings with comparable functionality and recognizable original SVG cards, not mandatory legacy drawing import. Preserve portfolio JSON, financial projections, market feed and indicators. No deletion in this PR. All cards must correspond to working tools; no fake buttons.

Sources: [Supercharts drawing catalog](https://www.tradingview.com/support/solutions/43000703396-drawing-tools-available-on-tradingview/) and [Advanced Charts shape identifiers](https://www.tradingview.com/charting-library-docs/latest/api/interfaces/Charting_Library.CreateMultipointShapeOptions/). Supercharts and Advanced Charts are distinct products; the latter is not proof of identical feature coverage. Record unsupported chart/social functions separately.

Legend: existing = local implementation (parity not verified); new = first implementation in this branch (parity not verified); pending = not yet implemented.

| Family | Existing | New | Pending |
|---|---|---|---|
| Trend | trendline, ray, info line, extended line, angle, horizontal line/ray, vertical line, parallel channel, classic pitchfork | crossline | regression trend, flat top/bottom, disjoint channel, inside/Schiff/modified Schiff pitchforks |
| Fibonacci/Gann | retracement, trend-based extension | — | fib channel, time zone, speed fan, trend time, circles, spiral, arcs, wedge, pitchfan, Gann box, fixed square, square, fan |
| Patterns/cycles | five Elliott drawings | — | XABCD, Cypher, head and shoulders, ABCD, triangle pattern, three drives, cyclic lines, time cycles, sine line |
| Forecast/measurement/volume | long/short position graphics, fixed range profile | — | forecast, bars pattern, ghost feed, sector/projection, anchored VWAP, anchored volume profile, price/date/combined ranges |
| Shapes | rectangle, rotated rectangle, path, ellipse, brush | arrow, circle, triangle | polyline, arc, curve, double curve, highlighter, arrow marker, four arrow marks |
| Annotations | text, local text note, price note, comment | — | pin, table, callout, price label, signpost, anchored text/note, balloon, icon, emoji, sticker, flag, image, social post/idea |
| Utilities | ruler, magnet modes, local favorites | — | verify cursor modes, zoom tool, keep drawing, lock/hide all, sync, eraser, indicator snapping and selective remove |

For every item, verify exact anchor count and order, projection and scale behavior, style (including fill/opacity), visibility, drag handles, hit testing, lock/delete/duplicate, undo/redo, backup and reload, and mobile Safari/PWA. Drawing variants cannot alias another tool if their behavior differs. Existing manual drawings may be replaced by the user later; no automated data purge is needed.

## First batch

- Crossline: one anchor, two full-span strokes; independent of transient chart crosshair.
- Arrow: two anchors, directed line and arrowhead at the second anchor.
- Circle: center and radius anchor; round in screen space as documented, so enclosed content may change with axis scaling.
- Triangle: three independently projected chart anchors, filled closed path; no degenerate triangles.

References: [crossline](https://www.tradingview.com/support/solutions/43000477747-crossline-drawing-tool/), [arrow](https://www.tradingview.com/support/solutions/43000518134-arrow-drawing-tool/), [circle](https://www.tradingview.com/support/solutions/43000662172-circle-drawing-tool/), [triangle](https://www.tradingview.com/support/solutions/43000516814-triangle-drawing-tool/).

Initial style uses existing PriceSketch stroke/fill options; independent fill color/opacity, crossline date/price scale labels, exact source defaults and other original settings are follow-up work. Do not label this as complete TradingView parity.
