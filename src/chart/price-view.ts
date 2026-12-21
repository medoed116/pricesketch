import { BarSeries, CandlestickSeries, LineSeries } from 'lightweight-charts';
import type { IChartApi, UTCTimestamp } from 'lightweight-charts';
import type { MoexCandle } from '../data/moex';
import type { Instrument, Timeframe } from '../data/instruments';
import type { ChartMode } from './workspace-model';
import { displayFormatters, displayTimezone, onDisplayTimezoneChange } from './display-time';
import { priceStep } from '../drawings/price-labels';
import { createPriceChart } from './price-chart';
import { installPriceScaleControls } from './price-scale';

export type BasicChartMode = Exclude<ChartMode, 'footprint'>;
export interface PriceSnapshot {
  readonly ticker: Instrument['ticker'];
  readonly timeframe: Timeframe;
  readonly dataVersion: number;
  readonly candles: readonly MoexCandle[];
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
  catch (error) { chart.remove(); throw error; }
  const priceControls = installPriceScaleControls(chart);
  chart.applyOptions({ handleScale: { pinch: true, axisPressedMouseMove: { time: true, price: true }, axisDoubleClickReset: { time: true, price: true } } });
  let snapshot: PriceSnapshot | undefined;
  let disposed = false;
  const scale = chart.timeScale();
  const unsubscribe = onDisplayTimezoneChange(() => {
    if (disposed) return;
    const f = displayFormatters(displayTimezone());
    chart.applyOptions({ localization: { timeFormatter: f.crosshair }, timeScale: { tickMarkFormatter: f.tick } });
  });
  mounted.add(container);

  function setSnapshot(next: PriceSnapshot): boolean {
    if (disposed) return false;
    const sameMarket = snapshot?.ticker === next.ticker && snapshot.timeframe === next.timeframe;
    const range = sameMarket && snapshot?.candles.length && next.candles.length && snapshot.candles[0].time === next.candles[0].time
      ? scale.getVisibleLogicalRange() : null;
    const copy = { ...next, candles: next.candles.map(c => ({ ...c })) };
    formatRenderer(renderer, copy.ticker);
    renderer.setData(copy.candles);
    snapshot = copy;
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
    return true;
  }
  function setMode(next: BasicChartMode): boolean {
    if (disposed || !isBasicMode(next)) return false;
    if (mode === next) return true;
    const range = scale.getVisibleLogicalRange();
    const replacement = addRenderer(chart, next);
    try {
      if (snapshot) {
        formatRenderer(replacement, snapshot.ticker);
        replacement.setData(snapshot.candles);
      }
    } catch (error) { replacement.remove(); throw error; }
    renderer.remove();
    renderer = replacement;
    mode = next;
    if (range && snapshot?.candles.length) scale.setVisibleLogicalRange(range);
    return true;
  }
  function dispose(): void {
    if (disposed) return;
    disposed = true;
    unsubscribe();
    priceControls.dispose();
    snapshot = undefined;
    try { chart.remove(); }
    finally { mounted.delete(container); }
  }
  return {
    setSnapshot, setMode, dispose,
    /** Read-only diagnostic state; does not expose chart or series mutation. */
    state: () => {
      if (disposed) return undefined;
      const scroll = chart.options().handleScroll;
      return {
        mode, ticker: snapshot?.ticker, timeframe: snapshot?.timeframe, dataVersion: snapshot?.dataVersion,
        renderedBars: renderer.count(), range: scale.getVisibleLogicalRange(),
        timeVisible: scale.options().timeVisible,
        verticalTouchDrag: typeof scroll === 'boolean' ? scroll : scroll.vertTouchDrag,
        priceAutoScale: chart.priceScale('right').options().autoScale,
      };
    },
  };
}
