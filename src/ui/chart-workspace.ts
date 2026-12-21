import { createWorkspace, setLayout, updatePane, visiblePaneIds, layouts } from '../chart/workspace-model';
import type { PaneId, PaneSettings, WorkspaceLayout } from '../chart/workspace-model';
import { mountPriceView } from '../chart/price-view';
import type { BasicChartMode } from '../chart/price-view';
import { createPaneMarketController, createPaneMarketSource } from '../data/pane-market';
import type { PaneMarketState } from '../data/pane-market';
import { instruments, timeframes } from '../data/instruments';
import { readPreferences } from '../data/market-storage';
import { formatDisplayTime, onDisplayTimezoneChange } from '../chart/display-time';

type AuxiliaryId = Exclude<PaneId, 'a'>;
const auxiliaryIds = ['b', 'c'] as const;
const labels: Record<WorkspaceLayout, string> = {
  single: 'Один', 'two-rows': 'Два по вертикали', 'two-columns': 'Два рядом',
  'three-rows': 'Три по вертикали', 'three-columns': 'Три рядом',
  'three-top': 'Один сверху', 'three-left': 'Один слева',
};
const modeLabels: Record<BasicChartMode, string> = { candles: 'Свечи', bars: 'Бары', line: 'Линия' };
function basicMode(mode: PaneSettings['mode']): BasicChartMode { return mode === 'footprint' ? 'candles' : mode; }
function initialSettings(): PaneSettings {
  const preferences = readPreferences();
  let mode: BasicChartMode = 'candles';
  try {
    const saved = localStorage.getItem('replicatw.chart.type');
    if (saved === 'line' || saved === 'bars') mode = saved;
  } catch { /* The default is safe when storage is disabled. */ }
  return { ticker: preferences.ticker, timeframe: preferences.timeframe, mode };
}
function selectOptions(select: HTMLSelectElement, options: readonly { value: string; label: string }[]) {
  for (const item of options) {
    const option = document.createElement('option');
    option.value = item.value; option.textContent = item.label; select.append(option);
  }
}
export function installChartWorkspace(): void {
  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id)! as T;
  const host = $('chart-workspace');
  const primaryArea = $('chart-area');
  const primaryToolbar = $('workspace-primary-controls');
  const primaryTicker = $('ticker-button');
  const primaryFrame = $('timeframe-button');
  const primaryHead = document.createElement('div');
  primaryHead.id = 'workspace-primary-head';
  primaryHead.className = 'workspace-pane-head';
  primaryHead.hidden = true;
  primaryHead.setAttribute('role', 'group');
  primaryHead.setAttribute('aria-label', 'Основной график A');
  const primaryLabel = document.createElement('span');
  primaryLabel.textContent = 'A';
  primaryLabel.className = 'workspace-primary-label';
  primaryHead.append(primaryLabel);
  primaryArea.prepend(primaryHead);
  function placePrimaryControls(split: boolean) {
    if (split) {
      if (primaryTicker.parentElement !== primaryHead) primaryHead.append(primaryTicker, primaryFrame);
    } else if (primaryTicker.parentElement !== primaryToolbar) {
      primaryToolbar.prepend(primaryTicker, primaryFrame);
    }
    primaryHead.hidden = !split;
  }
  const open = $<HTMLButtonElement>('workspace-layout-button');
  const layoutDialog = $<HTMLDialogElement>('workspace-layout-dialog');
  const options = $('workspace-layout-options');
  const paneDialog = $<HTMLDialogElement>('workspace-pane-dialog');
  const form = $<HTMLFormElement>('workspace-pane-form');
  const ticker = $<HTMLSelectElement>('workspace-pane-ticker');
  const timeframe = $<HTMLSelectElement>('workspace-pane-timeframe');
  const mode = $<HTMLSelectElement>('workspace-pane-mode');
  selectOptions(ticker, instruments.map(item => ({ value: item.ticker, label: item.ticker + ' · ' + item.name })));
  selectOptions(timeframe, timeframes.map(value => ({ value, label: value })));
  let workspace = createWorkspace(initialSettings());
  let firstSplit = true;
  let editing: AuxiliaryId | undefined;
  let timer: number | undefined;
  const source = createPaneMarketSource();
  const mounted = new Map<AuxiliaryId, ReturnType<typeof mountAuxiliary>>();

  function edit(id: AuxiliaryId) {
    if (!mounted.has(id)) return;
    editing = id;
    const settings = workspace.panes[id];
    $('workspace-pane-title').textContent = 'График ' + id.toUpperCase();
    ticker.value = settings.ticker; timeframe.value = settings.timeframe; mode.value = basicMode(settings.mode);
    paneDialog.showModal();
  }
  paneDialog.addEventListener('close', () => { editing = undefined; });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const id = editing;
    if (!id || !mounted.has(id)) { paneDialog.close(); return; }
    const next = updatePane(workspace, id, { ticker: ticker.value as PaneSettings['ticker'],
      timeframe: timeframe.value as PaneSettings['timeframe'], mode: mode.value as BasicChartMode });
    workspace = next;
    mounted.get(id)!.apply(workspace.panes[id]);
    paneDialog.close();
  });

  function mountAuxiliary(id: AuxiliaryId, initial: PaneSettings) {
    const pane = document.createElement('section');
    pane.className = 'workspace-pane'; pane.dataset.pane = id;
    pane.setAttribute('aria-label', 'Дополнительный график ' + id.toUpperCase());
    const head = document.createElement('div'); head.className = 'workspace-pane-head';
    const settingsButton = document.createElement('button');
    settingsButton.type = 'button'; settingsButton.className = 'workspace-pane-settings';
    settingsButton.setAttribute('aria-haspopup', 'dialog'); settingsButton.setAttribute('aria-controls', 'workspace-pane-dialog');
    settingsButton.onclick = () => edit(id);
    const refresh = document.createElement('button');
    refresh.type = 'button'; refresh.className = 'workspace-pane-refresh'; refresh.textContent = '↻';
    refresh.setAttribute('aria-label', 'Обновить график ' + id.toUpperCase());
    head.append(settingsButton, refresh);
    const body = document.createElement('div'); body.className = 'workspace-pane-body';
    const chartHost = document.createElement('div'); chartHost.className = 'workspace-pane-chart';
    const status = document.createElement('p'); status.className = 'workspace-pane-status'; status.setAttribute('role', 'status');
    body.append(chartHost, status); pane.append(head, body); host.append(pane);
    let view: ReturnType<typeof mountPriceView>;
    try { view = mountPriceView(chartHost, basicMode(initial.mode)); }
    catch (error) { pane.remove(); throw error; }
    let rendered: object | undefined;
    let lastState: PaneMarketState = { phase: 'idle' };
    function renderStatus() {
      if (lastState.phase === 'idle') return;
      const state = lastState;
      status.dataset.error = String(state.phase === 'error');
      refresh.disabled = state.phase === 'loading';
      const stamp = state.snapshot ? formatDisplayTime(Date.parse(state.snapshot.updatedAt) / 1000) : '';
      status.textContent = state.phase === 'loading' ? (stamp ? 'Обновление · ' + stamp : 'Загрузка…')
        : state.phase === 'error' ? (stamp ? 'Ошибка обновления · ' + stamp : state.error ?? 'Нет данных')
        : 'Снимок ' + stamp;
      status.hidden = false;
    }
    const market = createPaneMarketController(source, state => {
      if (state.phase === 'idle') return;
      lastState = state;
      pane.dataset.phase = state.phase;
      pane.dataset.ticker = state.market.ticker; pane.dataset.timeframe = state.market.timeframe;
      if (state.snapshot && state.snapshot !== rendered) {
        view.setSnapshot(state.snapshot); rendered = state.snapshot;
      } else if (!state.snapshot && rendered) {
        view.setSnapshot({ ...state.market, dataVersion: 0, candles: [] }); rendered = undefined;
      }
      renderStatus();
    });
    const unsubscribe = onDisplayTimezoneChange(renderStatus);
    refresh.onclick = () => { if (!document.hidden) void market.refresh(); };
    function apply(settings: PaneSettings) {
      const basic = basicMode(settings.mode);
      const label = id.toUpperCase() + ' · ' + settings.ticker + ' · ' + settings.timeframe;
      settingsButton.textContent = label;
      settingsButton.title = label + ' · ' + modeLabels[basic];
      settingsButton.setAttribute('aria-label', 'Настройки графика ' + id.toUpperCase() + ': ' + settings.ticker + ' ' + settings.timeframe + ' ' + modeLabels[basic]);
      pane.dataset.mode = basic;
      view.setMode(basic);
      void market.select(settings);
    }
    apply(initial);
    return {
      apply, refresh: () => market.refresh(),
      dispose() { unsubscribe(); market.dispose(); view.dispose(); pane.remove(); },
    };
  }

  function stopPolling() { window.clearInterval(timer); timer = undefined; }
  function refreshVisible() {
    if (document.hidden) return;
    for (const pane of mounted.values()) void pane.refresh();
  }
  function syncPolling() {
    stopPolling();
    if (mounted.size && !document.hidden) timer = window.setInterval(refreshVisible, 30_000);
  }
  document.addEventListener('visibilitychange', () => { syncPolling(); refreshVisible(); });
  window.addEventListener('pagehide', stopPolling);
  window.addEventListener('pageshow', () => { syncPolling(); refreshVisible(); });

  function applyLayout(layout: WorkspaceLayout) {
    if (layout !== 'single' && firstSplit) { workspace = createWorkspace(initialSettings()); firstSplit = false; }
    workspace = setLayout(workspace, layout);
    const visible = visiblePaneIds(layout);
    for (const id of auxiliaryIds) if (!visible.includes(id)) {
      mounted.get(id)?.dispose(); mounted.delete(id);
    }
    host.dataset.layout = layout;
    for (const id of auxiliaryIds) if (visible.includes(id) && !mounted.has(id)) {
      try { mounted.set(id, mountAuxiliary(id, workspace.panes[id])); }
      catch (error) {
        // A failed extra chart must not leave the original chart inaccessible.
        for (const pane of mounted.values()) pane.dispose();
        mounted.clear(); workspace = setLayout(workspace, 'single'); host.dataset.layout = 'single';
        console.error('Не удалось открыть дополнительный график', error);
        break;
      }
    }
    placePrimaryControls(workspace.layout !== 'single');
    open.setAttribute('aria-pressed', String(workspace.layout !== 'single'));
    for (const button of options.querySelectorAll<HTMLButtonElement>('[data-layout]'))
      button.setAttribute('aria-pressed', String(button.dataset.layout === workspace.layout));
    syncPolling();
  }
  for (const layout of Object.keys(layouts) as WorkspaceLayout[]) {
    const button = document.createElement('button');
    button.type = 'button'; button.dataset.layout = layout;
    button.setAttribute('aria-pressed', String(layout === workspace.layout));
    const preview = document.createElement('span'); preview.className = 'workspace-layout-preview'; preview.dataset.layout = layout; preview.setAttribute('aria-hidden', 'true');
    for (const id of visiblePaneIds(layout)) {
      const cell = document.createElement('span'); cell.dataset.pane = id; cell.textContent = id.toUpperCase(); preview.append(cell);
    }
    const label = document.createElement('span'); label.textContent = labels[layout];
    button.append(preview, label); button.onclick = () => { layoutDialog.close(); applyLayout(layout); };
    options.append(button);
  }
  open.onclick = () => layoutDialog.showModal();
  open.disabled = false;
}
