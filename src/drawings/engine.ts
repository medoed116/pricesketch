import { defaultCoordinates } from './coordinates';
import type { IChartApi, ISeriesApi } from 'lightweight-charts';
import type { MoexCandle } from '../data/moex';
import { instruments } from '../data/instruments';
import type { Instrument, Timeframe } from '../data/instruments';
import { readDrawings, readMagnetMode, readShowAverageEntryLine, saveDrawings, saveMagnetMode, saveShowAverageEntryLine } from '../storage/drawings';
import { installAlertEditor } from './alert-editor';
import { supportsAlert } from './alert-rules';
import { installDrawingAlerts } from './alerts';
import { createProjection } from './geometry';
import { mountHandleCrosshair } from './handle-crosshair';
import { isHidden, onLayerChange } from './visibility';
import { installDrawingInput } from './input';
import { isAnnotation, createDrawing, editDocument, emptyDocument, stepHistory } from './model';
import type { BadgeAnchor, Drawing, DrawingDocument, DrawingPoint, DrawingTool, PositionLink } from './model';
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
  document: DrawingDocument;
  saveFailed?: boolean;
  savePending?: boolean;
}
export function mountDrawingEngine(
  element: HTMLElement, chart: IChartApi, series: ISeriesApi<'Candlestick'>, setDrawingMode: (enabled: boolean) => void,
) {
  const workspaces = new Map<Ticker, Workspace>();
  const positionDrawingListeners = new Set<(snapshot: { ticker: string; lines: Drawing[] }) => void>();
  const projection = createProjection(chart, series);
  let workspace: Workspace | undefined;
  let currentFrame: Timeframe | undefined;
  let selected: string | undefined;
  let anchors: DrawingPoint[] = [];
  let draft: Drawing | undefined;
  let tool: DrawingTool = 'trend-line';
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
    change(row, enabled, price) {
      const state = workspaces.get(row.ticker);
      const line = state?.document.lines.find(item => item.id === row.line.id);
      if (!state?.ready || !line || !supportsAlert(line)) return;
      const points = price !== undefined && price !== line.points[0].price ? [{ ...line.points[0], price }] : line.points;
      const alreadyActive = alerts.status(line) === 'Включено';
      if (enabled === alreadyActive && points === line.points) return;
      const start = { ...alertStart(state.ticker), frame: state === workspace ? currentFrame : line.alert?.frame };
      const alert = enabled && !alreadyActive
        ? { enabled, activation: crypto.randomUUID(), ...start }
        : { ...line.alert!, enabled, ...(points === line.points ? {} : { ...start, activation: crypto.randomUUID() }) };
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
    if (!draft) return { lines, selected, anchors, alertStatus: alerts.status, averageEntries };
    return { lines: [...lines.filter(line => line.id !== draft?.id), draft], selected, anchors, alertStatus: alerts.status, averageEntries };
  });
  series.attachPrimitive(drawing.primitive);
  const { show: showHandleCrosshair, volumeGuide } = mountHandleCrosshair(chart, series, projection);
  const activeLine = () => workspace?.document.lines.find(line => line.id === selected);
  const tools = installDrawingTools({
    edit() {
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
      tool = value;
      anchors = [];
      selected = undefined;
      placing = true;
      editingOnly = false;
      setMode(true);
    },
    ...editingActions(activeLine, () => workspace?.document.lines ?? [], replace, commit, add,
      () => { selected = undefined; }, projection.transform, (text, save) => tools.note(text, save)),
    badgeAnchor(value: BadgeAnchor) {
      const line = activeLine();
      if (line?.type === 'info-line' && !line.locked && line.badgeAnchor !== value) replace({ ...line, badgeAnchor: value });
    },
    positionLink(value?: { direction: 'long' | 'short'; lots: number; entryFeeAllocated: number; pointValue: number; brokerPct: number; exchangeRubPerUnit: number; autoFollow: boolean; followOffsetBars: number }) {
      const line = activeLine();
      if (line?.type !== 'info-line' || line.locked) return;
      if (!value) {
        if (!line.positionLink) return;
        const positionId = line.positionLink?.positionId;
        const lines = workspace?.document.lines.map(item => item.type === 'info-line' && item.positionLink?.positionId === positionId
          ? { ...item, positionLink: undefined } : item);
        if (lines) commit(lines);
        return;
      }
      const instrument = instruments.find(item => item.ticker === workspace?.ticker);
      const kind = instrument?.type === 'share' ? 'stock' : 'futures';
      const tickSize = instrument?.tickSize ?? 1;
      const snapshot = instrumentSpecFromPointValue({ ticker: workspace?.ticker ?? '', kind, pointValue: value.pointValue,
        tickSize, lotSize: instrument?.type === 'share' ? value.pointValue : instrument?.lotSize ?? 1,
        fee: { brokerPct: value.brokerPct, exchangeRubPerUnit: value.exchangeRubPerUnit } });
      const link: PositionLink = {
        positionId: line.positionLink?.role === 'active' ? line.positionLink.positionId : crypto.randomUUID(),
        role: 'active', direction: value.direction, lots: value.lots, entryPrice: line.points[0]!.price,
        entryFeeAllocated: value.entryFeeAllocated, pointValue: value.pointValue,
        feeConfig: { brokerPct: value.brokerPct, exchangeRubPerUnit: value.exchangeRubPerUnit },
        instrumentKind: snapshot.kind, lotSize: snapshot.lotSize, tickSize: snapshot.tickSize, tickValue: snapshot.tickValue,
        autoFollow: value.autoFollow, followOffsetBars: value.followOffsetBars,
      };
      replace({ ...line, positionLink: link });
    },
    partialClose(closeLots: number, exitPrice: number) { closeSelectedPosition(closeLots, exitPrice); },
    showAverageEntryLine(value: boolean) {
      showAverageEntryLine = value;
      saveShowAverageEntryLine(value);
      render();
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
      if (!origin?.ready || !transform || line?.locked || kind === 'brush') return;
      open(kind, line?.points ?? defaultCoordinates(kind, transform.bars).map((p, i) => anchors[i] ?? p), points => {
        if (workspace !== origin || activeLine() !== line || !validAnchors(kind, points, transform)) return false;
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
    magnet: () => magnet,
    tool: () => editingOnly ? 'trend-line' : tool,
    canSelect: () => !placing && !anchors.length,
    lines: visibleLines,
    selected: () => selected,
    select(id) {
      anchors = [];
      selected = id;
      render();
    },
    tap(point) {
      if (!workspace?.ready || editingOnly || tool === 'brush') return;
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
      const updated = handle === 1 && line.type === 'info-line' && line.positionLink?.role === 'active'
        ? { ...line, positionLink: { ...line.positionLink, autoFollow: false } } : line;
      replace(updated.alert && original.points !== updated.points
        ? { ...updated, alert: { ...updated.alert, ...alertStart(),
          activation: alerts.status(original) === 'Включено' ? crypto.randomUUID() : updated.alert.activation } } : updated);
    }
  }
  function render(): void {
    const line = activeLine();
    const transform = projection.transform();
    const displayedLine = line && transform && currentFrame ? followPositionLine(line, transform.bars, currentFrame) : line;
    let hint = editingOnly ? 'Коснитесь рисунка для редактирования' : steps[tool][tool === 'path' ? 0 : anchors.length];
    if (line) hint = line.locked ? 'Рисунок заблокирован' : 'Перетащите рисунок';
    if (magnet !== 'off') hint += magnet === 'strong' ? ' · Сильный магнит' : ' · Слабый магнит';
    if (workspace?.saveFailed) hint = 'Рисунок в памяти. Сохранение недоступно.';
    tools.render({
      placing, anchorCount: anchors.length, available: !!workspace?.ready, saveFailed: workspace?.saveFailed, enabled, selected: displayedLine, hint, tool, magnet,
      undo: !!workspace?.document.undo.length, redo: !!workspace?.document.redo.length, showAverageEntryLine,
    });
    alertEditor.render(!!workspace?.ready, workspace?.ticker, line);
    drawing.redraw();
  }
  function setMode(value: boolean): void {
    if (value && !workspace?.ready) return;
    enabled = value;
    if (!enabled) {
      input.cancel();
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
  function save(value: DrawingDocument, state = workspace): void {
    if (!state) return;
    state.document = value;
    state.savePending = true;
    publishPositionDrawings(state);
    alerts.update(state.ticker, value.lines);
    render();
    void saveDrawings(state.ticker, value).then(saved => {
      if (state.document !== value || state.saveFailed === !saved) return;
      state.saveFailed = !saved;
      state.savePending = false;
      if (workspace === state) render();
    });
  }
  function publishPositionDrawings(state: Workspace): void {
    for (const listener of positionDrawingListeners) publishPositionDrawingsTo(listener, state);
  }
  function publishPositionDrawingsTo(listener: (snapshot: { ticker: string; lines: Drawing[] }) => void, state: Workspace): void {
    const snapshot = { ticker: state.ticker, lines: state.document.lines.filter(line => line.type === 'info-line' && line.positionLink) };
    listener(snapshot);
  }
  function commit(lines: readonly Drawing[]): void {
    if (workspace?.ready) save(editDocument(workspace.document, lines));
  }
  function add(line: Drawing): void {
    if (!workspace?.ready) return;
    anchors = [];
    placing = false;
    selected = line.id;
    commit([...workspace.document.lines, line]);
  }
  function replace(line: Drawing): void {
    if (workspace && !workspace.document.lines.includes(line)) commit(workspace.document.lines.map(value => value.id === line.id ? line : value));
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
    const state: Workspace = { ticker, ready: false, document: emptyDocument };
    workspaces.set(ticker, state);
    void readDrawings(ticker).then(document => {
      state.document = document ?? emptyDocument;
      state.ready = true;
      alerts.update(ticker, state.document.lines);
      publishPositionDrawings(state);
      if (state === workspace) render();
    });
    return state;
  }
  onLayerChange(() => setMode(false));
  for (const instrument of instruments) load(instrument.ticker);
  render();
  return {
    volumeGuide, alertSnapshot: alerts.snapshot, checkAlerts: alerts.checkNow,
    setMarket(data: readonly MoexCandle[], frame?: Timeframe, ticker?: Ticker): void {
      projection.setData(data, frame);
      if (ticker !== workspace?.ticker) {
        projection.setTicker(ticker);
        workspace = ticker ? load(ticker) : undefined;
        if (workspace?.ready) publishPositionDrawings(workspace);
        setMode(false);
      } else if (frame !== currentFrame) {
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
    async syncPositionProjection(ticker: string, positions: readonly PositionRecord[], journal: readonly TradeJournalEntry[]): Promise<boolean> {
      const state = workspaces.get(ticker as Ticker);
      if (!state?.ready) return false;
      const desired = new Map<string, Drawing>();
      const bars = projection.transform()?.bars;
      for (const position of positions.filter(item => item.ticker === ticker && item.drawingVisibility !== 'hidden'
        && item.status !== 'closed' && item.openLots > 0 && item.instrumentSnapshot)) {
        const id = position.drawingId ?? `position:${position.id}`;
        const spec = { ticker, ...position.instrumentSnapshot! }, old = state.document.lines.find(line => line.id === id);
        const line = old?.type === 'info-line' ? old : createDrawing('info-line', [
          { time: position.openedAtTime, price: position.avgEntryPrice },
          { time: bars?.at(-1)?.time ?? position.openedAtTime, price: position.avgEntryPrice },
        ]);
        desired.set(id, { ...line, id, type: 'info-line',
          points: [{ ...line.points[0]!, time: position.openedAtTime, price: position.avgEntryPrice }, line.points[1]!],
          badgeAnchor: line.badgeAnchor ?? 'right', positionLink: {
          positionId: position.id, role: 'active', initialLots: position.initialLots, initialEntryFee: position.initialEntryFee,
          initialBrokerEntryFee: position.initialBrokerEntryFee, initialExchangeEntryFee: position.initialExchangeEntryFee,
          direction: position.direction, lots: position.openLots, entryPrice: position.avgEntryPrice,
          entryFeeAllocated: position.remainingEntryFee, brokerEntryFeeAllocated: position.remainingBrokerEntryFee,
          exchangeEntryFeeAllocated: position.remainingExchangeEntryFee, pointValue: pointValue(spec), feeConfig: spec.fee,
          instrumentKind: spec.kind, lotSize: spec.lotSize, tickSize: spec.tickSize, tickValue: spec.tickValue,
          autoFollow: position.autoFollow, followOffsetBars: position.followOffsetBars ?? 0, realizedPnL: position.realizedPnL,
        } });
      }
      const hiddenIds = new Set(positions.filter(item => item.ticker === ticker && item.drawingVisibility === 'hidden').map(item => item.id));
      for (const slice of journal.filter(item => item.ticker === ticker && !hiddenIds.has(item.positionId))) {
        const id = slice.drawingId ?? slice.id;
        const existing = state.document.lines.find(line => line.id === id);
        const entrySnapshot = slice.instrumentSnapshot;
        if (!entrySnapshot || slice.entryPrice === undefined) return false;
        const base = existing?.type === 'info-line' ? existing : createDrawing('info-line', [
          { time: slice.positionOpenedAtTime ?? slice.closedAtTime, price: slice.entryPrice ?? 0 },
          { time: slice.closedAtTime, price: slice.exitPrice },
        ]);
        desired.set(id, { ...base, id, locked: true,
          points: [{ ...base.points[0]!, time: slice.positionOpenedAtTime ?? base.points[0]!.time, price: slice.entryPrice },
            { ...base.points[1]!, time: slice.closedAtTime, price: slice.exitPrice }],
          positionLink: { positionId: slice.positionId, role: 'closed_slice',
          initialLots: slice.positionInitialLots, initialEntryFee: slice.positionInitialEntryFee,
          initialBrokerEntryFee: slice.positionInitialBrokerEntryFee, initialExchangeEntryFee: slice.positionInitialExchangeEntryFee,
          direction: slice.direction, lots: slice.closeLots, entryPrice: slice.entryPrice ?? base.points[0]!.price,
          entryFeeAllocated: slice.entryFeeSlice, brokerEntryFeeSlice: slice.brokerEntryFeeSlice,
          exchangeEntryFeeSlice: slice.exchangeEntryFeeSlice, exitPrice: slice.exitPrice, exitFee: slice.exitFee,
          grossPnL: slice.grossPnL, netPnL: slice.netPnL,
          pointValue: pointValue({ ticker, ...entrySnapshot }), feeConfig: entrySnapshot.fee,
          instrumentKind: entrySnapshot.kind, lotSize: entrySnapshot.lotSize, tickSize: entrySnapshot.tickSize,
          tickValue: entrySnapshot.tickValue, closingInstrumentSnapshot: slice.closingInstrumentSnapshot,
          brokerExitFee: slice.brokerExitFee, exchangeExitFee: slice.exchangeExitFee } });
      }
      const projectedIds = new Set(state.document.lines.filter(line => line.type === 'info-line' && line.positionLink).map(line => line.id));
      const retained = state.document.lines.filter(line => !projectedIds.has(line.id));
      const lines = [...retained, ...desired.values()];
      if (lines.length === state.document.lines.length && lines.every((line, index) => JSON.stringify(line) === JSON.stringify(state.document.lines[index]))) {
        if (!state.savePending && !state.saveFailed) return true;
        const saved = await saveDrawings(state.ticker, state.document);
        state.savePending = false; state.saveFailed = !saved;
        if (workspace === state) render();
        return saved;
      }
      const base = state.document, next = editDocument(base, lines);
      const saved = await saveDrawings(state.ticker, next);
      if (!saved || state.document !== base) { state.saveFailed = true; if (workspace === state) render(); return false; }
      state.document = next; state.saveFailed = false; state.savePending = false; alerts.update(state.ticker, lines); render();
      publishPositionDrawings(state);
      return true;
    },
    setPositionLinePreferences(ticker: string, positionId: string, preferences: { badgeAnchor: BadgeAnchor; autoFollow: boolean; followOffsetBars: number }): void {
      const state = workspaces.get(ticker as Ticker);
      if (!state?.ready) throw new Error('Документ рисунков для тикера ещё не загружен');
      if (!Number.isSafeInteger(preferences.followOffsetBars) || preferences.followOffsetBars < 0) throw new RangeError('Смещение должно быть целым числом не меньше нуля');
      const lines = state.document.lines.map(line => line.type === 'info-line' && line.positionLink?.role === 'active'
        && line.positionLink.positionId === positionId ? { ...line, badgeAnchor: preferences.badgeAnchor,
          positionLink: { ...line.positionLink, autoFollow: preferences.autoFollow, followOffsetBars: preferences.followOffsetBars } } : line);
      if (lines.some((line, index) => line !== state.document.lines[index])) save(editDocument(state.document, lines), state);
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
