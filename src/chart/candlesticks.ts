import { mountGorynychOverlay } from '../gorynych/chart-overlay';
import { mountIdm } from './idm-integration';
import { mountKillZones } from './kill-zone-integration';
import { mountSmc } from './smc-integration';
import { mountPriceAction } from './price-action-integration';
import { mountProfitunity } from './profitunity-integration';
import { harmonicOverlay } from './harmonic-overlay';
import { CandlestickSeries, LineSeries, HistogramSeries } from 'lightweight-charts';
import type { ISeriesApi, Logical, MouseEventParams, UTCTimestamp } from 'lightweight-charts';
import { createSeriesMarkers } from 'lightweight-charts';
import type { MoexCandle } from '../data/moex';
import type { Instrument, Timeframe } from '../data/instruments';
import { mountDrawingEngine } from '../drawings/engine';
import type { BadgeAnchor } from '../drawings/model';
import type { PositionRecord } from '../position-engine/index';
import type { CandlePrices } from '../ui/market-legend';
import { indicatorLabel } from './indicator-label';
import { installChartTypes } from './chart-types';
import { installCandleCountdown } from './candle-countdown';
import { mountIndicators } from './indicators';
import { createPriceChart } from './price-chart';
import { installDisplayTimezone } from './display-time-selector';
import { installPriceScaleControls } from './price-scale';
import { priceStep } from '../drawings/price-labels';

const green = '#36c8a5';
const red = '#ef7083';

export interface ChartMarketState {
  dataVersion?:number;
  ticker?: Instrument['ticker'];
  timeframe: Timeframe;
  candles: MoexCandle[];
}

function candleBar(candle: MoexCandle) {
  return { ...candle, time: candle.time as UTCTimestamp };
}

function volumeBar(candle: MoexCandle) {
  return {
    time: candle.time as UTCTimestamp,
    value: candle.volume,
    color: candle.close >= candle.open ? '#36c8a575' : '#ef708375',
  };
}

