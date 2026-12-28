import { defaultCoordinates } from './coordinates';
import { appendAuxiliaryDrawing, applyAuxiliaryEdit } from './auxiliary-commands';
import { matchesPromotableLine,matchesEditablePortfolioLine,financialEndEdit } from './financial-selection';
import type { AuxiliaryDrawingCommand, AuxiliaryEditCommand } from './auxiliary-commands';
import type { IChartApi, ISeriesApi } from 'lightweight-charts';
import type { MoexCandle } from '../data/moex';
import { instruments } from '../data/instruments';
import type { Instrument, Timeframe } from '../data/instruments';
import { readDrawings, readMagnetMode, readShowAverageEntryLine, saveDrawings, saveMagnetMode, saveShowAverageEntryLine } from '../storage/drawings';
import { timeToLogical } from './timeline';
import { installAlertEditor } from './alert-editor';
import { alertLevels, supportsAlert } from './alert-rules';
import { installDrawingAlerts } from './alerts';
import { createProjection } from './geometry';
import { mountHandleCrosshair } from './handle-crosshair';
import { isHidden, onLayerChange, revealDrawings } from './visibility';
import { installDrawingInput } from './input';
import { isAnnotation, createDrawing, editDocument, emptyDocument, stepHistory } from './model';
import { isJournalSliceVisible, reconcilePositionProjection } from './position-projection';
import { createKeyedSerialQueue } from './sync-queue';
import { createPositionLineActionBus } from './position-line-actions';
import type { PositionLineAction, PositionLineActionResult } from './position-line-actions';
import type { CoordinateApplyResult } from './coordinates';
import type { BadgeAnchor, Drawing, DrawingDocument, DrawingPoint, DrawingTool, PositionLink } from './model';
import { captureCandles, captureIndex, captureThree, isCaptureTool } from './candle-capture';
import type { CandleCapture, CaptureTool } from './candle-capture';
import { onDisplayTimezoneChange } from '../chart/display-time';
import { createDrawingPrimitive } from './primitive';
import { editingActions } from './editing-actions';
import { steps, validAnchors } from './placement';
import { installDrawingTools } from './tools';
import { averageEntrySummaries, followPositionLine, partialClosePositionOnLine as closeOnLine, removeClosedSliceFinancial as removeSliceFinancialOnLine, removeClosedSliceLine as removeSliceOnLine, removeClosedSliceVisualOnly as removeSliceVisualOnly, updateClosedSliceOnLine as updateSliceOnLine } from './position-links';
import type { PartialClosePositionOnLineInput, PositionLineMutation, UpdateClosedSliceOnLineInput } from './position-links';
import { instrumentSpecFromPointValue, pointValue } from '../position-engine/index';
import type { InstrumentSpec } from '../position-engine/index';
import type { PositionRecord } from '../position-engine/index';
import type { TradeJournalEntry } from '../storage/position-portfolio';
type Ticker = Instrument['ticker'];

