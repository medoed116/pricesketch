import type { IChartApi } from 'lightweight-charts';

export type ChartTheme = 'dark' | 'light';
const STORAGE_KEY = 'pricesketch.chart.theme';
const charts = new Set<IChartApi>();

const palettes = {
  dark: {
    background: '#101721', text: '#9caac0', grid: '#1d2837',
    border: '#2a3647', separator: '#253143',
  },
  light: {
    background: '#ffffff', text: '#475569', grid: '#e2e8f0',
    border: '#cbd5e1', separator: '#dbe3ec',
  },
} as const;

export function getChartTheme(): ChartTheme {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

function apply(chart: IChartApi, theme: ChartTheme): void {
  const palette = palettes[theme];
  chart.applyOptions({
    layout: {
      background: { color: palette.background },
      textColor: palette.text,
      panes: { separatorColor: palette.separator },
    },
    grid: {
      vertLines: { color: palette.grid },
      horzLines: { color: palette.grid },
    },
    rightPriceScale: { borderColor: palette.border },
    leftPriceScale: { borderColor: palette.border },
    timeScale: { borderColor: palette.border },
  });
}

export function registerPriceChart(chart: IChartApi): void {
  charts.add(chart);
  apply(chart, getChartTheme());
}

export function unregisterPriceChart(chart: IChartApi): void {
  charts.delete(chart);
}

export function setChartTheme(theme: ChartTheme): void {
  if (theme !== 'dark' && theme !== 'light') return;
  try { localStorage.setItem(STORAGE_KEY, theme); } catch { /* Session-only when storage is unavailable. */ }
  for (const chart of charts) apply(chart, theme);
}
