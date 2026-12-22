import { installIndicatorMenu } from './ui/indicator-menu';
import { fitStandaloneViewport } from "./ui/standalone-viewport";
import { moscowTimeZone } from './data/moscow-time';
import { clearCandleCache } from './data/market-storage';
import { installBackup } from './storage/backup';
import { installDebugPanel } from './ui/debug-panel';
import { installMarketScreen } from './ui/market-screen';
import { installMoexCheck } from './ui/moex-check';
import './ui/styles.css';
import './ui/debug-panel.css';
import './ui/moex-check.css';
import './ui/market.css';
import './ui/chart-header.css';
import './ui/compact.css';
import './ui/ticker-search.css';
import './ui/drawings.css';
import './ui/alerts.css';
import './ui/landscape.css';
import './ui/candle-countdown.css';
import './ui/drawing-sheets.css';
import './ui/position-manager.css';
import './ui/chart-workspace.css';
import drawingDialogs from './ui/drawing-dialogs.html?raw';

document.getElementById('drawing-dialogs')!.insertAdjacentHTML('afterend', drawingDialogs);

document.querySelector<HTMLButtonElement>('#clear-candle-cache')!.addEventListener('click', async () => {
  if (!window.confirm('Очистить кэш свечей?')) return;
  const button = document.querySelector<HTMLButtonElement>('#clear-candle-cache')!;
  button.disabled = true;
  const cleared = await clearCandleCache();
  document.querySelector<HTMLElement>('#clear-candle-cache-status')!.textContent = cleared
    ? 'Кэш свечей очищен.' : 'Не удалось очистить кэш свечей.';
  button.disabled = false;
});

const reportStatus = document.querySelector<HTMLElement>('#data-report-status')!;
let latestReportTime = 0;
let reportRequest: Promise<void> | undefined;

function refreshDataReport(): Promise<void> {
  if (reportRequest) return reportRequest;
  reportRequest = (async () => {
    try {
      const response = await fetch(import.meta.env.BASE_URL + 'data/data-report.json', { cache: 'no-store' });
      if (!response.ok) throw new Error('Отчёт недоступен');
      const report = await response.json() as { builtAt: string; skipped: unknown[]; stale: { ticker: string }[] };
      const builtAt = Date.parse(report.builtAt);
      if (!Number.isFinite(builtAt) || !Array.isArray(report.skipped) || !Array.isArray(report.stale)) {
        throw new Error('Некорректный отчёт');
      }
      if (builtAt < latestReportTime) return;
      latestReportTime = builtAt;
      const time = new Intl.DateTimeFormat('ru-RU', { timeZone: moscowTimeZone, hour: '2-digit', minute: '2-digit' })
        .format(new Date(builtAt));
      const tickers = report.stale.map(item => item.ticker).join(', ') || 'нет';
      reportStatus.textContent =
        `Последняя сборка: ${time} МСК, пропущено свечей: ${report.skipped.length}, тикеры с устаревшими данными: ${tickers}`;
    } catch {
      if (!latestReportTime) reportStatus.textContent = 'Последняя сборка: отчёт недоступен.';
    }
  })().finally(() => { reportRequest = undefined; });
  return reportRequest;
}

void refreshDataReport();
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) void refreshDataReport();
});
window.addEventListener('pageshow', () => { void refreshDataReport(); });
window.setInterval(() => {
  if (!document.hidden) void refreshDataReport();
}, 30_000);

fitStandaloneViewport();
// Общий размер видимой области для полноэкранных диалогов.
const syncDialogViewport = () => {
  const viewport = window.visualViewport;
  if (viewport && viewport.scale !== 1) return;
  document.documentElement.style.setProperty('--dialog-visual-height', `${viewport?.height ?? window.innerHeight}px`);
  document.documentElement.style.setProperty('--dialog-visual-top', `${viewport?.offsetTop ?? 0}px`);
};
window.addEventListener('resize', syncDialogViewport);
window.addEventListener('pageshow', syncDialogViewport);
window.visualViewport?.addEventListener('resize', syncDialogViewport);
window.visualViewport?.addEventListener('scroll', syncDialogViewport);
syncDialogViewport();
installBackup();
installDebugPanel();
installMoexCheck();

document.querySelector<HTMLSpanElement>('#version')!.textContent = __APP_VERSION__;
const buildTime = document.querySelector<HTMLTimeElement>('#build-time')!;
buildTime.dateTime = __BUILD_TIME__;
buildTime.textContent = new Intl.DateTimeFormat('ru-RU', {
  timeZone: moscowTimeZone,
  dateStyle: 'short',
  timeStyle: 'short',
}).format(new Date(__BUILD_TIME__)) + ' МСК';

void import('./chart/candlesticks').then(({ mountChart }) => {
  const chart = mountChart(document.querySelector<HTMLElement>('#chart')!);
  const positionManager=installMarketScreen(chart);
  installIndicatorMenu();
  void import('./ui/chart-workspace').then(({ installChartWorkspace }) => installChartWorkspace(chart,positionManager));
});

import './ui/theme.css';

import './ui/indicator-menu.css';
import './ui/dialog-chrome.css';
