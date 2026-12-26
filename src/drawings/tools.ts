import { appearanceEditor } from './appearance';
import type { Appearance } from './appearance';
import { installTemplatePanel } from './named-templates';
import { quickStyle } from './quick-style';
import { installLayerMenu } from './visibility';
import { installCatalog } from './catalog';
import { coordinateEditor } from './coordinates';
import { degrees } from './degree';
import { isWave } from './elliott';
import { isAnnotation } from './model';
import { fibonacciLevels, isFibonacci, parseLevels } from './fibonacci';
import type { FibonacciOptions } from './fibonacci';
import { installFibonacciEditor } from './fibonacci-editor';
import { captureTools, isCaptureTool } from './candle-capture';
import type { CaptureTool } from './candle-capture';
import { drawingTools, parseMagnetMode } from './model';
import type { BadgeAnchor, Drawing, DrawingTool, LineStyle, MagnetMode } from './model';
import type { PositionLineActionResult } from './position-line-actions';

interface Actions {
  coordinates(open: ReturnType<typeof coordinateEditor>): void;
  finishPath(): void;
  appearance(value: Appearance): void;
  degree(value: number): void;
  connectingLines(enabled: boolean): void;
  extension(start: boolean, end: boolean): void;
  edit(): void;
  done(): void;
  setMagnet(mode: MagnetMode): void;
  undo(): void;
  redo(): void;
  remove(): void;
  duplicate(): void;
  lock(): void;
  template(value:import('./named-templates').Settings):void;
  style(value: Partial<LineStyle>): void;
  choose(tool: DrawingTool | CaptureTool): void;
  editNote(): void;
  label(text: string): void;
  levels(values: number[]): void;
  fibonacci(value: FibonacciOptions): void;
  badgeAnchor(value: BadgeAnchor): void;
  badgeVertical(value: 'above' | 'on' | 'below'): void;
  badgeHorizontal(value: BadgeAnchor): void;
  positionLink(value?: { direction: 'long' | 'short'; lots: number; entryFeeAllocated: number; pointValue: number; brokerPct: number; exchangeRubPerUnit: number; autoFollow: boolean; followOffsetBars: number }): Promise<PositionLineActionResult>;
  partialClose(closeLots: number, exitPrice: number): Promise<PositionLineActionResult>;
}

interface ToolState {
  placing: boolean;
  anchorCount: number;
  available: boolean;
  saveFailed?: boolean;
  magnet: MagnetMode;
  enabled: boolean;
  undo: boolean;
  redo: boolean;
  selected?: Drawing;
  tool: DrawingTool | CaptureTool;
  hint: string;
}

function activate(button: HTMLButtonElement, action: () => void): void {
  let touch: PointerEvent | undefined;
  let handledAt = -Infinity;
  let suppressClick = false;
  button.addEventListener('pointerdown', event => {
    if (event.pointerType !== 'touch') {
      // Новое физическое нажатие мышью/пером — отдельный жест, даже сразу после касания.
      touch = undefined;
      handledAt = -Infinity;
      suppressClick = false;
      return;
    }
    touch = event;
    suppressClick = false;
  });
  button.addEventListener('pointerup', event => {
    if (!touch || touch.pointerId !== event.pointerId) return;
    const movement = Math.hypot(event.clientX - touch.clientX, event.clientY - touch.clientY);
    touch = undefined;
    if (button.disabled || movement > 10) return;
    handledAt = performance.now();
    suppressClick = true;
    action();
  });
  button.addEventListener('touchend', event => {
    // После открытия диалога браузер может отправить синтетический клик уже его кнопке.
    if (suppressClick) event.preventDefault();
    suppressClick = false;
  }, { passive: false });
  button.addEventListener('pointercancel', () => {
    touch = undefined;
    suppressClick = false;
  });
  button.addEventListener('click', event => {
    if (event.detail && performance.now() - handledAt < 700) return;
    action();
  });
}

