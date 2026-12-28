import { BarSeries, CandlestickSeries, LineSeries } from 'lightweight-charts';
import type { IChartApi, UTCTimestamp } from 'lightweight-charts';
import type { MoexCandle } from '../data/moex';
import type { Drawing, DrawingPoint } from '../drawings/model';
import type { DrawingTarget } from '../drawings/shapes';
import type { AuxiliaryTool } from '../drawings/auxiliary-commands';
import { maxAuxiliaryStrokePoints } from '../drawings/auxiliary-commands';
import type { CandleCapture } from '../drawings/candle-capture';
import type { Instrument, Timeframe } from '../data/instruments';
import type { ChartMode } from './workspace-model';
import { displayFormatters, displayTimezone, onDisplayTimezoneChange } from './display-time';
import { priceStep } from '../drawings/price-labels';
import { createPriceChart } from './price-chart';
import { unregisterPriceChart } from './chart-theme';
import { installPriceScaleControls } from './price-scale';
import { installCandleCountdown } from './candle-countdown';
import { holdLens } from '../drawings/handle-lens';
import { mountReadOnlyDrawings } from '../drawings/read-only-view';

export type BasicChartMode = Exclude<ChartMode, 'footprint'>;
export interface PriceSnapshot {
  readonly ticker: Instrument['ticker'];
  readonly timeframe: Timeframe;
  readonly dataVersion: number;
  readonly candles: readonly MoexCandle[];
  readonly updatedAt?: string;
  readonly lastMinute?: number;
  readonly closed?: boolean;
}
const green = '#36c8a5', red = '#ef7083';
const modes = ['candles', 'bars', 'line'] as const;
const mounted = new WeakSet<HTMLElement>();
const isBasicMode = (mode: BasicChartMode): boolean => modes.includes(mode);

function addRenderer(chart: IChartApi, mode: BasicChartMode) {
  if (mode === 'line') {
    const series = chart.addSeries(LineSeries, { color: '#68bded', lineWidth: 2 });
    return {
      setData: (bars: readonly MoexCandle[]) => series.setData(bars.map(c => ({ time: c.time as UTCTimestamp, value: c.close }))),
      format: (minMove: number, precision: number) => series.applyOptions({ priceFormat: { type: 'price', minMove, precision } }),
      count: () => series.data().length,
      attachCountdown: (container: HTMLElement) => installCandleCountdown(container, chart, series),
      attachDrawings: () => mountReadOnlyDrawings(chart, series),
      remove: () => chart.removeSeries(series),
    };
  }
  const series = mode === 'bars'
    ? chart.addSeries(BarSeries, { upColor: green, downColor: red, openVisible: true })
    : chart.addSeries(CandlestickSeries, { upColor: green, downColor: red, wickUpColor: green, wickDownColor: red, borderVisible: false });
  return {
    setData: (bars: readonly MoexCandle[]) => series.setData(bars.map(c => ({
      time: c.time as UTCTimestamp, open: c.open, high: c.high, low: c.low, close: c.close,
    }))),
    format: (minMove: number, precision: number) => series.applyOptions({ priceFormat: { type: 'price', minMove, precision } }),
    count: () => series.data().length,
    attachCountdown: (container: HTMLElement) => installCandleCountdown(container, chart, series),
      attachDrawings: () => mountReadOnlyDrawings(chart, series),
    remove: () => {
      // The chart API's generic removeSeries cannot infer a union series type.
      if (series.seriesType() === 'Bar') chart.removeSeries(series as import('lightweight-charts').ISeriesApi<'Bar'>);
      else chart.removeSeries(series as import('lightweight-charts').ISeriesApi<'Candlestick'>);
    },
  };
}
function formatRenderer(renderer: ReturnType<typeof addRenderer>, ticker: Instrument['ticker']) {
  const step = priceStep(ticker) ?? 0.01;
  renderer.format(step, (String(step).split('.')[1] ?? '').length);
}

/**
 * A deliberately read-only chart view. No market fetches, global dialog IDs,
 * portfolio, alert, drawing, indicator, or preferences ownership.
 * Caller supplies already validated, chronologically ordered market snapshots.
 */