export function mountChart(container: HTMLElement) {
  const chart = createPriceChart(container);

  installDisplayTimezone(chart);
  const candles = chart.addSeries(CandlestickSeries, {
    upColor: green, downColor: red, wickUpColor: green, wickDownColor: red, borderVisible: false,
  });
  chart.panes()[0].setStretchFactor(4);
  const types = installChartTypes(chart, candles, container);
  const gorynych = mountGorynychOverlay(chart, candles, container);
  const setCountdown = installCandleCountdown(container, chart, candles);
  const priceScale = installPriceScaleControls(chart);
  const drawings = mountDrawingEngine(container, chart, candles, priceScale.setDrawingMode);
  let volume: ISeriesApi<'Histogram'> | undefined;
  let currentData: MoexCandle[] = [];
  let currentTicker: Instrument['ticker'] | undefined;
  let currentTimeframe: Timeframe = '1h';
  let currentDataVersion:number|undefined;
  let elderForce:ISeriesApi<'Histogram'>|undefined;
  const elderImpulseMarkers=createSeriesMarkers(candles,[]);
  const elderMarkers = createSeriesMarkers(candles, []);
  const marketStateListeners = new Set<(state: ChartMarketState) => void>();
  function notifyMarketState(): void {
    const state = { ticker: currentTicker, timeframe: currentTimeframe, candles: currentData, dataVersion:currentDataVersion };
    for (const listener of marketStateListeners) listener(state);
  }
  function setVolume(visible: boolean): void {
    if (volume) chart.removeSeries(volume);
    volume = undefined;
    if (visible) {
      volume = chart.addSeries(HistogramSeries, {
        priceFormat: { type: 'volume' }, priceLineVisible: false, lastValueVisible: false,
      }, 1);
      volume.attachPrimitive(drawings.volumeGuide);
      indicatorLabel(volume, () => ['Объём']);
      volume.setData(currentData.map(volumeBar));
      chart.panes()[1].setStretchFactor(1);
    }
  }
  const smc = mountSmc(chart, candles);
  const idm = mountIdm(chart, candles);
  const killZones = mountKillZones(chart, candles);
  const priceAction = mountPriceAction(chart, candles);
  const profitunity = mountProfitunity(chart, candles);
  const indicators = mountIndicators(chart, candles, setVolume, () => priceStep(currentTicker) ?? 0);

  return {
    harmonic: harmonicOverlay(chart,candles),
    setCountdown,
    endPrimaryDrawing: drawings.endPrimaryDrawing,
    createAuxiliaryDrawing: drawings.createAuxiliaryDrawing,
    canPromoteAuxiliaryLine:drawings.canPromoteAuxiliaryLine,
    canMoveAuxiliaryPosition:drawings.canMoveAuxiliaryPosition,
    moveAuxiliaryPositionEnd:drawings.moveAuxiliaryPositionEnd,
    editAuxiliaryDrawing: drawings.editAuxiliaryDrawing,
    alertSnapshot: drawings.alertSnapshot,
    checkAlerts: drawings.checkAlerts,
    setTapeMarket: types.setMarket,
    setElderAnalysis(force?:{time:number;value:number}[],impulse:{time:number;color:string}[]=[]):void {
      if(force){if(!elderForce){elderForce=chart.addSeries(HistogramSeries,{title:'Elder Force Index',color:'#769ee8',lastValueVisible:true,priceLineVisible:false},chart.panes().length);chart.panes().at(-1)?.setStretchFactor(1);}elderForce.setData(force.map(p=>({...p,time:p.time as UTCTimestamp})));}
      else if(elderForce){chart.removeSeries(elderForce);elderForce=undefined;}
      elderImpulseMarkers.setMarkers(impulse.map(p=>({time:p.time as UTCTimestamp,color:p.color,position:'inBar',shape:'circle',text:'I',size:.5})));
    },
    setElderMarkers(markers: { time: number; side: 'buy' | 'sell'; early?: boolean }[],appearance={buyColor:green,sellColor:red}): void {
      elderMarkers.setMarkers(markers.map(marker => ({
        time: marker.time as UTCTimestamp,
        position: marker.side === 'buy' ? 'belowBar' : 'aboveBar',
        color: marker.side === 'buy' ? appearance.buyColor : appearance.sellColor,
        shape: marker.side === 'buy' ? 'arrowUp' : 'arrowDown',
        text: marker.early ? 'E' : marker.side === 'buy' ? 'B' : 'S',
        size: 1,
      })));
    },
    focusCandle(time: number): boolean {
      const index = currentData.findIndex(candle => candle.time === time);
      if (index < 0) return false;
      const scale = chart.timeScale();
      const visible = scale.getVisibleLogicalRange();
      const span = visible ? Math.max(30, visible.to - visible.from) : Math.min(100, currentData.length);
      scale.setVisibleLogicalRange({ from: Math.max(0, index - span / 2) as Logical, to: (index + span / 2) as Logical });
      return true;
    },
    subscribeMarketState(listener: (state: ChartMarketState) => void): () => void {
      marketStateListeners.add(listener);
      listener({ ticker: currentTicker, timeframe: currentTimeframe, candles: currentData, dataVersion:currentDataVersion });
      return () => marketStateListeners.delete(listener);
    },
    subscribePositionDrawings: drawings.subscribePositionDrawings,
    subscribePositionLineActions: drawings.subscribePositionLineActions,
    syncPositionProjection: drawings.syncPositionProjection,
    createPositionLine(position: PositionRecord, badgeAnchor: BadgeAnchor): string { return drawings.createPositionLine(position, badgeAnchor); },
    updatePositionLine: drawings.updatePositionLine,
    removePositionLines: drawings.removePositionLines,
    setShowAverageEntryLine: drawings.setShowAverageEntryLine,
    partialClosePositionOnLine: drawings.partialClosePositionOnLine,
    updateClosedSliceOnLine: drawings.updateClosedSliceOnLine,
    removeClosedSliceLine: drawings.removeClosedSliceLine,
    show(data: MoexCandle[], timeframe: Timeframe, prepend: number | null, ticker?: Instrument['ticker'],dataVersion?:number): void {
      const scale = chart.timeScale();
      const range = prepend === null ? null : scale.getVisibleLogicalRange();
      if (prepend === null) chart.clearCrosshairPosition();
      scale.applyOptions({ timeVisible: timeframe !== 'D' && timeframe !== 'W' && timeframe !== 'M' });
      candles.setData(data.map(candleBar));
      currentData = data;
      gorynych.setData(data);
      currentDataVersion=dataVersion;
      currentTimeframe = timeframe;
      types.setData(data);
      volume?.setData(data.map(volumeBar));

      if (range && prepend !== null) {
        scale.setVisibleLogicalRange({ from: (range.from + prepend) as Logical, to: (range.to + prepend) as Logical });
      } else {
        scale.setVisibleLogicalRange({ from: Math.max(0, data.length - types.initialCount()) as Logical, to: (data.length + 2) as Logical });
      }
      priceScale.showMarket(ticker !== currentTicker);
      currentTicker = ticker;
      drawings.setMarket(data, timeframe, ticker);
      indicators.setData(data);
      smc.setData(data, currentTicker, currentTimeframe, priceStep(currentTicker) ?? 0);
      idm.setData(data, currentTicker, currentTimeframe, priceStep(currentTicker) ?? 0, currentDataVersion);
      killZones.setData(data, currentTicker, currentTimeframe, priceStep(currentTicker) ?? 0, currentDataVersion);
      priceAction.setData(data, currentTicker, currentTimeframe, priceStep(currentTicker) ?? 0);
      profitunity.setData(data, currentTicker, currentTimeframe, priceStep(currentTicker) ?? 0);
      notifyMarketState();
    },
    updateTail(previous: MoexCandle[], data: MoexCandle[], start: number,dataVersion=currentDataVersion): void {
      const scale = chart.timeScale();
      const range = scale.getVisibleLogicalRange();
      const removed = previous.length - start;
      const rewrite = removed > 1 || (removed === 1 && data[start]?.time !== previous[start].time);

      if (rewrite) {
        candles.pop(removed);
        volume?.pop(removed);
      }
      for (let i = start; i < data.length; i++) {
        candles.update(candleBar(data[i]));
        volume?.update(volumeBar(data[i]));
      }
      if (rewrite && range) {
        const atLatest = range.to >= previous.length - 1;
        const anchor = Math.min(previous.length - 1, Math.max(0, Math.floor(range.from)));
        const shift = atLatest ? data.length - previous.length :
          Math.max(0, data.findIndex(candle => candle.time === previous[anchor].time) - anchor);
        scale.setVisibleLogicalRange({ from: (range.from + shift) as Logical, to: (range.to + shift) as Logical });
      }
      currentData = data;
      gorynych.setData(data);
      currentDataVersion=dataVersion;
      types.updateTail(data, start, rewrite ? removed : 0);
      drawings.updateData(data);
      indicators.setData(data);
      smc.setData(data, currentTicker, currentTimeframe, priceStep(currentTicker) ?? 0);
      idm.setData(data, currentTicker, currentTimeframe, priceStep(currentTicker) ?? 0, currentDataVersion);
      killZones.setData(data, currentTicker, currentTimeframe, priceStep(currentTicker) ?? 0, currentDataVersion);
      priceAction.setData(data, currentTicker, currentTimeframe, priceStep(currentTicker) ?? 0);
      profitunity.setData(data, currentTicker, currentTimeframe, priceStep(currentTicker) ?? 0);
      notifyMarketState();
    },
    onNearStart(load: () => void): void {
      chart.timeScale().subscribeVisibleLogicalRangeChange(range => {
        if (range && range.from < 50) load();
      });
    },
    onCandleSelection(select: (candle?: CandlePrices) => void): void {
      function atPoint(event: MouseEventParams): CandlePrices | undefined {
        const data = event.seriesData.get(candles);
        if (typeof event.time === 'number' && data && 'open' in data) {
          const { open, high, low, close } = data;
          return { time: event.time, open, high, low, close };
        }
      }
      chart.subscribeCrosshairMove(event => select(atPoint(event)));
      chart.subscribeClick(event => select(atPoint(event)));
    },
  };
}