export function installDrawingTools(actions: Actions) {
  const get = <T extends HTMLElement = HTMLButtonElement>(id: string) => document.getElementById(id)! as T;
  const toolButton = get('drawing-toggle');
  const hud = get<HTMLElement>('drawing-hud');
  const hint = get<HTMLElement>('drawing-hint');
  const undo = get('drawing-undo');
  const redo = get('drawing-redo');
  const menu = get('drawing-menu');
  const magnetOptions = get<HTMLFieldSetElement>('drawing-magnet').querySelectorAll('input');
  const picker = get<HTMLDialogElement>('drawing-picker');
  const coordinates = coordinateEditor();
  const lineActions = get<HTMLElement>('drawing-line-actions');
  const dialog = get<HTMLDialogElement>('drawing-style');
  const color = get<HTMLInputElement>('drawing-color');
  const width = get<HTMLSelectElement>('drawing-width');
  const dash = get<HTMLSelectElement>('drawing-dash');
  const remove = get('drawing-delete');
  const duplicate = get('drawing-duplicate');
  const lock = get('drawing-lock');
  const editNote = get('drawing-edit-note');
  const settingsStatus = get<HTMLElement>('drawing-settings-status');
  const label = get<HTMLInputElement>('drawing-label');
  const labelSave = get('drawing-label-save');
  const fibonacci = get<HTMLElement>('drawing-fibonacci');
  const levels = get<HTMLTextAreaElement>('drawing-levels');
  const levelsError = get<HTMLElement>('drawing-levels-error');
  const levelsSave = get('drawing-levels-save');
  const levelsDefault = get('drawing-levels-default');
  const renderFibonacci = installFibonacciEditor(actions.fibonacci);
  const dataLineOptions = get<HTMLElement>('data-line-options');
  const badgeAnchor = get<HTMLSelectElement>('data-line-badge-anchor');
  const badgeVertical = get<HTMLSelectElement>('data-line-badge-vertical');
  const badgeHorizontal = get<HTMLSelectElement>('data-line-badge-horizontal');
  const positionDirection = get<HTMLSelectElement>('drawing-position-direction');
  const positionLots = get<HTMLInputElement>('drawing-position-lots');
  const positionEntryFee = get<HTMLInputElement>('drawing-position-entry-fee');
  const positionPointValue = get<HTMLInputElement>('drawing-position-point-value');
  const positionBrokerFee = get<HTMLInputElement>('drawing-position-broker-fee');
  const positionExchangeFee = get<HTMLInputElement>('drawing-position-exchange-fee');
  const positionAutoFollow = get<HTMLInputElement>('drawing-position-auto-follow');
  const positionOffset = get<HTMLInputElement>('drawing-position-follow-offset');
  const positionCloseLots = get<HTMLInputElement>('drawing-position-close-lots');
  const positionExitPrice = get<HTMLInputElement>('drawing-position-exit-price');
  const lineActionMessage = (result: PositionLineActionResult, saved: string): string => result === 'saved' ? saved
    : result === 'saved_pending_projection' ? 'Финансовая запись сохранена; визуальная линия ожидает синхронизации.'
      : result === 'fee_mismatch' ? 'Комиссия остатка не совпадает с расчётом; проверьте объём и настройки комиссии.'
        : 'Финансовую запись не удалось сохранить.';
  let selectedDrawing: Drawing | undefined;
  let positionDraftFor: string | undefined;
  let positionDraftDirty = false;
  let positionDraftRevision = 0;
  const positionDraftIdentity = (line: Drawing) => line.type === 'info-line' && line.positionLink?.projectionOwner === 'portfolio'
    ? `position:${line.positionLink.positionId}` : `drawing:${line.id}`;
  const positionDraftFields = [positionDirection, positionLots, positionEntryFee, positionPointValue,
    positionBrokerFee, positionExchangeFee, positionAutoFollow, positionOffset, positionCloseLots, positionExitPrice];
  for (const field of positionDraftFields) field.addEventListener(field instanceof HTMLInputElement && field.type === 'checkbox' ? 'change' : 'input', () => {
    positionDraftDirty = true;
    positionDraftRevision++;
  });
  const note = get<HTMLDialogElement>('drawing-note');
  const form = get<HTMLFormElement>('drawing-note-form');
  const textarea = get<HTMLTextAreaElement>('drawing-note-text');
  const noteSave = get('drawing-note-save');
  let onNoteSave: ((text: string) => void) | undefined;
  const showAppearance = appearanceEditor(actions.appearance);
  const updateQuickStyle = quickStyle(actions.style,actions.template);
  const resetTemplates = installTemplatePanel(get('drawing-presets'), () => selectedDrawing,
    actions.template, line => renderFibonacci.forTemplate(line,levels.value));
  installLayerMenu();
  const extendStart = get<HTMLInputElement>('extend-start'), extendEnd = get<HTMLInputElement>('extend-end');
  extendStart.onchange = extendEnd.onchange = () => actions.extension(extendStart.checked, extendEnd.checked);
  const markTool = installCatalog(tool => {
    picker.close();
    actions.choose(tool);
  });
  const degreeDialog = get<HTMLDialogElement>('degree-dialog');
  const degreeButtons = [...degrees, 'Исходная разметка'].map((name, index) => {
    const option = document.createElement('button');
    option.textContent = name;
    option.onclick = () => { actions.degree(index === degrees.length ? -1 : index); degreeDialog.close(); };
    get('wave-degree').append(option);
    return option;
  });
  activate(get('degree-field'), () => degreeDialog.showModal());
  const waveLines = get<HTMLInputElement>('wave-lines');
  waveLines.addEventListener('change', () => actions.connectingLines(waveLines.checked));
  badgeAnchor.addEventListener('change', () => actions.badgeAnchor(badgeAnchor.value as BadgeAnchor));
  badgeVertical.addEventListener('change', () => actions.badgeVertical(badgeVertical.value as 'above' | 'on' | 'below'));
  badgeHorizontal.addEventListener('change', () => actions.badgeHorizontal(badgeHorizontal.value as BadgeAnchor));
  activate(get('position-link-save'), async () => {
    const value = { direction: positionDirection.value as 'long' | 'short', lots: Number(positionLots.value),
      entryFeeAllocated: Number(positionEntryFee.value), pointValue: Number(positionPointValue.value),
      brokerPct: Number(positionBrokerFee.value), exchangeRubPerUnit: Number(positionExchangeFee.value),
      autoFollow: positionAutoFollow.checked, followOffsetBars: Number(positionOffset.value) };
    if (!Number.isInteger(value.lots) || value.lots < 0 || !Number.isFinite(value.entryFeeAllocated) || value.entryFeeAllocated < 0
      || !Number.isFinite(value.pointValue) || value.pointValue <= 0 || !Number.isFinite(value.brokerPct) || value.brokerPct < 0 || value.brokerPct >= 100
      || !Number.isFinite(value.exchangeRubPerUnit) || value.exchangeRubPerUnit < 0
      || !Number.isSafeInteger(value.followOffsetBars) || value.followOffsetBars < 0) {
      settingsStatus.textContent = 'Проверьте объём, стоимость пункта, комиссии и смещение.';
      return;
    }
    const button = get<HTMLButtonElement>('position-link-save'); button.disabled = true;
    const submittedRevision = positionDraftRevision;
    try {
      const result = await actions.positionLink(value);
      settingsStatus.textContent = lineActionMessage(result, 'Позиция сохранена и связана с линией');
      if (result === 'saved' && positionDraftRevision === submittedRevision) {
        positionDraftDirty = false; positionDraftFor = undefined;
      }
    }
    finally { button.disabled = false; }
  });
  activate(get('position-close-action'), async () => {
    const lots = Number(positionCloseLots.value), price = Number(positionExitPrice.value);
    if (!Number.isInteger(lots) || lots <= 0 || !Number.isFinite(price) || price < 0) {
      settingsStatus.textContent = 'Укажите целый объём и цену закрытия.';
      return;
    }
    const button = get<HTMLButtonElement>('position-close-action'); button.disabled = true;
    const submittedRevision = positionDraftRevision;
    try {
      const result = await actions.partialClose(lots, price);
      settingsStatus.textContent = lineActionMessage(result, 'Закрытие записано в журнал');
      if (result === 'saved' && positionDraftRevision === submittedRevision) {
        positionDraftDirty = false; positionDraftFor = undefined;
        const remaining = Number(positionCloseLots.max);
        positionCloseLots.value = remaining > 0 ? String(Math.min(1, remaining)) : '';
      }
    }
    finally { button.disabled = false; }
  });
  activate(get('position-link-remove'), () => {
    void actions.positionLink().then(result => { settingsStatus.textContent = lineActionMessage(result, 'Связь обновлена'); });
  });
  activate(get('position-form-cancel'), () => {
    positionDraftRevision++;
    positionDraftDirty = false;
    positionDraftFor = undefined;
    if (selectedDrawing) renderPositionFields(selectedDrawing);
  });
  for (const id of ['edit-coordinates', 'place-coordinates']) {
    activate(get(id), () => actions.coordinates(coordinates));
  }

  function renderPositionFields(line: Drawing): void {
    const position = line.type === 'info-line' ? line.positionLink : undefined;
    // Keep the permitted close quantity current even while preserving the user's draft.
    positionCloseLots.max = String(position?.lots ?? 0);
    if (dialog.open && positionDraftDirty) return;
    const identity = positionDraftIdentity(line);
    if (positionDraftFor !== identity || !positionDraftDirty) {
      positionDraftFor = identity;
      positionDirection.value = position?.direction ?? 'long';
      positionLots.value = String(position?.initialLots ?? position?.lots ?? '');
      positionEntryFee.value = String(position?.entryFeeAllocated ?? 0);
      positionPointValue.value = String(position?.pointValue ?? '');
      positionBrokerFee.value = String(position?.feeConfig?.brokerPct ?? 0);
      positionExchangeFee.value = String(position?.feeConfig?.exchangeRubPerUnit ?? 0);
      positionAutoFollow.checked = !!position?.autoFollow;
      positionOffset.value = String(position?.followOffsetBars ?? 0);
      positionCloseLots.value = position?.lots ? String(Math.min(1, position.lots)) : '';
      positionExitPrice.value = String(line.type === 'info-line' ? line.points[1]?.price ?? '' : '');
    }
  }
  activate(get('finish-path'), actions.finishPath);

  activate(get('drawing-done'), actions.done);
  activate(get('drawing-edit-mode'), () => {
    const event = new CustomEvent('drawing-edit-request', { bubbles: true, cancelable: true });
    if (!get('drawing-edit-mode').dispatchEvent(event)) return;
    picker.close();
    actions.edit();
  });
  for (const option of magnetOptions) {
    option.addEventListener('change', () => actions.setMagnet(parseMagnetMode(option.value)));
  }
  activate(undo, actions.undo);
  activate(redo, actions.redo);
  activate(menu, () => {
    if (dialog.open || !selectedDrawing) return;
    if (positionDraftFor !== positionDraftIdentity(selectedDrawing)) {
      positionDraftDirty = false;
      positionDraftFor = undefined;
      renderPositionFields(selectedDrawing);
    }
    settingsStatus.textContent = '';
    resetTemplates();
    dialog.showModal();
    dialog.querySelector('.drawing-style-fields')!.scrollTop = 0;
  });
  activate(toolButton, () => {
    if (!picker.open) picker.showModal();
    picker.querySelector('#drawing-groups [aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });
  activate(get('drawing-close'), () => dialog.close());
  activate(remove, actions.remove);
  activate(duplicate, actions.duplicate);
  activate(lock, actions.lock);
  activate(editNote, () => {
    dialog.close();
    actions.editNote();
  });
  activate(get('drawing-settings-done'), () => dialog.close());
  label.addEventListener('input', () => { settingsStatus.textContent = ''; });
  levels.addEventListener('input', () => { settingsStatus.textContent = ''; levelsError.textContent = ''; });
  activate(labelSave, () => {
    actions.label(label.value.trim());
    settingsStatus.textContent = 'Подпись применена';
  });
  activate(levelsSave, () => {
    const values = parseLevels(levels.value);
    if (!values) {
      settingsStatus.textContent = '';
      levelsError.textContent = 'Укажите от 1 до 100 чисел, по одному в строке.';
      return;
    }
    levelsError.textContent = '';
    actions.levels(values);
    levels.value = values.join('\n');
    settingsStatus.textContent = 'Уровни применены';
  });
  activate(levelsDefault, () => {
    if (!selectedDrawing) return;
    const values = [...fibonacciLevels({ ...selectedDrawing, levels: undefined })];
    actions.levels(values);
    levels.value = values.join('\n');
    levelsError.textContent = '';
    settingsStatus.textContent = 'Стандартные уровни восстановлены';
  });
  activate(get('drawing-note-cancel'), () => note.close());
  textarea.addEventListener('input', () => { noteSave.disabled = !textarea.value.trim(); });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const text = textarea.value.trim();
    if (!text || !note.open) return;
    const save = onNoteSave;
    onNoteSave = undefined;
    note.close();
    save?.(text);
  });
  color.addEventListener('change', () => actions.style({ color: color.value }));
  width.addEventListener('change', () => actions.style({ width: Number(width.value) }));
  dash.addEventListener('change', () => actions.style({ dash: dash.value as LineStyle['dash'] }));

  return {
    note(text: string, save: (value: string) => void): void {
      if (note.open) return;
      onNoteSave = save;
      textarea.value = text;
      noteSave.disabled = !text;
      note.showModal();
    },
    closeNote(): void {
      onNoteSave = undefined;
      if (note.open) note.close();
    },
    positionStatus(message: string): void { settingsStatus.textContent = message; },
    render(state: ToolState): void {
      toolButton.disabled = !state.available;
      toolButton.toggleAttribute('data-active', state.enabled);
      toolButton.title = state.enabled ? ({ ...drawingTools, ...captureTools })[state.tool] : 'Инструменты рисования';
      for (const option of magnetOptions) option.checked = option.value === state.magnet;
      hud.hidden = !state.enabled;
      hint.textContent = state.hint;
      markTool(state.tool);
      if (!note.open) get('drawing-note-title').textContent = ({ ...drawingTools, ...captureTools })[state.selected?.type ?? state.tool];
      get('place-coordinates').hidden = !state.placing || ['path', 'brush'].includes(state.tool) || isCaptureTool(state.tool) || isAnnotation(state.tool);
      get('finish-path').hidden = !state.placing || state.tool !== 'path' || state.anchorCount < 2;
      undo.disabled = !state.undo;
      redo.disabled = !state.redo;
      const line = state.selected;
      updateQuickStyle(line);
      menu.disabled = !line;
      lineActions.hidden = !state.enabled || !line;
      if (!state.available && picker.open && (!picker.dataset.pane || picker.dataset.pane === 'a')) picker.close();
      if (!state.enabled || !line) {
        if (dialog.open && !positionDraftDirty) dialog.close();
        if (!positionDraftDirty) selectedDrawing = undefined;
        renderFibonacci(undefined);
        return;
      }
      if (selectedDrawing?.id !== line.id || selectedDrawing.label !== line.label) {
        label.value = line.label ?? '';
      }
      if (selectedDrawing?.id !== line.id || selectedDrawing.levels !== line.levels) {
        levels.value = isFibonacci(line) ? fibonacciLevels(line).join('\n') : '';
        levelsError.textContent = '';
      }
      renderFibonacci(line);
      selectedDrawing = line;
      showAppearance(line);
      if (state.saveFailed) settingsStatus.textContent = 'Изменения применены, но не сохранены в браузере';
      fibonacci.hidden = !isFibonacci(line);
      dataLineOptions.hidden = line.type !== 'info-line';
      if (!(dialog.open && positionDraftDirty)
        && (positionDraftFor !== positionDraftIdentity(line) || !positionDraftDirty)) {
        badgeAnchor.value = line.type === 'info-line' ? line.badgeAnchor ?? 'center' : 'center';
        badgeVertical.value = line.type === 'info-line' ? line.badgeVertical ?? 'on' : 'on';
        badgeHorizontal.value = line.type === 'info-line' ? line.badgeHorizontal ?? 'center' : 'center';
      }
      renderPositionFields(line);
      const position = line.type === 'info-line' ? line.positionLink : undefined;
      positionCloseLots.closest('label')!.hidden = positionExitPrice.closest('label')!.hidden = !position || position.role !== 'active';
      get('position-close-action').hidden = !position || position.role !== 'active';
      get('position-link-remove').hidden = !position || position.role !== 'active';
      badgeAnchor.disabled = line.type !== 'info-line' || line.locked;
      positionDirection.disabled = positionLots.disabled = positionEntryFee.disabled = positionPointValue.disabled =
        positionBrokerFee.disabled = positionExchangeFee.disabled = positionAutoFollow.disabled = positionOffset.disabled = line.locked || (position?.role === 'closed_slice');
      get('position-link-save').hidden = line.type !== 'info-line' || position?.role === 'closed_slice';
      label.disabled = labelSave.disabled = levels.disabled = levelsSave.disabled = levelsDefault.disabled = line.locked;
      lock.textContent = line.locked ? 'Снять блок' : 'Блок';
      lock.title = line.locked ? 'Разблокировать' : 'Заблокировать';
      lock.setAttribute('aria-label', lock.title);
      lock.setAttribute('aria-pressed', String(line.locked));
      remove.disabled = width.disabled = dash.disabled = color.disabled = line.locked;
      get('drawing-style-title').textContent = drawingTools[line.type];
      get('edit-coordinates').hidden = line.type === 'brush';
      get('edit-coordinates').disabled = line.locked;
      get('drawing-extensions').hidden = line.type !== 'trend-line';
      extendStart.checked = !!line.extendStart;
      extendEnd.checked = !!line.extendEnd;
      extendStart.disabled = extendEnd.disabled = line.locked;
      get('degree-field').hidden = !isWave(line.type);
      get('wave-lines-field').hidden = !isWave(line.type);
      waveLines.checked = line.connectingLines !== false;
      waveLines.disabled = line.locked;
      get('degree-field').disabled = line.locked;
      get('degree-field').textContent = 'Степень · ' + (degrees[line.degree ?? -1] ?? 'Исходная');
      degreeButtons.forEach((button, i) => button.setAttribute('aria-pressed', String(i === (line.degree ?? degrees.length))));
      editNote.hidden = !isAnnotation(line.type);
      editNote.disabled = line.locked;
      color.value = line.style.color;
      width.value = String(line.style.width);
      dash.value = line.style.dash;
    },
  };
}