export function mountPriceView(container: HTMLElement, initialMode: BasicChartMode = 'candles') {
  if (mounted.has(container)) throw new Error('Chart container is already mounted');
  if (!isBasicMode(initialMode)) throw new RangeError('Unsupported price view mode');
  const chart = createPriceChart(container);
  let mode = initialMode;
  let renderer: ReturnType<typeof addRenderer>;
  try { renderer = addRenderer(chart, mode); }
  catch (error) { unregisterPriceChart(chart); chart.remove(); throw error; }
  let countdown = renderer.attachCountdown(container);
  let drawings = renderer.attachDrawings();
  const priceControls = installPriceScaleControls(chart);
  chart.applyOptions({ handleScale: { pinch: true, axisPressedMouseMove: { time: true, price: true }, axisDoubleClickReset: { time: true, price: true } } });
  let snapshot: PriceSnapshot | undefined;
  let disposed = false;
  let applying = false;
  let nearStart: (() => void) | undefined;
  let drawingPoint: ((point: DrawingPoint) => void) | undefined;
  let placement = false;
  let capturePicking = false;
  let strokeFinish: ((points: readonly DrawingPoint[]) => void) | undefined;
  let editSelection: ((line?: Drawing) => void) | undefined;
  let editMove: ((expected: Drawing, moved: Drawing, handle?:number) => void) | undefined;
  let gesture: { id: number; x: number; y: number; moved: boolean; target?: DrawingTarget; expected?:Drawing;
    lens?:ReturnType<typeof holdLens>;
    stroke?: { points: DrawingPoint[]; last: {x:number;y:number} } } | undefined;
  const inputLifetime = new AbortController();
  const inputOptions = { capture: true, signal: inputLifetime.signal };
  function pixel(event: PointerEvent) {
    const rect = chart.chartElement().getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }
  function clearGesture() {
    const previous = gesture;
    previous?.lens?.close();
    gesture = undefined;
    if (previous?.target) drawings.preview();
    if (previous?.stroke) drawings.strokePreview();
    if (previous && container.hasPointerCapture(previous.id)) container.releasePointerCapture(previous.id);
  }
  function setDrawingPlacement(enabled: boolean) {
    if (disposed || placement === enabled) return;
    clearGesture();
    placement = enabled;
    container.classList.toggle('workspace-drawing-placement', enabled);
    priceControls.setDrawingMode(enabled);
  }
  // Use the same pointer-down/up semantics as the primary drawing editor.
  // Chart click callbacks may suppress closely spaced clicks as double clicks.
  container.addEventListener('pointerdown', event => {
    if (!placement || disposed) return;
    if (!event.isPrimary || gesture) { clearGesture(); return; }
    if (event.button !== 0) return;
    const start = pixel(event), size = chart.paneSize();
    if (start.x < 0 || start.y < 0 || start.x >= size.width || start.y >= size.height) return;
    const target = editSelection ? drawings.pick(start) : undefined;
    if (editSelection) {
      drawings.select(target?.shape.drawing.id);
      editSelection(target?.shape.drawing);
    }
    const initial = strokeFinish ? drawings.pointAt(start, false) : undefined;
    if (strokeFinish && !initial) return;
    gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false, target,
      expected:target?drawings.sourceForMove(target.shape.drawing):undefined,
      stroke: initial ? { points: [initial], last: start } : undefined };
    if (event.pointerType === 'touch' && target?.handle !== undefined && !target.shape.drawing.locked) {
      gesture.lens = holdLens(chart.chartElement(),target.shape.anchors[target.handle],event);
    }
    container.setPointerCapture(event.pointerId);
    event.preventDefault();
    event.stopPropagation();
  }, inputOptions);
  function sampleStroke(event: PointerEvent, final = false): void {
    const stroke = gesture?.stroke;
    if (!stroke) return;
    const p = pixel(event);
    if (!final && Math.hypot(p.x-stroke.last.x,p.y-stroke.last.y) < 3) return;
    const point = drawings.pointAt(p, final);
    const last = stroke.points.at(-1);
    if (!point || (last?.time === point.time && last.price === point.price)) return;
    if (stroke.points.length < maxAuxiliaryStrokePoints) stroke.points.push(point);
    else {
      const previous = stroke.points[stroke.points.length-2];
      if (previous.time === point.time && previous.price === point.price) return;
      stroke.points[stroke.points.length-1] = point;
    }
    stroke.last = p;
    drawings.strokePreview(stroke.points);
  }
  container.addEventListener('pointermove', event => {
    if (!gesture || gesture.id !== event.pointerId) return;
    const dx = event.clientX - gesture.x, dy = event.clientY - gesture.y;
    if (Math.hypot(dx, dy) >= 4) gesture.moved = true;
    if (gesture.moved && gesture.target) {
      const moved = drawings.move(gesture.target, dx, dy);
      drawings.preview(moved);
      const {handle,shape} = gesture.target;
      if (gesture.lens && handle !== undefined) {
        gesture.lens.move(moved ? drawings.pixelAt(moved.points[handle]) : shape.anchors[handle],event.clientY);
      }
    }
    if (gesture.stroke) sampleStroke(event);
    event.stopPropagation();
  }, inputOptions);
  container.addEventListener('pointerup', event => {
    if (!gesture || gesture.id !== event.pointerId) return;
    const dx = event.clientX - gesture.x, dy = event.clientY - gesture.y;
    const tap = !gesture.moved && Math.hypot(dx, dy) < 4;
    const target = gesture.target,expected=gesture.expected;
    const moved = !tap && target ? drawings.move(target, dx, dy) : undefined;
    if (gesture.stroke && !tap) sampleStroke(event, true);
    const stroke = gesture.stroke?.points.slice();
    clearGesture();
    event.preventDefault();
    event.stopPropagation();
    if (strokeFinish) {
      if (stroke && stroke.length >= 2 && !tap) strokeFinish(stroke);
      return;
    }
    if (editSelection) {
      if (target && expected && moved) editMove?.(expected, moved,target.handle);
      return;
    }
    if (!tap || !placement) return;
    const point = drawings.pointAt(pixel(event), !capturePicking);
    if (point) drawingPoint?.(point);
  }, inputOptions);
  for (const type of ['pointercancel', 'lostpointercapture'] as const) {
    container.addEventListener(type, event => {
      if (gesture?.id === event.pointerId) clearGesture();
    }, inputOptions);
  }
  window.addEventListener('blur', clearGesture, { signal: inputLifetime.signal });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearGesture();
  }, { signal: inputLifetime.signal });
  let lastFrom: number | undefined;
  const scale = chart.timeScale();
  function visibleChanged(range: { from: number; to: number } | null) {
    if (disposed || applying || !range) return;
    const movedLeft = lastFrom !== undefined && range.from < lastFrom - 0.01;
    lastFrom = range.from;
    if (movedLeft && range.from < 20) nearStart?.();
  }
  scale.subscribeVisibleLogicalRangeChange(visibleChanged);
  const unsubscribe = onDisplayTimezoneChange(() => {
    if (disposed) return;
    const f = displayFormatters(displayTimezone());
    chart.applyOptions({ localization: { timeFormatter: f.crosshair }, timeScale: { tickMarkFormatter: f.tick } });
  });
  mounted.add(container);

  function syncCountdown(): void {
    const last = snapshot?.candles.at(-1);
    if (!snapshot || !last || !snapshot.updatedAt || !Number.isFinite(Date.parse(snapshot.updatedAt))) {
      countdown.clear();
      return;
    }
    countdown(last, snapshot.timeframe, {
      updatedAt: snapshot.updatedAt, lastMinute: snapshot.lastMinute, closed: snapshot.closed,
    });
  }

  function setSnapshot(next: PriceSnapshot): boolean {
    if (disposed) return false;
    const sameMarket = snapshot?.ticker === next.ticker && snapshot.timeframe === next.timeframe;
    // Do not translate a gesture through a changing candle/price projection.
    clearGesture();
    const oldRange = sameMarket && snapshot?.candles.length && next.candles.length ? scale.getVisibleLogicalRange() : null;
    // Anchor the logical range to a shared candle, including when older
    // pages prepend bars. Follow a new tail only if the user was at the end.
    let range: { from: number; to: number } | null = oldRange;
    if (oldRange && snapshot) {
      const oldBars = snapshot.candles;
      const index = Math.min(oldBars.length - 1, Math.max(0, Math.floor(oldRange.from)));
      const anchor = oldBars[index].time;
      const newIndex = next.candles.findIndex(candle => candle.time === anchor);
      if (newIndex >= 0) {
        const follow = oldRange.to >= oldBars.length - 1 && next.candles.at(-1)!.time > oldBars.at(-1)!.time;
        const delta = follow ? next.candles.length - oldBars.length : newIndex - index;
        range = { from: oldRange.from + delta, to: oldRange.to + delta };
      } else range = null;
    }
    applying = true;
    try {
    const copy = { ...next, candles: next.candles.map(c => ({ ...c })) };
    formatRenderer(renderer, copy.ticker);
    renderer.setData(copy.candles);
    snapshot = copy;
    drawings.setMarket(copy.candles, copy.timeframe, copy.candles.length ? copy.ticker : undefined);
    scale.applyOptions({ timeVisible: !['D', 'W', 'M'].includes(copy.timeframe) });
    if (!sameMarket) {
      chart.clearCrosshairPosition();
      priceControls.showMarket(true);
    }
    if (copy.candles.length) {
      if (range) scale.setVisibleLogicalRange(range);
      else {
        // Keep recent candles legible in narrow split-screen panes.
        const count = Math.max(10, Math.min(65, Math.floor(chart.paneSize().width / 6)));
        scale.setVisibleLogicalRange({ from: Math.max(0, copy.candles.length - count), to: copy.candles.length + 2 });
      }
    }
      syncCountdown();
      return true;
    } finally { applying = false; lastFrom = scale.getVisibleLogicalRange()?.from; }
  }
  function setMode(next: BasicChartMode): boolean {
    if (disposed || !isBasicMode(next)) return false;
    if (mode === next) return true;
    clearGesture();
    const range = scale.getVisibleLogicalRange();
    const replacement = addRenderer(chart, next);
    try {
      if (snapshot) {
        formatRenderer(replacement, snapshot.ticker);
        replacement.setData(snapshot.candles);
      }
    } catch (error) { replacement.remove(); throw error; }
    countdown.dispose();
    drawings.dispose();
    renderer.remove();
    renderer = replacement;
    countdown = renderer.attachCountdown(container);
    drawings = renderer.attachDrawings();
    if (snapshot) drawings.setMarket(snapshot.candles, snapshot.timeframe, snapshot.candles.length ? snapshot.ticker : undefined);
    mode = next;
    if (range && snapshot?.candles.length) scale.setVisibleLogicalRange(range);
    syncCountdown();
    return true;
  }
  function dispose(): void {
    if (disposed) return;
    disposed = true;
    unsubscribe();
    scale.unsubscribeVisibleLogicalRangeChange(visibleChanged);
    clearGesture();
    inputLifetime.abort();
    container.classList.remove('workspace-drawing-placement');
    drawingPoint = undefined; strokeFinish = undefined;
    editSelection = undefined; editMove = undefined;
    nearStart = undefined;
    priceControls.dispose();
    countdown.dispose();
    drawings.dispose();
    snapshot = undefined;
    try { unregisterPriceChart(chart); chart.remove(); }
    finally { mounted.delete(container); }
  }
  return {
    setSnapshot, setMode, dispose,
    onNearStart(load: () => void) { nearStart = load; },
    onDrawingPoint(listener?: (point: DrawingPoint) => void) { drawingPoint = listener; },
    setDrawingPlacement,
    setCapturePicking(value: boolean) { clearGesture(); capturePicking = value; },
    setCapture(value?: CandleCapture) { drawings.setCapture(value); },
    setDrawingStroke(finish?: (points: readonly DrawingPoint[]) => void) {
      clearGesture(); strokeFinish = finish; drawings.strokePreview();
    },
    setDrawingEditing(select?: (line?: Drawing) => void, move?: (expected: Drawing, moved: Drawing, handle?:number) => void) {
      clearGesture();
      editSelection = select; editMove = move;
      drawings.select(); drawings.preview();
    },
    setDrawingAnchors(anchors: readonly DrawingPoint[]) { drawings.setAnchors(anchors); },
    prepareDrawingAnchor(tool: AuxiliaryTool, point: DrawingPoint) { return drawings.prepareAnchor(tool, point); },
    validDrawingPoints(tool: AuxiliaryTool, points: readonly DrawingPoint[]) { return drawings.validPoints(tool, points); },
    /** Read-only diagnostic state; does not expose chart or series mutation. */
    state: () => {
      if (disposed) return undefined;
      const scroll = chart.options().handleScroll;
      return {
        mode, ticker: snapshot?.ticker, timeframe: snapshot?.timeframe, dataVersion: snapshot?.dataVersion,
        renderedBars: renderer.count(), drawingCount: drawings.count(), financialDrawingCount:drawings.financialCount(),
        averageEntryCount:drawings.averageCount(), range: scale.getVisibleLogicalRange(),
        timeVisible: scale.options().timeVisible,
        verticalTouchDrag: typeof scroll === 'boolean' ? scroll : scroll.vertTouchDrag,
        priceAutoScale: chart.priceScale('right').options().autoScale,
      };
    },
  };
}