interface Workspace {
  ticker: Ticker;
  ready: boolean;
  readyPromise: Promise<void>;
  document: DrawingDocument;
  saveFailed?: boolean;
  savePending?: boolean;
  revision: number;
  portfolioRevision: number;
}
export function mountDrawingEngine(
  element: HTMLElement, chart: IChartApi, series: ISeriesApi<'Candlestick'>, setDrawingMode: (enabled: boolean) => void,
) {
  const workspaces = new Map<Ticker, Workspace>();
  const positionDrawingListeners = new Set<(snapshot: { ticker: string; lines: Drawing[] }) => void>();
  const positionLineActions = createPositionLineActionBus();
  const documentWrites = createKeyedSerialQueue<Ticker>();
  const projection = createProjection(chart, series);
  let workspace: Workspace | undefined;
  let currentFrame: Timeframe | undefined;
  let selected: string | undefined;
  let anchors: DrawingPoint[] = [];
  let draft: Drawing | undefined;
  let tool: DrawingTool = 'trend-line';
  let captureMode: CaptureTool | undefined;
  let captureFirst: number | undefined;
  let capture: CandleCapture | undefined;
  let captureError = '';
  let placing = false;
  let enabled = false;
  let editingOnly = false;
  let magnet = readMagnetMode();
  let showAverageEntryLine = readShowAverageEntryLine();
  const alerts = installDrawingAlerts(render);
  const alertStart = (ticker = workspace?.ticker) => ({ since: Math.ceil(Date.now() / 60_000) * 60,
    afterMinute: alerts.latestMinute(ticker) ?? null, frame: currentFrame });
  const alertEditor = installAlertEditor({
    select(id) {
      clearCapture();
      input.cancel();
      selected = id; anchors = []; placing = false; editingOnly = true;
      setMode(true);
    },
    rows: alerts.rows,
    remove(row) {
      const state = workspaces.get(row.ticker);
      if (state?.ready) save(editDocument(state.document, state.document.lines.map(line =>
        line.id === row.line.id ? { ...line, alert: undefined } : line)), state);
    },
    change(row, enabled, price, ratio, repeat) {
      const state = workspaces.get(row.ticker);
      const line = state?.document.lines.find(item => item.id === row.line.id);
      if (!state?.ready || !line || !supportsAlert(line)) return;
      const points = price !== undefined && price !== line.points[0].price ? [{ ...line.points[0], price }] : line.points;
      const alreadyActive = alerts.status(line) === 'Включено';
      if (enabled === alreadyActive && points === line.points && ratio === line.alert?.ratio && repeat === line.alert?.repeat) return;
      const start = { ...alertStart(state.ticker), frame: state === workspace ? currentFrame : line.alert?.frame };
      const alert = enabled ? { enabled, ratio, repeat, activation: crypto.randomUUID(), ...start } : { ...line.alert!, enabled };
      save(editDocument(state.document, state.document.lines.map(item => item === line ? { ...line, points, alert } : item)), state);
    },
    status: alerts.status,
    sound: alerts.unlockSound,
    feed: alerts.feed,
  });
  const visibleLines = () => {
    const transform = projection.transform();
    return (workspace?.document.lines ?? []).map(line => transform && currentFrame
      ? followPositionLine(line, transform.bars, currentFrame) : line).filter(line =>
      !isHidden(line.type === 'long-position' || line.type === 'short-position' ? 'positions' : 'drawings')
      && (line.id === selected || !line.appearance?.frames || (currentFrame && line.appearance.frames.includes(currentFrame))));
  };
  const drawing = createDrawingPrimitive(projection, () => {
    const lines = visibleLines();
    const source = workspace?.document.lines ?? [];
    const transform = projection.transform();
    const averageEntries = showAverageEntryLine && !isHidden('positions') && transform
      ? averageEntrySummaries(source, transform.bars.at(-1)?.close ?? 0, transform.pointValue, transform.tickSize) : [];
    if (!draft) return { lines, selected, anchors, alertStatus: alerts.status, averageEntries, capture: isHidden('drawings') ? undefined : capture };
    return { lines: [...lines.filter(line => line.id !== draft?.id), draft], selected, anchors, alertStatus: alerts.status, averageEntries };
  });
  series.attachPrimitive(drawing.primitive);
  const { show: showHandleCrosshair, volumeGuide } = mountHandleCrosshair(chart, series, projection);
  const activeLine = () => workspace?.document.lines.find(line => line.id === selected);
  const tools = installDrawingTools({
    edit() {
      clearCapture();
      input.cancel();
      anchors = [];
      selected = undefined;
      placing = false;
      editingOnly = true;
      setMode(true);
    },
    done() { setMode(false); },
    setMagnet(mode) {
      magnet = mode;
      saveMagnetMode(mode);
      render();
    },
    undo() { history('undo'); },
    redo() { history('redo'); },
    choose(value) {
      input.cancel();
      clearCapture();
      if (isCaptureTool(value)) captureMode = value;
      else tool = value;
      anchors = [];
      selected = undefined;
      placing = true;
      editingOnly = false;
      setMode(true);
    },
    ...editingActions(activeLine, () => workspace?.document.lines ?? [], replace, commit, add,
      () => { selected = undefined; }, projection.transform, (text, save) => tools.note(text, save), line => {
        const state = workspace;
        if (state?.ready && line.type === 'info-line' && line.positionLink?.projectionOwner === 'portfolio') {
          void positionLineActions.dispatch({ kind: 'hide', ticker: state.ticker, drawingId: line.id,
            positionId: line.positionLink.positionId });
        }
      }),
    template(settings) {
      const line = activeLine();
      if (line && !line.locked) void replace({...line,...settings});
    },
    badgeAnchor(value: BadgeAnchor) {
      const line = activeLine();
      if (line?.type === 'info-line' && !line.locked && line.badgeAnchor !== value) replace({ ...line, badgeAnchor: value });
    },
    badgeVertical(value: 'above' | 'on' | 'below') {
      const line = activeLine();
      if (line?.type === 'info-line' && !line.locked && line.badgeVertical !== value) replace({ ...line, badgeVertical: value });
    },
    badgeHorizontal(value: BadgeAnchor) {
      const line = activeLine();
      if (line?.type === 'info-line' && !line.locked && line.badgeHorizontal !== value) replace({ ...line, badgeHorizontal: value });
    },
    async positionLink(value?: { direction: 'long' | 'short'; lots: number; entryFeeAllocated: number; pointValue: number; brokerPct: number; exchangeRubPerUnit: number; autoFollow: boolean; followOffsetBars: number }): Promise<PositionLineActionResult> {
      const line = activeLine();
      const state = workspace;
      if (!state?.ready || line?.type !== 'info-line' || line.locked) return 'not_saved';
      if (!value) {
        if (!line.positionLink) return 'not_saved';
        if (line.positionLink.projectionOwner === 'portfolio') {
          return positionLineActions.dispatch({ kind: 'hide', ticker: state.ticker, drawingId: line.id,
            positionId: line.positionLink.positionId });
        }
        const positionId = line.positionLink?.positionId;
        const lines = state.document.lines.map(item => item.type === 'info-line' && item.positionLink?.positionId === positionId
          ? { ...item, positionLink: undefined } : item);
        commit(lines);
        return 'saved';
      }
      const instrument = instruments.find(item => item.ticker === state.ticker);
      if (!instrument) return 'not_saved';
      const kind = instrument?.type === 'share' ? 'stock' : 'futures';
      const tickSize = instrument.tickSize ?? 1;
      const spec = instrumentSpecFromPointValue({ ticker: state.ticker, kind, pointValue: value.pointValue,
        tickSize, lotSize: instrument?.type === 'share' ? value.pointValue : instrument?.lotSize ?? 1,
        fee: { brokerPct: value.brokerPct, exchangeRubPerUnit: value.exchangeRubPerUnit } });
      const action: PositionLineAction = { kind: 'save', ticker: state.ticker, drawingId: line.id,
        positionId: line.positionLink?.role === 'active' ? line.positionLink.positionId : crypto.randomUUID(),
        direction: value.direction, lots: value.lots, entryPrice: line.points[0]!.price, openedAtTime: line.points[0]!.time,
        entryFeeAllocated: value.entryFeeAllocated, autoFollow: value.autoFollow,
        followOffsetBars: value.followOffsetBars, badgeAnchor: line.badgeAnchor ?? 'right', spec };
      return positionLineActions.dispatch(action);
    },
    async partialClose(closeLots: number, exitPrice: number): Promise<PositionLineActionResult> {
      const line = activeLine(), state = workspace;
      if (!state?.ready || line?.type !== 'info-line' || line.positionLink?.role !== 'active'
        || line.positionLink.projectionOwner !== 'portfolio') return 'not_saved';
      return positionLineActions.dispatch({ kind: 'close', ticker: state.ticker, drawingId: line.id,
        positionId: line.positionLink.positionId, expectedOpenLots: line.positionLink.lots,
        closeLots, exitPrice, exitTime: Math.floor(Date.now() / 1000) });
    },
    extension(extendStart, extendEnd) {
      const line = activeLine();
      if (line?.type === 'trend-line' && !line.locked) finish({ ...line, points: [...line.points], extendStart, extendEnd });
    },
    finishPath() {
      if (placing && tool === 'path' && anchors.length >= 2) add(createDrawing('path', anchors));
    },
    coordinates(open) {
      const line = activeLine(), origin = workspace, kind = line?.type ?? tool;
      const transform = projection.transform();
      if (captureMode || !origin?.ready || !transform || line?.locked || kind === 'brush') return;
      open(kind, line?.points ?? defaultCoordinates(kind, transform.bars).map((p, i) => anchors[i] ?? p), async points => {
        if (workspace !== origin || activeLine() !== line || !validAnchors(kind, points, transform)) return false;
        if (line?.type === 'info-line' && line.positionLink?.projectionOwner === 'portfolio'
          && (points[0]!.time !== line.points[0]!.time || points[0]!.price !== line.points[0]!.price))
          return savePortfolioEntry({ ...line, points });
        if (line) finish({ ...line, points });
        else if (!isAnnotation(kind)) {
          add(createDrawing(kind, points));
        }
        return true;
      });
    },
  });
  const input = installDrawingInput(element, chart, projection, {
    active: () => enabled,
    magnet: () => captureMode ? 'off' : magnet,
    tool: () => captureMode || editingOnly ? 'trend-line' : tool,
    canSelect: () => !captureMode && !placing && !anchors.length,
    lines: visibleLines,
    selected: () => selected,
    select(id) {
      anchors = [];
      selected = id;
      render();
    },
    tap(point) {
      if (!workspace?.ready || editingOnly) return;
      if (captureMode) { captureTap(point); return; }
      if (tool === 'brush') return;
      if (isAnnotation(tool)) {
        const kind = tool;
        if (kind === 'price-note') { add(createDrawing(kind, [point], '')); return; }
        const origin = workspace;
        tools.note('', text => {
          if (workspace === origin && enabled) add(createDrawing(kind, [point], text));
        });
        return;
      }
      const transform = projection.transform();
      const anchor = tool === 'range-volume' && transform ? { ...point, time: transform.snapBarTime(point.time) } : point;
      const points = [...anchors, anchor];
      if (!validAnchors(tool, points, transform)) return;
      if (tool !== 'path' && points.length === steps[tool].length) {
        add(createDrawing(tool, points));
      } else {
        selected = undefined;
        placing = true;
        anchors = points;
        render();
      }
    },
    preview(line, handlePoint) {
      draft = line;
      showHandleCrosshair(handlePoint);
      drawing.redraw();
    },
    finish,
  });
  function finish(line: Drawing, handle?: number) {
    const original = workspace?.document.lines.find(value => value.id === line.id);
    if (!original) add(line);
    else if (original !== line) {
      if (original.type === 'info-line' && line.type === 'info-line'
        && original.positionLink?.projectionOwner === 'portfolio'
        && (original.points[0]!.time !== line.points[0]!.time || original.points[0]!.price !== line.points[0]!.price)) {
        void savePortfolioEntry(line).then(result => {
          if (result === true) tools.positionStatus('Вход позиции и координаты сохранены.');
          else tools.positionStatus(result && typeof result === 'object' ? result.message : 'Изменение входа отклонено; координаты не изменены.');
        });
        return;
      }
      const updated = handle === 1 && line.type === 'info-line' && line.positionLink?.role === 'active'
        ? { ...line, positionLink: { ...line.positionLink, autoFollow: false } } : line;
      replace(updated.alert && original.points !== updated.points
        ? { ...updated, alert: { ...updated.alert, ...alertStart(),
          activation: alerts.status(original) === 'Включено' ? crypto.randomUUID() : updated.alert.activation } } : updated);
    }
  }
  async function savePortfolioEntry(line: Extract<Drawing, { type: 'info-line' }>): Promise<CoordinateApplyResult> {
    const state = workspace, original = state?.document.lines.find(value => value.id === line.id);
    const link = original?.type === 'info-line' ? original.positionLink : undefined;
    const transform = projection.transform();
    if (!state?.ready || !transform || original?.type !== 'info-line' || !link || link.projectionOwner !== 'portfolio')
      return { ok: false, message: 'Связанная позиция недоступна; координаты не изменены.' };
    const instrument = instruments.find(item => item.ticker === state.ticker);
    const spec = instrumentSpecFromPointValue({ ticker: state.ticker,
      kind: link.instrumentKind ?? (instrument?.type === 'share' ? 'stock' : 'futures'),
      pointValue: link.pointValue ?? transform.pointValue ?? 1, lotSize: link.lotSize ?? instrument?.lotSize ?? 1,
      tickSize: link.tickSize ?? transform.tickSize ?? 1,
      fee: link.feeConfig ?? { brokerPct: 0, exchangeRubPerUnit: 0 } });
    const result = await positionLineActions.dispatch({ kind: 'save', ticker: state.ticker, drawingId: line.id,
      positionId: link.positionId, direction: link.direction, lots: link.initialLots ?? link.lots,
      entryPrice: line.points[0]!.price, openedAtTime: line.points[0]!.time,
      entryFeeAllocated: link.entryFeeAllocated, autoFollow: link.autoFollow ?? false,
      followOffsetBars: link.followOffsetBars ?? 0, badgeAnchor: line.badgeAnchor ?? 'right', spec, coordinateEdit: true });
    if (result !== 'saved') return { ok: false, message: result === 'fee_mismatch'
      ? 'Комиссия входа не совпадает; координаты не изменены.'
      : 'Финансовое изменение не сохранено; координаты не изменены.' };
    const current = activeLine();
    if (current?.type !== 'info-line' || current.id !== line.id || current.positionLink?.positionId !== link.positionId)
      return { ok: false, message: 'Позиция изменилась во время сохранения. Обновите линию.' };
    if (current.points[1]!.time !== line.points[1]!.time || current.points[1]!.price !== line.points[1]!.price) {
      const persisted = await replace({ ...current, points: [current.points[0]!, line.points[1]!] });
      if (!persisted) {
        await positionLineActions.dispatch({ kind: 'save', ticker: state.ticker, drawingId: line.id,
          positionId: link.positionId, direction: link.direction, lots: link.initialLots ?? link.lots,
          entryPrice: original.points[0]!.price, openedAtTime: original.points[0]!.time,
          entryFeeAllocated: link.entryFeeAllocated, autoFollow: link.autoFollow ?? false,
          followOffsetBars: link.followOffsetBars ?? 0, badgeAnchor: original.badgeAnchor ?? 'right', spec, coordinateEdit: true });
        return { ok: false, message: 'Не удалось сохранить вторую точку; изменение входа отменено.' };
      }
    }
    return true;
  }
  function clearCapture(): void {
    captureMode = undefined; captureFirst = undefined; capture = undefined; captureError = '';
  }
  function captureTap(point: DrawingPoint): void {
    const transform = projection.transform(), frame = currentFrame, ticker = workspace?.ticker;
    if (!transform || !frame || !ticker || !captureMode) return;
    const index = captureIndex(transform.bars, frame, point.time);
    if (index === undefined) { captureError = 'Коснитесь существующей свечи'; render(); return; }
    const time = transform.bars[index].time;
    if (captureMode === 'capture-range' && captureFirst === undefined) {
      capture = undefined; captureFirst = time; captureError = '';
      anchors = [{ time, price: transform.bars[index].close }]; render(); return;
    }
    const first = captureFirst === undefined ? index : transform.bars.findIndex(bar => bar.time === captureFirst);
    const next = captureMode === 'capture-three'
      ? captureThree(transform.bars, ticker, frame, index)
      : captureCandles(transform.bars, ticker, frame, first, index);
    captureFirst = undefined; anchors = [];
    if (!next) { capture = undefined; captureError = captureMode === 'capture-three' ? 'Нужны обе соседние свечи' : 'Выберите от 1 до 20 доступных свечей'; render(); return; }
    capture = next; captureError = '';
    // Выходим из режима рисования, чтобы можно было масштабировать и сделать снимок.
    captureMode = undefined;
    setMode(false);
  }
  function render(): void {
    const line = activeLine();
    const transform = projection.transform();
    const displayedLine = line && transform && currentFrame ? followPositionLine(line, transform.bars, currentFrame) : line;
    let hint = editingOnly ? 'Коснитесь рисунка для редактирования' : steps[tool][tool === 'path' ? 0 : anchors.length];
    if (captureMode) hint = captureError || (captureMode === 'capture-three' ? 'Коснитесь центральной свечи' : captureFirst === undefined ? 'Коснитесь первой свечи' : 'Коснитесь последней свечи');
    if (line) hint = line.locked ? 'Рисунок заблокирован' : 'Перетащите рисунок';
    if (!captureMode && magnet !== 'off') hint += magnet === 'strong' ? ' · Сильный магнит' : ' · Слабый магнит';
    if (workspace?.saveFailed) hint = 'Рисунок в памяти. Сохранение недоступно.';
    tools.render({
      placing, anchorCount: anchors.length, available: !!workspace?.ready, saveFailed: workspace?.saveFailed, enabled, selected: displayedLine, hint, tool: captureMode ?? tool, magnet: captureMode ? 'off' : magnet,
      undo: !!workspace?.document.undo.length, redo: !!workspace?.document.redo.length,
    });
    alertEditor.render(!!workspace?.ready, workspace?.ticker, line);
    drawing.redraw();
  }
  function setMode(value: boolean): void {
    if (value && !workspace?.ready) return;
    enabled = value;
    if (!enabled) {
      input.cancel();
      if (captureMode) clearCapture();
      tools.closeNote();
      anchors = [];
      selected = undefined;
      placing = false;
      editingOnly = false;
    }
    element.classList.toggle('is-drawing', enabled);
    setDrawingMode(enabled);
    render();
  }
  function save(value: DrawingDocument, state = workspace): Promise<boolean> {
    if (!state) return Promise.resolve(false);
    state.document = value;
    state.revision++;
    state.savePending = true;
    publishPositionDrawings(state);
    alerts.update(state.ticker, value.lines);
    render();
    return documentWrites.run(state.ticker, async () => {
      const document = state.document, revision = state.revision;
      const saved = await saveDrawings(state.ticker, document);
      if (state.revision === revision) {
        state.saveFailed = !saved;
        state.savePending = false;
        if (workspace === state) render();
      }
      return saved;
    });
  }
  function publishPositionDrawings(state: Workspace): void {
    for (const listener of positionDrawingListeners) publishPositionDrawingsTo(listener, state);
  }
  function publishPositionDrawingsTo(listener: (snapshot: { ticker: string; lines: Drawing[] }) => void, state: Workspace): void {
    const snapshot = { ticker: state.ticker, lines: state.document.lines.filter(line => line.type === 'info-line' && line.positionLink) };
    listener(snapshot);
  }
  function commit(lines: readonly Drawing[]): Promise<boolean> {
    if (workspace?.ready) return save(editDocument(workspace.document, lines));
    return Promise.resolve(false);
  }
  function add(line: Drawing): void {
    if (!workspace?.ready) return;
    anchors = [];
    placing = false;
    selected = line.id;
    commit([...workspace.document.lines, line]);
  }
  function replace(line: Drawing): Promise<boolean> {
    const old = workspace?.document.lines.find(item => item.id === line.id);
    if (old && line.alert && old.alert === line.alert && alerts.status(old) === 'Включено'
      && (old.points !== line.points || old.fibonacci !== line.fibonacci || old.levels !== line.levels
        || old.extendStart !== line.extendStart || old.extendEnd !== line.extendEnd)) {
      const enabled = !line.type.startsWith('fib-') || alertLevels(line).includes(line.alert.ratio!);
      line = {...line, alert:{...line.alert,...alertStart(),enabled,activation:crypto.randomUUID()}};
    }
    if (workspace && !workspace.document.lines.includes(line)) return commit(workspace.document.lines.map(value => value.id === line.id ? line : value));
    return Promise.resolve(false);
  }
  function closeSelectedPosition(closeLots: number, exitPrice: number): void {
    const line = activeLine(), state = workspace, transform = projection.transform();
    if (!state?.ready || line?.type !== 'info-line' || line.positionLink?.role !== 'active' || !transform) return;
    const link = line.positionLink, point = transform.pointValue ?? link.pointValue;
    if (!point) return;
    const instrument = instruments.find(item => item.ticker === state.ticker);
    const stock = instrument?.type === 'share';
    const spec: InstrumentSpec = instrumentSpecFromPointValue({ ticker: state.ticker,
      kind: link.instrumentKind ?? (stock ? 'stock' : 'futures'), pointValue: point,
      lotSize: stock ? instrument?.lotSize ?? link.lotSize ?? point : instrument?.lotSize ?? link.lotSize ?? 1,
      tickSize: transform.tickSize ?? link.tickSize ?? 1,
      fee: link.feeConfig ?? { brokerPct: 0, exchangeRubPerUnit: 0 } });
    const result = closeOnLine({ document: state.document, drawingId: line.id, closeLots,
      exitPrice, exitTime: Math.floor(Date.now() / 1000), spec });
    selected = line.id;
    save(result.document, state);
  }
  function mutatePositionDocument<T extends PositionLineMutation>(mutate: () => T): T {
    if (!workspace?.ready) throw new Error('Документ рисунков ещё не загружен');
    const state = workspace, result = mutate();
    save(result.document, state);
    return result;
  }
  function history(direction: 'undo' | 'redo'): void {
    if (!workspace?.ready) return;
    if (captureMode) { clearCapture(); setMode(false); return; }
    input.cancel();
    tools.closeNote();
    anchors = [];
    placing = false;
    const next = stepHistory(workspace.document, direction);
    if (!next.lines.some(line => line.id === selected)) selected = undefined;
    if (next !== workspace.document) save(next);
    else render();
  }
  function load(ticker: Ticker): Workspace {
    const cached = workspaces.get(ticker);
    if (cached) return cached;
    let markReady!: () => void;
    const state: Workspace = { ticker, ready: false, readyPromise: new Promise(resolve => { markReady = resolve; }),
      document: emptyDocument, revision: 0, portfolioRevision: 0 };
    workspaces.set(ticker, state);
    void readDrawings(ticker).then(document => {
      state.document = document ?? emptyDocument;
      state.ready = true;
      markReady();
      alerts.update(ticker, state.document.lines);
      publishPositionDrawings(state);
      if (state === workspace) render();
    }).catch(() => {
      state.document = emptyDocument;
      state.ready = true;
      markReady();
      if (state === workspace) render();
    });
    return state;
  }
  onLayerChange(() => { clearCapture(); setMode(false); });
  onDisplayTimezoneChange(() => drawing.redraw());
  for (const instrument of instruments) load(instrument.ticker);
  render();
  return {
    async focusAlert(id:string, time?:number) {
      const state = workspace;
      await state?.readyPromise;
      if (!state || workspace !== state || !state.document.lines.some(line => line.id === id)) return false;
      revealDrawings();
      clearCapture(); input.cancel();
      selected = id; anchors = []; placing = false; editingOnly = true;
      setMode(true);
      const bars = projection.transform()?.bars;
      const range = chart.timeScale().getVisibleLogicalRange();
      if (bars?.length && currentFrame && time !== undefined && range) {
        const center = Math.max(0,Math.min(bars.length-1,timeToLogical(bars,currentFrame,time)));
        const half = (range.to-range.from)/2;
        chart.timeScale().setVisibleLogicalRange({from:center-half,to:center+half});
      }
      render();
      return true;
    },
    volumeGuide, alertSnapshot: alerts.snapshot, checkAlerts: alerts.checkNow,
    endPrimaryDrawing(): void { if (enabled) setMode(false); },
    canMoveAuxiliaryPosition(ticker:string,expected:Drawing):boolean{
      const state=workspaces.get(ticker as Ticker);
      return !!state?.ready&&!state.savePending&&!state.saveFailed&&
        matchesEditablePortfolioLine(state.document.lines.find(line=>line.id===expected.id),expected);
    },
    moveAuxiliaryPositionEnd(ticker:string,expected:Drawing,point:DrawingPoint):Promise<boolean>{
      const state=workspaces.get(ticker as Ticker);
      if(!state?.ready||state.savePending||state.saveFailed)return Promise.resolve(false);
      const current=state.document.lines.find(line=>line.id===expected.id);
      if(!matchesEditablePortfolioLine(current,expected))return Promise.resolve(false);
      const next=financialEndEdit(current,point);
      // Follow the existing A preference synchronization path, without adding
      // a financial change to the drawing Undo/Redo stack.
      return next?save({...state.document,lines:state.document.lines.map(line=>line===current?next:line)},state):Promise.resolve(false);
    },
    canPromoteAuxiliaryLine(ticker: string, expected:Drawing):boolean {
      const state=workspaces.get(ticker as Ticker);
      return !!state?.ready&&!state.savePending&&!state.saveFailed&&
        matchesPromotableLine(state.document.lines.find(line=>line.id===expected.id),expected);
    },
    createAuxiliaryDrawing(ticker: Ticker, command: AuxiliaryDrawingCommand): Promise<boolean> {
      const state = workspaces.get(ticker);
      if (!state?.ready) return Promise.resolve(false);
      const next = appendAuxiliaryDrawing(state.document, command);
      return next ? save(next, state) : Promise.resolve(false);
    },
    editAuxiliaryDrawing(ticker: Ticker, command: AuxiliaryEditCommand): Promise<boolean> {
      const state = workspaces.get(ticker);
      if (!state?.ready) return Promise.resolve(false);
      const next = applyAuxiliaryEdit(state.document, command);
      return next ? save(next, state) : Promise.resolve(false);
    },
    setMarket(data: readonly MoexCandle[], frame?: Timeframe, ticker?: Ticker): void {
      const cancelCaptureMode = !!captureMode && (ticker !== workspace?.ticker || frame !== currentFrame);
      if (ticker !== workspace?.ticker || frame !== currentFrame) clearCapture();
      projection.setData(data, frame);
      if (ticker !== workspace?.ticker) {
        projection.setTicker(ticker);
        workspace = ticker ? load(ticker) : undefined;
        if (workspace?.ready) publishPositionDrawings(workspace);
        setMode(false);
      } else if (frame !== currentFrame) {
        if (cancelCaptureMode) setMode(false);
        input.cancel();
        tools.closeNote();
        anchors = [];
        placing = false;
      }
      currentFrame = frame;
      render();
    },
    updateData(data: readonly MoexCandle[]): void {
      projection.setData(data);
      drawing.redraw();
    },
    subscribePositionDrawings(listener: (snapshot: { ticker: string; lines: Drawing[] }) => void): () => void {
      positionDrawingListeners.add(listener);
      for (const state of workspaces.values()) if (state.ready) publishPositionDrawingsTo(listener, state);
      return () => positionDrawingListeners.delete(listener);
    },
    subscribePositionLineActions: positionLineActions.subscribe,
    createPositionLine(position: PositionRecord, badgeAnchor: BadgeAnchor): string {
      const state = workspace, bars = projection.transform()?.bars;
      if (!state?.ready || state.ticker !== position.ticker || !position.instrumentSnapshot || position.openLots <= 0) {
        throw new Error('Для привязки выберите график тикера позиции и дождитесь загрузки его рисунков');
      }
      const snapshot = position.instrumentSnapshot;
      const pv = pointValue({ ticker: position.ticker, ...snapshot });
      const entryTime = position.openedAtTime;
      const lastTime = bars?.at(-1)?.time ?? entryTime;
      const line = createDrawing('info-line', [{ time: entryTime, price: position.avgEntryPrice }, { time: lastTime, price: position.avgEntryPrice }]);
      line.id = position.drawingId ?? `position:${position.id}`;
      line.badgeAnchor = badgeAnchor;
      line.positionLink = { positionId: position.id, role: 'active', initialLots: position.initialLots,
        initialEntryFee: position.initialEntryFee, initialBrokerEntryFee: position.initialBrokerEntryFee,
        initialExchangeEntryFee: position.initialExchangeEntryFee, direction: position.direction, lots: position.openLots,
        entryPrice: position.avgEntryPrice, entryFeeAllocated: position.remainingEntryFee,
        brokerEntryFeeAllocated: position.remainingBrokerEntryFee, exchangeEntryFeeAllocated: position.remainingExchangeEntryFee, pointValue: pv,
        feeConfig: { ...snapshot.fee }, instrumentKind: snapshot.kind, lotSize: snapshot.lotSize,
        tickSize: snapshot.tickSize, tickValue: snapshot.tickValue, autoFollow: position.autoFollow,
        followOffsetBars: position.followOffsetBars ?? 0, realizedPnL: position.realizedPnL };
      add(line);
      return line.id;
    },
    async syncPositionProjection(ticker: string, positions: readonly PositionRecord[], journal: readonly TradeJournalEntry[], portfolioRevision = 0, currentFeeConfig?: import('../position-engine/index').FeeConfig): Promise<boolean> {
      const state = workspaces.get(ticker as Ticker);
      if (!state) return false;
      if (!state.ready) await state.readyPromise;
      if (!state.ready) return false;
      if (portfolioRevision < state.portfolioRevision) return true;
      state.portfolioRevision = portfolioRevision;
      return documentWrites.run(state.ticker, async () => {
        if (portfolioRevision < state.portfolioRevision) return true;
        const source = state.document, desired = new Map<string, Drawing>(), promoteLineIds = new Set<string>();
        const tickerBars = workspace === state ? projection.transform()?.bars : undefined;
        const matchesActive = (line: Drawing, position: PositionRecord) => line.type === 'info-line'
          && line.positionLink?.role === 'active' && line.positionLink.positionId === position.id;
        const findActive = (position: PositionRecord): Drawing | undefined => {
          const referenced = position.drawingId ? source.lines.find(line => line.id === position.drawingId
            && line.type === 'info-line' && (!line.positionLink || matchesActive(line, position))) : undefined;
          return referenced ?? source.lines.find(line => line.type === 'info-line' && line.positionLink?.projectionOwner === 'portfolio'
            && matchesActive(line, position)) ?? source.lines.find(line => line.id === `position:${position.id}` && matchesActive(line, position));
        };
        const uniqueId = (preferred: string, existing?: Drawing): string => existing?.id
          ?? (source.lines.some(line => line.id === preferred) ? `financial-projection:${preferred}` : preferred);
        for (const position of positions.filter(item => item.ticker === ticker && item.drawingVisibility !== 'hidden'
          && item.status !== 'closed' && item.openLots > 0 && item.instrumentSnapshot)) {
          const old = findActive(position), id = uniqueId(old?.id ?? `financial-position:${position.id}`, old);
          if (old?.type === 'info-line' && old.positionLink?.projectionOwner !== 'portfolio'
            && (position.drawingId === old.id || old.id === `position:${position.id}`)) promoteLineIds.add(old.id);
          const spec = { ticker, ...position.instrumentSnapshot!, fee: currentFeeConfig ?? position.instrumentSnapshot!.fee };
          const line = old?.type === 'info-line' ? old : createDrawing('info-line', [
            { time: position.openedAtTime, price: position.avgEntryPrice },
            { time: tickerBars?.at(-1)?.time ?? position.openedAtTime, price: position.avgEntryPrice },
          ]);
          desired.set(id, { ...line, id, type: 'info-line',
            points: [{ ...line.points[0]!, time: position.openedAtTime, price: position.avgEntryPrice }, line.points[1]!],
            badgeAnchor: position.badgeAnchor ?? line.badgeAnchor ?? 'right', positionLink: {
            positionId: position.id, role: 'active', projectionOwner: 'portfolio',
            initialLots: position.initialLots, initialEntryFee: position.initialEntryFee,
            initialBrokerEntryFee: position.initialBrokerEntryFee, initialExchangeEntryFee: position.initialExchangeEntryFee,
            direction: position.direction, lots: position.openLots, entryPrice: position.avgEntryPrice,
            entryFeeAllocated: position.remainingEntryFee, brokerEntryFeeAllocated: position.remainingBrokerEntryFee,
            exchangeEntryFeeAllocated: position.remainingExchangeEntryFee, pointValue: pointValue(spec), feeConfig: spec.fee,
            instrumentKind: spec.kind, lotSize: spec.lotSize, tickSize: spec.tickSize, tickValue: spec.tickValue,
            autoFollow: position.autoFollow ?? line.positionLink?.autoFollow,
            followOffsetBars: position.followOffsetBars ?? line.positionLink?.followOffsetBars ?? 0, realizedPnL: position.realizedPnL,
          } });
        }
        const hiddenIds = new Set(positions.filter(item => item.ticker === ticker && item.drawingVisibility === 'hidden').map(item => item.id));
        for (const slice of journal.filter(item => item.ticker === ticker && isJournalSliceVisible(item, hiddenIds))) {
          const matchesSlice = (line: Drawing) => line.type === 'info-line' && line.positionLink?.role === 'closed_slice'
            && line.positionLink.positionId === slice.positionId;
          const referenced = slice.drawingId ? source.lines.find(line => line.id === slice.drawingId && matchesSlice(line)) : undefined;
          const old = referenced ?? source.lines.find(line => matchesSlice(line)
            && (line.id === `slice:${slice.id}` || (line.type === 'info-line' && line.positionLink?.projectionOwner === 'portfolio'
              && line.id === `financial-slice:${slice.id}`)));
          if (old?.type === 'info-line' && old.positionLink?.projectionOwner !== 'portfolio'
            && (slice.drawingId === old.id || old.id === `slice:${slice.id}`)) promoteLineIds.add(old.id);
          const id = uniqueId(old?.id ?? `financial-slice:${slice.id}`, old), entrySnapshot = slice.instrumentSnapshot;
          if (!entrySnapshot || slice.entryPrice === undefined) return false;
          const base = old?.type === 'info-line' ? old : createDrawing('info-line', [
            { time: slice.positionOpenedAtTime ?? slice.closedAtTime, price: slice.entryPrice },
            { time: slice.closedAtTime, price: slice.exitPrice },
          ]);
          desired.set(id, { ...base, id, locked: true, badgeAnchor: base.badgeAnchor ?? 'right',
            points: [{ ...base.points[0]!, time: slice.positionOpenedAtTime ?? base.points[0]!.time, price: slice.entryPrice },
              { ...base.points[1]!, time: slice.closedAtTime, price: slice.exitPrice }],
            positionLink: { positionId: slice.positionId, role: 'closed_slice', projectionOwner: 'portfolio',
            initialLots: slice.positionInitialLots, initialEntryFee: slice.positionInitialEntryFee,
            initialBrokerEntryFee: slice.positionInitialBrokerEntryFee, initialExchangeEntryFee: slice.positionInitialExchangeEntryFee,
            direction: slice.direction, lots: slice.closeLots, entryPrice: slice.entryPrice,
            entryFeeAllocated: slice.entryFeeSlice, brokerEntryFeeSlice: slice.brokerEntryFeeSlice,
            exchangeEntryFeeSlice: slice.exchangeEntryFeeSlice, exitPrice: slice.exitPrice, exitFee: slice.exitFee,
            grossPnL: slice.grossPnL, netPnL: slice.netPnL, pointValue: pointValue({ ticker, ...entrySnapshot }),
            feeConfig: entrySnapshot.fee, instrumentKind: entrySnapshot.kind, lotSize: entrySnapshot.lotSize,
            tickSize: entrySnapshot.tickSize, tickValue: entrySnapshot.tickValue,
            closingInstrumentSnapshot: slice.closingInstrumentSnapshot, brokerExitFee: slice.brokerExitFee,
            exchangeExitFee: slice.exchangeExitFee } });
        }
        const next = reconcilePositionProjection(source, [...desired.values()], promoteLineIds);
        if (next === source && !state.savePending && !state.saveFailed) return true;
        if (next !== source) { state.document = next; state.revision++; }
        const revision = state.revision;
        state.savePending = true;
        const saved = await saveDrawings(state.ticker, state.document);
        if (state.revision === revision) {
          state.savePending = false; state.saveFailed = !saved;
          if (workspace === state) render();
        }
        if (!saved || state.portfolioRevision !== portfolioRevision || state.revision !== revision) return false;
        if (workspace === state) { alerts.update(state.ticker, state.document.lines); render(); }
        return true;
      });
    },
    updatePositionLine(position: PositionRecord): boolean {
      const state = workspaces.get(position.ticker as Ticker);
      if (!state?.ready || !position.instrumentSnapshot) return false;
      const snapshot = position.instrumentSnapshot, pv = pointValue({ ticker: position.ticker, ...snapshot });
      let found = false;
      const lines = state.document.lines.map(line => {
        if (line.type !== 'info-line' || line.positionLink?.role !== 'active' || line.positionLink.positionId !== position.id) return line;
        found = true;
        return { ...line, points: [{ ...line.points[0]!, time: position.openedAtTime, price: position.avgEntryPrice }, line.points[1]!],
          positionLink: { ...line.positionLink, initialLots: position.initialLots, initialEntryFee: position.initialEntryFee,
            initialBrokerEntryFee: position.initialBrokerEntryFee, initialExchangeEntryFee: position.initialExchangeEntryFee,
            direction: position.direction, lots: position.openLots, entryPrice: position.avgEntryPrice,
            entryFeeAllocated: position.remainingEntryFee, pointValue: pv, feeConfig: { ...snapshot.fee },
            brokerEntryFeeAllocated: position.remainingBrokerEntryFee, exchangeEntryFeeAllocated: position.remainingExchangeEntryFee,
            instrumentKind: snapshot.kind, lotSize: snapshot.lotSize, tickSize: snapshot.tickSize, tickValue: snapshot.tickValue,
            autoFollow: position.autoFollow, followOffsetBars: position.followOffsetBars ?? 0, realizedPnL: position.realizedPnL } };
      });
      if (found) save(editDocument(state.document, lines), state);
      return found;
    },
    removePositionLines(ticker: string, positionId: string, removeClosedSlices: boolean): void {
      const state = workspaces.get(ticker as Ticker);
      if (!state?.ready) return;
      const lines = state.document.lines.flatMap(line => {
        if (line.type !== 'info-line' || line.positionLink?.positionId !== positionId) return [line];
        if (line.positionLink.role === 'closed_slice' && removeClosedSlices) return [];
        return [{ ...line, positionLink: undefined, locked: false }];
      });
      if (lines.some((line, index) => line !== state.document.lines[index]) || lines.length !== state.document.lines.length) save(editDocument(state.document, lines), state);
    },
    setShowAverageEntryLine(value: boolean): void { showAverageEntryLine = value; saveShowAverageEntryLine(value); render(); },
    partialClosePositionOnLine(input: Omit<PartialClosePositionOnLineInput, 'document'>) {
      const state = workspaces.get(input.spec.ticker as Ticker);
      if (!state?.ready) throw new Error('Документ рисунков ещё не загружен');
      const result = closeOnLine({ ...input, document: state.document });
      save(result.document, state);
      return result;
    },
    updateClosedSliceOnLine(input: Omit<UpdateClosedSliceOnLineInput, 'document'>) {
      const state = workspaces.get(input.spec.ticker as Ticker);
      if (!state?.ready) throw new Error('Документ рисунков ещё не загружен');
      const result = updateSliceOnLine({ ...input, document: state.document });
      save(result.document, state);
      return result;
    },
    removeClosedSliceLine(sliceDrawingId: string, cashBalance?: number, ticker: string | undefined = workspace?.ticker) {
      const state = ticker ? workspaces.get(ticker as Ticker) : undefined;
      if (!state?.ready) return {};
      const result = removeSliceOnLine(state.document, sliceDrawingId, cashBalance);
      save(result.document, state);
      return result;
    },
    removeClosedSliceFinancial(sliceDrawingId: string, cashBalance?: number, ticker = workspace?.ticker) {
      const state = ticker ? workspaces.get(ticker as Ticker) : undefined;
      if (!state?.ready) return {};
      const result = removeSliceFinancialOnLine(state.document, sliceDrawingId, cashBalance);
      save(result.document, state);
      return result;
    },
    removeClosedSliceVisualOnly(sliceDrawingId: string) {
      return mutatePositionDocument(() => removeSliceVisualOnly(workspace!.document, sliceDrawingId));
    },
  };
}
