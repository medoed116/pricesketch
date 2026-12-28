import { ColorType, CrosshairMode, TrackingModeExitMode, createChart } from 'lightweight-charts';
import { displayFormatters, displayTimezone } from './display-time';
import { registerPriceChart } from './chart-theme';

/** Shared visual configuration. No global controls, subscriptions or storage writes. */
export function createPriceChart(container: HTMLElement) {
  const timeFormat = displayFormatters(displayTimezone());
  const chart = createChart(container, {
    autoSize: true,
    layout: {
      background: { type: ColorType.Solid, color: '#101721' },
      textColor: '#9caac0',
      attributionLogo: false,
      panes: { separatorColor: '#253143', enableResize: false },
    },
    grid: {
      vertLines: { color: '#1d2837' },
      horzLines: { color: '#1d2837' },
    },
    localization: { locale: 'ru-RU', timeFormatter: timeFormat.crosshair },
    crosshair: { mode: CrosshairMode.Normal },
    trackingMode: { exitMode: TrackingModeExitMode.OnTouchEnd },
    rightPriceScale: { borderColor: '#2a3647', scaleMargins: { top: 0.08, bottom: 0.1 } },
    timeScale: {
      borderColor: '#2a3647',
      rightOffset: 3,
      timeVisible: true,
      secondsVisible: false,
      tickMarkFormatter: timeFormat.tick,
    },
    handleScale: { pinch: true },
    handleScroll: { horzTouchDrag: true, vertTouchDrag: false },
  });
  registerPriceChart(chart);
  return chart;
}
