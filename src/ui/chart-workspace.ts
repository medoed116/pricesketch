import { auxiliaryTools, auxiliaryPointCount, maxAuxiliaryStrokePoints, canSelectAuxiliaryDrawing } from '../drawings/auxiliary-commands';
import type { AuxiliaryTool, AuxiliaryEditCommand } from '../drawings/auxiliary-commands';
import { isAnnotation } from '../drawings/model';
import { isPortfolioLine,isPromotableLine,isEditablePortfolioLine } from '../drawings/financial-selection';
import type { Drawing, DrawingPoint } from '../drawings/model';
import { steps } from '../drawings/placement';
import { installAuxiliaryDrawingSettings } from './auxiliary-drawing-settings';
import { drawingCatalogGroups, drawingFavoritesChanged, readDrawingFavorites, saveDrawingFavorites } from '../drawings/catalog';
import { captureTools, captureMatches } from '../drawings/candle-capture';
import type { CandleCapture, CaptureTool } from '../drawings/candle-capture';
import { selectCapture } from '../drawings/auxiliary-capture';
import type { CaptureSelection } from '../drawings/auxiliary-capture';
import { isHidden } from '../drawings/visibility';
import type { mountChart } from '../chart/candlesticks';
import { createWorkspace, setLayout, activatePane, updatePane, visiblePaneIds, layouts } from '../chart/workspace-model';
import type { PaneId, PaneSettings, WorkspaceLayout } from '../chart/workspace-model';
import { mountPriceView } from '../chart/price-view';
import type { BasicChartMode } from '../chart/price-view';
import { createPaneMarketController, createPaneMarketSource } from '../data/pane-market';
import { createMarketPoller, subscribeMarketRapid } from '../data/market-polling';
import type { PaneMarketState } from '../data/pane-market';
import { findInstrument, instruments, timeframes } from '../data/instruments';
import type { installPositionManager } from './position-manager';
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
export function installChartWorkspace(owner: Pick<ReturnType<typeof mountChart>, 'createAuxiliaryDrawing' | 'editAuxiliaryDrawing' | 'endPrimaryDrawing'>,
  positions:Pick<ReturnType<typeof installPositionManager>,'openForMarket'|'openForDrawing'|'openForDataLine'|'moveFinancialAnchor'>): void {
  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id)! as T;
  const host = $('chart-workspace');
  const primaryArea = $('chart-area');
  const primaryToolbar = $('workspace-primary-controls');
  const primaryHead = document.createElement('div');
  primaryHead.id = 'workspace-primary-head';
  primaryHead.className = 'workspace-pane-head';
  primaryHead.hidden = true;
  const primaryLabel = document.createElement('button');
  primaryLabel.type = 'button';
  primaryLabel.className = 'workspace-pane-settings';
  primaryHead.append(primaryLabel);
  primaryArea.prepend(primaryHead);
  const toolbar = document.querySelector<HTMLElement>('.chart-toolbar')!;
  const board = document.querySelector<HTMLElement>('.board')!;
  const primaryType = $<HTMLButtonElement>('chart-type-button');
  const primaryOnly = ['drawing-toggle', 'indicators-toggle', 'alerts-toggle'].map(id => $(id));
  const auxToolbar = document.createElement('div');
  auxToolbar.id = 'workspace-aux-controls';
  auxToolbar.className = 'toolbar-market';
  auxToolbar.hidden = true;
  const auxTicker = document.createElement('button');
  auxTicker.type = 'button'; auxTicker.id = 'workspace-active-ticker';
  auxTicker.setAttribute('aria-label', 'Инструмент активного графика');
  const auxFrame = document.createElement('button');
  auxFrame.type = 'button'; auxFrame.id = 'workspace-active-timeframe';
  auxFrame.setAttribute('aria-label', 'Таймфрейм активного графика');
  const auxPositions=document.createElement('button');
  auxPositions.type='button';auxPositions.id='workspace-positions-open';auxPositions.className='position-toolbar-button';
  auxPositions.textContent='Позиции';auxPositions.setAttribute('aria-label','Позиции и журнал активного графика');
  auxPositions.disabled=true;
  auxPositions.onclick=()=>{
    const id=workspace.active;
    if(id!=='a')mounted.get(id)?.openPositions();
  };
  auxToolbar.append(auxTicker, auxFrame, auxPositions);
  primaryToolbar.before(auxToolbar);
  const auxType = document.createElement('button');
  auxType.type = 'button'; auxType.id = 'workspace-active-type';
  auxType.setAttribute('aria-label', 'Тип активного графика');
  auxType.innerHTML = primaryType.innerHTML;
  auxType.hidden = true;
  primaryType.before(auxType);
  const auxDrawing = document.createElement('button');
  auxDrawing.type = 'button'; auxDrawing.id = 'workspace-aux-drawing';
  auxDrawing.setAttribute('aria-label', 'Рисование на активном графике');
  auxDrawing.setAttribute('aria-haspopup', 'dialog');
  auxDrawing.innerHTML = $('drawing-toggle').innerHTML;
  auxDrawing.hidden = true;
  $('drawing-toggle').before(auxDrawing);
  const drawingDialog = $<HTMLDialogElement>('workspace-drawing-dialog');
  const drawingOptions = $('workspace-drawing-options');
  const drawingSearch = $<HTMLInputElement>('workspace-drawing-search');
  drawingSearch.addEventListener('input', () => {
    const query = drawingSearch.value.trim().toLocaleLowerCase('ru');
    for (const button of drawingOptions.querySelectorAll<HTMLButtonElement>('button')) {
      button.hidden = !!query && !(button.textContent ?? '').toLocaleLowerCase('ru').includes(query);
    }
    for (const button of favoritesArea.querySelectorAll<HTMLButtonElement>('button')) {
      button.hidden = !!query && !(button.textContent ?? '').toLocaleLowerCase('ru').includes(query);
    }
    for (const heading of drawingOptions.querySelectorAll<HTMLElement>('.workspace-drawing-group')) {
      let sibling = heading.nextElementSibling;
      let visible = false;
      while (sibling && !sibling.classList.contains('workspace-drawing-group')) {
        if (sibling instanceof HTMLButtonElement && !sibling.hidden) visible = true;
        if (sibling.classList.contains('workspace-favorites') && sibling.querySelector('button:not([hidden])')) visible = true;
        sibling = sibling.nextElementSibling;
      }
      heading.hidden = !visible;
    }
  });
  const drawingSettings=installAuxiliaryDrawingSettings();
  const noteDialog = $<HTMLDialogElement>('workspace-note-dialog');
  const noteForm = $<HTMLFormElement>('workspace-note-form');
  const noteText = $<HTMLTextAreaElement>('workspace-note-text');
  const noteSave = $<HTMLButtonElement>('workspace-note-save');
  let noteRequest: { pane: AuxiliaryId; save: (text:string)=>void } | undefined;
  function closeNote(id: AuxiliaryId) {
    if (noteRequest?.pane !== id) return;
    noteRequest = undefined;
    if (noteDialog.open) noteDialog.close();
  }
  function openNote(id: AuxiliaryId, title:string, value:string, save:(text:string)=>void) {
    if (noteDialog.open || workspace.active !== id) return;
    noteRequest = {pane:id,save};
    $('workspace-note-title').textContent = title;
    noteText.value = value; noteSave.disabled = !value.trim();
    noteDialog.showModal();
  }
  noteText.oninput = () => { noteSave.disabled = !noteText.value.trim(); };
  noteForm.onsubmit = event => {
    event.preventDefault();
    const request=noteRequest, value=noteText.value.trim();
    if (!request || !value || value.length > 160) return;
    closeNote(request.pane);
    if (workspace.active === request.pane) request.save(value);
  };
  $('workspace-note-cancel').onclick = () => noteDialog.close();
  noteDialog.addEventListener('close', () => {
    if (noteDialog.open || !noteRequest) return;
    const id = noteRequest.pane; noteRequest=undefined;
    mounted.get(id)?.cancelDrawing();
  });
  const favoritesHeading = document.createElement('h3');
  favoritesHeading.className = 'workspace-drawing-group';
  favoritesHeading.textContent = 'Избранное';
  drawingOptions.append(favoritesHeading);
  const favoritesArea = document.createElement('div');
  favoritesArea.className = 'workspace-favorites';
  drawingOptions.append(favoritesArea);
  const selectAuxiliaryTool = (tool: string) => {
    const id = workspace.active;
    drawingDialog.close();
    if (id === 'a') return;
    if (Object.hasOwn(auxiliaryTools, tool)) mounted.get(id)?.beginDrawing(tool as AuxiliaryTool);
    else if (Object.hasOwn(captureTools, tool)) mounted.get(id)?.beginCapture(tool as CaptureTool);
  };
  function renderAuxiliaryFavorites() {
    favoritesArea.replaceChildren();
    for (const tool of readDrawingFavorites()) {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'drawing-dialog-button';
      button.dataset.favorite = tool;
      button.textContent = auxiliaryTools[tool as AuxiliaryTool] ?? captureTools[tool as CaptureTool];
      button.onclick = () => selectAuxiliaryTool(tool);
      favoritesArea.append(button);
    }
    favoritesHeading.hidden = favoritesArea.childElementCount === 0;
    favoritesArea.hidden = favoritesHeading.hidden;
  }
  window.addEventListener(drawingFavoritesChanged, renderAuxiliaryFavorites);
  renderAuxiliaryFavorites();
  // Оба режима используют категории основного каталога, но команды всегда
  // отправляются владельцу выбранной панели через существующий контроллер.
  for (const [group, tools] of Object.entries(drawingCatalogGroups)) {
    if (group === 'Избранное') continue;
    const heading = document.createElement('h3');
    heading.className = 'workspace-drawing-group'; heading.textContent = group;
    drawingOptions.append(heading);
    for (const tool of tools) {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'drawing-dialog-button';
      if (Object.hasOwn(auxiliaryTools, tool)) button.dataset.tool = tool;
      else button.dataset.capture = tool;
      button.textContent = auxiliaryTools[tool as AuxiliaryTool] ?? captureTools[tool as CaptureTool];
      let holdTimer: number | undefined;
      let held = false;
      const toggleFavorite = () => {
        const favorites = readDrawingFavorites();
        const favoriteTool = tool as AuxiliaryTool | CaptureTool;
        if (favorites.has(favoriteTool)) favorites.delete(favoriteTool); else favorites.add(favoriteTool);
        saveDrawingFavorites(favorites);
      };
      button.onpointerdown = () => { held = false; holdTimer = window.setTimeout(() => { held = true; toggleFavorite(); }, 550); };
      button.onpointerup = button.onpointercancel = button.onpointerleave = () => window.clearTimeout(holdTimer);
      button.oncontextmenu = event => event.preventDefault();
      button.onclick = () => { if (!held) selectAuxiliaryTool(tool); };
      button.title = button.textContent + ' · Удерживайте для избранного';
      drawingOptions.append(button);
    }
  }
  for (const [action, title] of [['edit','Редактировать'],['undo','Отменить'],['redo','Повторить']] as const) {
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'drawing-dialog-button'; button.dataset.action = action; button.textContent = title;
    button.onclick = () => {
      const id = workspace.active;
      drawingDialog.close();
      if (id === 'a') return;
      const pane = mounted.get(id);
      if (action === 'edit') pane?.beginEdit();
      else pane?.applyEdit({ kind: action });
    };
    drawingOptions.append(button);
  }
  auxDrawing.onclick = () => {
    const active = workspace.active;
    if (active === 'a') return;
    const pane = mounted.get(active);
    if (!pane || pane.cancelDrawing()) return;
    if (pane.canDraw()) { renderAuxiliaryFavorites(); drawingSearch.value = ''; drawingSearch.dispatchEvent(new Event('input')); drawingDialog.showModal(); }
  };
  const notice = document.createElement('p');
  notice.id = 'workspace-active-notice'; notice.hidden = true;
  notice.setAttribute('role', 'status');
  const editStrip = document.createElement('div');
  editStrip.id = 'workspace-edit-strip'; editStrip.hidden = true;
  const deleteDrawing = document.createElement('button');
  deleteDrawing.type = 'button'; deleteDrawing.id = 'workspace-delete-drawing'; deleteDrawing.textContent = 'Удалить';
  deleteDrawing.onclick = () => {
    const id = workspace.active;
    if (id !== 'a') mounted.get(id)?.deleteSelected();
  };
  const finishEdit = document.createElement('button');
  finishEdit.type = 'button'; finishEdit.id = 'workspace-finish-edit'; finishEdit.textContent = 'Готово';
  finishEdit.onclick = () => {
    const id = workspace.active;
    if (id !== 'a') mounted.get(id)?.finishDrawing();
  };
  const editText = document.createElement('button');
  editText.type='button'; editText.id='workspace-edit-text'; editText.textContent='Текст'; editText.hidden=true;
  editText.onclick=()=>{const id=workspace.active;if(id!=='a')mounted.get(id)?.editSelectedText();};
  const editStyle=document.createElement('button');
  editStyle.type='button';editStyle.id='workspace-edit-style';editStyle.textContent='Стиль';editStyle.hidden=true;
  editStyle.onclick=()=>{const id=workspace.active;if(id!=='a')mounted.get(id)?.editSelectedStyle();};
  const editFinance=document.createElement('button');
  editFinance.type='button';editFinance.id='workspace-edit-finance';editFinance.hidden=true;editFinance.textContent='Позиция';
  editFinance.onclick=()=>{const id=workspace.active;if(id!=='a')mounted.get(id)?.openSelectedFinance();};
  editStrip.append(deleteDrawing, editText, editStyle, editFinance, finishEdit);
  const noticeRow = document.createElement('div'); noticeRow.id = 'workspace-notice-row'; noticeRow.hidden = true;
  noticeRow.append(notice, editStrip);
  toolbar.before(noticeRow);
  const currentTicker = $('current-ticker');
  const currentFrame = $('current-timeframe');
  function syncPrimaryLabel() {
    primaryLabel.textContent = 'A · ' + currentTicker.textContent + ' · ' + currentFrame.textContent;
    primaryLabel.setAttribute('aria-label', 'Выбрать основной график ' + primaryLabel.textContent);
  }
  const primaryObserver = new MutationObserver(syncPrimaryLabel);
  primaryObserver.observe(currentTicker, { childList: true, characterData: true, subtree: true });
  primaryObserver.observe(currentFrame, { childList: true, characterData: true, subtree: true });
  syncPrimaryLabel();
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
  const source = createPaneMarketSource();
  const mounted = new Map<AuxiliaryId, ReturnType<typeof mountAuxiliary>>();

  function syncActive() {
    const active = workspace.active;
    const auxiliary = active !== 'a';
    host.dataset.active = active;
    board.dataset.workspaceActive = active;
    primaryHead.hidden = workspace.layout === 'single';
    primaryArea.dataset.active = String(active === 'a');
    primaryLabel.setAttribute('aria-pressed', String(active === 'a'));
    for (const id of auxiliaryIds) mounted.get(id)?.setActive(id === active);
    primaryToolbar.hidden = auxiliary;
    primaryType.hidden = auxiliary;
    for (const button of primaryOnly) button.hidden = auxiliary;
    auxToolbar.hidden = !auxiliary;
    auxType.hidden = !auxiliary;
    auxDrawing.hidden = !auxiliary;
    notice.hidden = !auxiliary;
    noticeRow.hidden = !auxiliary;
    if (!auxiliary) editStrip.hidden = true;
    if (auxiliary) {
      auxPositions.disabled=!mounted.get(active)?.canOpenPositions();
      const settings = workspace.panes[active];
      auxTicker.textContent = active.toUpperCase() + ' · ' + settings.ticker;
      auxFrame.textContent = settings.timeframe;
      auxType.title = 'Тип графика ' + active.toUpperCase() + ' · ' + modeLabels[basicMode(settings.mode)];
      notice.textContent = 'График ' + active.toUpperCase() + ' · ' + (mounted.get(active)?.drawingHint() ?? 'Рисование доступно; индикаторы пока на A');
    }
  }
  function chooseActive(id: PaneId) {
    if (id !== 'a' && !mounted.has(id)) return;
    const next = activatePane(workspace, id);
    if (next === workspace) return;
    if (id !== 'a') owner.endPrimaryDrawing();
    workspace = next;
    syncActive();
  }
  primaryLabel.onclick = () => chooseActive('a');
  // Activate after the gesture, not before the canvas handles its movement.
  function activateFromTarget(event: Event) {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const pane = target.closest<HTMLElement>('.workspace-pane[data-pane]');
    if (pane && (pane.dataset.pane === 'b' || pane.dataset.pane === 'c')) chooseActive(pane.dataset.pane);
    else if (primaryArea.contains(target)) chooseActive('a');
  }
  host.addEventListener('pointerup', activateFromTarget, true);
  host.addEventListener('click', activateFromTarget, true);
  function editActive(field: HTMLSelectElement) {
    const id = workspace.active;
    if (id !== 'a') edit(id, field);
  }
  auxTicker.onclick = () => editActive(ticker);
  auxFrame.onclick = () => editActive(timeframe);
  auxType.onclick = () => editActive(mode);
  toolbar.addEventListener('click', event => {
    if (workspace.active === 'a' || !(event.target instanceof Element)) return;
    if (event.target.closest('#workspace-primary-controls, #chart-type-button, #drawing-toggle, #indicators-toggle, #alerts-toggle')) {
      event.preventDefault(); event.stopImmediatePropagation();
    }
  }, true);

  function edit(id: AuxiliaryId, field?: HTMLSelectElement) {
    if (!mounted.has(id)) return;
    chooseActive(id);
    editing = id;
    const settings = workspace.panes[id];
    $('workspace-pane-title').textContent = 'График ' + id.toUpperCase();
    ticker.value = settings.ticker; timeframe.value = settings.timeframe; mode.value = basicMode(settings.mode);
    paneDialog.showModal();
    field?.focus();
  }
  paneDialog.addEventListener('close', () => { if (!paneDialog.open) editing = undefined; });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const id = editing;
    if (!id || !mounted.has(id)) { paneDialog.close(); return; }
    const next = updatePane(workspace, id, { ticker: ticker.value as PaneSettings['ticker'],
      timeframe: timeframe.value as PaneSettings['timeframe'], mode: mode.value as BasicChartMode });
    workspace = next;
    mounted.get(id)!.apply(workspace.panes[id]);
    syncActive();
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
    let active = false, saving = false, disposed = false;
    let tool: AuxiliaryTool | undefined;
    let editingDrawing = false;
    let selectedDrawing: Drawing | undefined;
    let anchors: DrawingPoint[] = [];
    let message: string | undefined;
    let captureSelection: CaptureSelection | undefined;
    let captured: CandleCapture | undefined;
    function drawingHint() {
      if(captureSelection) return message ?? (captureSelection.tool==='capture-three'?'Коснитесь центральной свечи':captureSelection.firstTime===undefined?'Коснитесь первой свечи':'Коснитесь последней свечи');
      if(captured) return message ?? ('OHLC · свечей: '+captured.bars.length);
      return tool ? steps[tool][tool === 'path' ? 0 : anchors.length] : message ?? (editingDrawing ? (selectedDrawing ? (isPortfolioLine(selectedDrawing)?(isEditablePortfolioLine(selectedDrawing)?'Финансовая линия · перетащите опорную точку или откройте запись':'Финансовая линия · откройте запись'):selectedDrawing.locked ? 'Рисунок заблокирован' : 'Перетащите рисунок') : 'Выберите рисунок') : undefined);
    }
    function updateDrawingHint() {
      if (!active) return;
      notice.textContent = 'График ' + id.toUpperCase() + ' · ' + (drawingHint() ?? 'Рисование доступно; индикаторы пока на A');
      auxDrawing.setAttribute('aria-pressed', String(!!tool || editingDrawing || !!captureSelection));
      editStrip.hidden = !editingDrawing && tool !== 'path' && !captureSelection && !captured;
      const financial=!!selectedDrawing&&isPortfolioLine(selectedDrawing);
      deleteDrawing.hidden = !editingDrawing||financial;
      deleteDrawing.disabled = !selectedDrawing || !canSelectAuxiliaryDrawing(selectedDrawing) || selectedDrawing.locked || saving;
      const promotable=!!selectedDrawing&&isPromotableLine(selectedDrawing);
      editFinance.hidden=!editingDrawing||(!financial&&!promotable);
      editFinance.disabled=saving;
      editFinance.textContent=promotable?'Связать с позицией':selectedDrawing?.type==='info-line'&&selectedDrawing.positionLink?.role==='closed_slice'?'Журнал':'Позиция';
      editText.hidden = !editingDrawing || !selectedDrawing || selectedDrawing.locked || !isAnnotation(selectedDrawing.type);
      editStyle.hidden = !editingDrawing||financial;
      editStyle.disabled = !selectedDrawing || !canSelectAuxiliaryDrawing(selectedDrawing) || saving;
      finishEdit.textContent = tool === 'path' ? 'Завершить' : captured ? 'Убрать' : captureSelection ? 'Отмена' : 'Готово';
      finishEdit.disabled = tool === 'path' && anchors.length < 2;
    }
    function cancelDrawing(): boolean {
      const wasDrawing = !!tool || editingDrawing || !!captureSelection;
      tool = undefined; anchors = []; message = undefined;
      captureSelection = undefined; captured = undefined;
      delete pane.dataset.captureCount;
      view.setCapturePicking(false); view.setCapture();
      editingDrawing = false; selectedDrawing = undefined;
      closeNote(id);
      drawingSettings.close(id);
      view.setDrawingEditing();
      view.setDrawingStroke();
      view.setDrawingPlacement(false);
      view.setDrawingAnchors([]);
      updateDrawingHint();
      return wasDrawing;
    }
    function canDraw() { return active && !saving && !isHidden('drawings') && !!view.state()?.renderedBars; }
    function beginCapture(kind: CaptureTool) {
      if (!canDraw()) return;
      cancelDrawing();
      captureSelection = {tool:kind};
      view.setCapturePicking(true); view.setDrawingPlacement(true);
      updateDrawingHint();
    }
    function capturePoint(point: DrawingPoint) {
      if (!captureSelection || lastState.phase === 'idle' || !lastState.snapshot) return;
      const {ticker,timeframe,candles}=lastState.snapshot;
      const result=selectCapture(captureSelection,candles,ticker,timeframe,point.time);
      if(result.kind==='pending') {
        captureSelection=result.selection;message=undefined;view.setDrawingAnchors([result.anchor]);
      } else if(result.kind==='invalid') {
        captureSelection=result.selection;message=result.message;
        if(captureSelection.firstTime===undefined)view.setDrawingAnchors([]);
      } else {
        captured=result.snapshot;captureSelection=undefined;message=undefined;
        view.setDrawingAnchors([]);view.setCapturePicking(false);view.setDrawingPlacement(false);
        view.setCapture(captured);pane.dataset.captureCount=String(captured.bars.length);
      }
      updateDrawingHint();
    }
    function beginDrawing(value: AuxiliaryTool) {
      if (!canDraw()) return;
      cancelDrawing();
      tool = value;
      if (value === 'brush') view.setDrawingStroke(points => {
        if (tool === 'brush') saveCreation('brush', points);
      });
      view.setDrawingPlacement(true);
      updateDrawingHint();
    }
    function beginEdit() {
      if (!canDraw()) return;
      cancelDrawing();
      editingDrawing = true;
      view.setDrawingEditing(line => {
        if (!editingDrawing || !active || saving) return;
        selectedDrawing = line; message = undefined; updateDrawingHint();
      }, (expected, moved,handle) => {
        if (!editingDrawing||!active||saving)return;
        if(isPortfolioLine(expected)){
          if(isEditablePortfolioLine(expected)&&(handle===0||handle===1))moveFinancial(expected,handle,moved.points[handle]);
        }else applyEdit({kind:'move', expected, points:moved.points});
      });
      view.setDrawingPlacement(true);
      updateDrawingHint();
    }
    function moveFinancial(expected:Drawing,handle:0|1,point:DrawingPoint){
      const context=positionMarket();
      if(!context||!canDraw())return;
      const ticker=context.instrument.ticker;
      cancelDrawing();saving=true;message='Сохранение…';updateDrawingHint();
      void positions.moveFinancialAnchor(ticker,expected,handle,point).then(saved=>{
        if(!disposed)message=saved?'Изменение сохранено':'Финансовое изменение отклонено или ожидает синхронизации. Проверьте позицию.';
      }).catch(()=>{if(!disposed)message='Ошибка сохранения финансовой линии';}).finally(()=>{
        saving=false;if(!disposed)updateDrawingHint();
      });
    }
    function applyEdit(command: AuxiliaryEditCommand) {
      if (!canDraw() || lastState.phase === 'idle') return;
      const ticker = lastState.market.ticker;
      cancelDrawing();
      saving = true; message = 'Сохранение…'; updateDrawingHint();
      void owner.editAuxiliaryDrawing(ticker, command).then(saved => {
        if (!disposed) message = saved ? 'Изменение сохранено' : 'Действие недоступно или не сохранено';
      }).catch(() => { if (!disposed) message = 'Ошибка сохранения рисунка'; }).finally(() => {
        saving = false; if (!disposed) updateDrawingHint();
      });
    }
    function deleteSelected() {
      if (editingDrawing && selectedDrawing && canSelectAuxiliaryDrawing(selectedDrawing) && !selectedDrawing.locked) applyEdit({kind:'delete',expected:selectedDrawing});
    }
    function finishDrawing() {
      if (tool === 'path') {
        if (anchors.length >= 2) saveCreation(tool, anchors);
      } else cancelDrawing();
    }
    function editSelectedStyle() {
      const line=selectedDrawing;
      if(!editingDrawing||!line||!canSelectAuxiliaryDrawing(line)||!canDraw()||lastState.phase==='idle')return;
      const ticker=lastState.market.ticker,frame=lastState.market.timeframe;
      const valid=()=>editingDrawing&&selectedDrawing===line&&canDraw()&&lastState.phase!=='idle'
        &&lastState.market.ticker===ticker&&lastState.market.timeframe===frame;
      drawingSettings.open({pane:id,line,valid,commit:command=>{if(valid())applyEdit(command);},
        points:points=>{
          if(!valid()||line.type==='brush')return undefined;
          const kind=line.type as AuxiliaryTool;
          const prepared=points.map(point=>view.prepareDrawingAnchor(kind,point));
          if(prepared.some(point=>!point))return undefined;
          const result=prepared as DrawingPoint[];
          return view.validDrawingPoints(kind,result)?result:undefined;
        }});
    }
    function editSelectedText() {
      const line=selectedDrawing;
      if (!editingDrawing || !line || line.locked || !('text' in line) || !canDraw()) return;
      openNote(id, auxiliaryTools[line.type], line.text, text => {
        if (editingDrawing && selectedDrawing === line) applyEdit({kind:'text',expected:line,text});
      });
    }
    function saveCreation(selectedTool: AuxiliaryTool, next: readonly DrawingPoint[], text?: string) {
      if (!canDraw() || lastState.phase === 'idle' || tool !== selectedTool) return;
      const ticker = lastState.market.ticker;
      cancelDrawing();
      saving = true; message = 'Сохранение…'; updateDrawingHint();
      void owner.createAuxiliaryDrawing(ticker, { tool: selectedTool, points: next, text }).then(saved => {
        if (!disposed) message = saved ? 'Рисунок сохранён' : 'Не подтверждено сохранение рисунка';
      }).catch(() => { if (!disposed) message = 'Ошибка сохранения рисунка'; }).finally(() => {
        saving = false; if (!disposed) updateDrawingHint();
      });
    }
    view.onDrawingPoint(point => {
      if (!active || !canDraw() || lastState.phase === 'idle') return;
      if(captureSelection){capturePoint(point);return;}
      if(!tool)return;
      const selectedTool = tool;
      if (selectedTool === 'brush' || noteDialog.open) return;
      const anchor = view.prepareDrawingAnchor(selectedTool, point);
      if (!anchor) return;
      const next = [...anchors, anchor];
      if (!view.validDrawingPoints(selectedTool, next)) return;
      if (selectedTool === 'path') {
        if (next.length <= maxAuxiliaryStrokePoints) {
          anchors = next; view.setDrawingAnchors(anchors); updateDrawingHint();
        }
        return;
      }
      if (next.length < auxiliaryPointCount(selectedTool)) {
        anchors = next; view.setDrawingAnchors(anchors); updateDrawingHint(); return;
      }
      if (isAnnotation(selectedTool) && selectedTool !== 'price-note') {
        openNote(id, auxiliaryTools[selectedTool], '', text => saveCreation(selectedTool, next, text));
      } else saveCreation(selectedTool, next);
    });
    let lastState: PaneMarketState = { phase: 'idle' };
    function positionMarket(){
      if(disposed||!active||lastState.phase!=='ready')return undefined;
      const snapshot=lastState.snapshot, last=snapshot?.candles.at(-1);
      if(!snapshot||snapshot.ticker!==lastState.market.ticker||snapshot.timeframe!==lastState.market.timeframe||
        !last||!Number.isFinite(last.close)||last.close<=0||!Number.isFinite(last.time))return undefined;
      const instrument=findInstrument(snapshot.ticker);
      return instrument?{instrument,quote:{price:last.close,time:last.time}}:undefined;
    }
    function canOpenPositions(){return !!positionMarket();}
    function openSelectedFinance(){
      const line=selectedDrawing,context=positionMarket();
      if(!editingDrawing||!line||!context||saving)return;
      const opened=isPortfolioLine(line)?positions.openForDrawing(context.instrument,context.quote,line)
        :isPromotableLine(line)?positions.openForDataLine(context.instrument,context.quote,line):false;
      if(opened)cancelDrawing();
      else{message='Запись недоступна или изменилась. Выберите линию заново.';updateDrawingHint();}
    }
    function openPositions(){
      const context=positionMarket();
      if(!context)return;
      cancelDrawing();
      positions.openForMarket(context.instrument,context.quote);
    }
    function renderStatus() {
      if (lastState.phase === 'idle') return;
      const state = lastState;
      status.dataset.error = String(state.phase === 'error');
      refresh.disabled = state.phase === 'loading';
      const stamp = state.snapshot ? formatDisplayTime(Date.parse(state.snapshot.updatedAt) / 1000) : '';
      status.textContent = state.phase === 'loading' ? (stamp ? 'Обновление · ' + stamp : 'Загрузка…')
        : state.phase === 'error' ? (stamp ? 'Ошибка обновления · ' + stamp : state.error ?? 'Нет данных')
        : 'Данные · ' + stamp;
      status.hidden = false;
    }
    const market = createPaneMarketController(source, state => {
      if (state.phase === 'idle') return;
      lastState = state;
      pane.dataset.phase = state.phase;
      pane.dataset.ticker = state.market.ticker; pane.dataset.timeframe = state.market.timeframe;
      pane.dataset.bars = String(state.snapshot?.candles.length ?? 0);
      pane.dataset.lastCandle = String(state.snapshot?.candles.at(-1)?.time ?? '');
      pane.dataset.nextPage = String(state.snapshot?.nextPage ?? 0);
      if (state.snapshot && state.snapshot !== rendered) {
        view.setSnapshot(state.snapshot); rendered = state.snapshot;
      } else if (!state.snapshot && rendered) {
        view.setSnapshot({ ...state.market, dataVersion: 0, candles: [] }); rendered = undefined;
      }
      if(captured && state.snapshot) {
        message=captureMatches(captured,state.snapshot.candles)?undefined:'Данные изменились: повторите захват';
        updateDrawingHint();
      }
      renderStatus();
      if(active)auxPositions.disabled=!canOpenPositions();
    });
    view.onNearStart(() => { if (!document.hidden) void market.loadEarlier(); });
    const unsubscribe = onDisplayTimezoneChange(renderStatus);
    let rapid = false;
    const poller = createMarketPoller(() => { /* Controller has already published the error. */ });
    const pollTask = async (signal: AbortSignal) => {
      if (market.state().phase === 'loading') return;
      await market.refresh(signal, rapid);
      const state = market.state();
      if (state.phase === 'error') throw Error(state.error ?? 'Не удалось обновить свечи');
    };
    const unsubscribeRapid = subscribeMarketRapid(value => {
      rapid = value;
      poller.setRapid(value);
      if (value) poller.checkNow();
    });
    function pause() { poller.suspend(); market.pause(); }
    function resume() { poller.resume(); }
    function onVisibility() { if (document.hidden) pause(); else resume(); }
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', pause);
    window.addEventListener('pageshow', resume);
    refresh.onclick = () => { if (!document.hidden) void market.refresh(undefined, true); };
    function apply(settings: PaneSettings) {
      cancelDrawing();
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
    poller.setTask(pollTask);
    if (document.hidden) pause();
    return {
      apply, beginCapture, beginDrawing, beginEdit, applyEdit, deleteSelected, editSelectedText, editSelectedStyle, finishDrawing, cancelDrawing, canDraw, drawingHint,
      canOpenPositions,openPositions,openSelectedFinance,
      setActive(value: boolean) {
        if (active && !value) cancelDrawing();
        active = value;
        pane.dataset.active = String(value);
        settingsButton.setAttribute('aria-pressed', String(value));
        if (value) updateDrawingHint();
      },
      dispose() {
        disposed = true; cancelDrawing();
        unsubscribe(); unsubscribeRapid(); poller.dispose();
        document.removeEventListener('visibilitychange', onVisibility);
        window.removeEventListener('pagehide', pause);
        window.removeEventListener('pageshow', resume);
        market.dispose(); view.dispose(); pane.remove();
      },
    };
  }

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
    syncActive();
    open.setAttribute('aria-pressed', String(workspace.layout !== 'single'));
    for (const button of options.querySelectorAll<HTMLButtonElement>('[data-layout]'))
      button.setAttribute('aria-pressed', String(button.dataset.layout === workspace.layout));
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
  syncActive();
  open.disabled = false;
}
