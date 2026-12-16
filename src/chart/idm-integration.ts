import type { IChartApi, ISeriesApi, UTCTimestamp } from 'lightweight-charts';
import type { MoexCandle } from '../data/moex';
import type { Timeframe } from '../data/instruments';
import { isHidden, onLayerChange } from '../drawings/visibility';
import { idmChartCap, type IdmLevel } from '../trading-intelligence/smc/idm-chart-contract';
import { calculationDepth, onCalculationDepthChange, publishCalculationWindow } from '../ui/calculation-depth';
import { calculationFailure, calculationWindow, calculationRangeText, type CalculationWindow } from './calculation-window';
import { registerIdmSnapshot } from './idm-diagnostics';
import { idmChartInput, type IdmBoundaryConflict } from './idm-input';
import { drawIdm } from './idm-render';
import { mountIdmSettings } from './idm-dialog';
import { idmSettingsKey, readIdmSettings, type IdmSettings } from './idm-settings';
import { IdmTask } from './idm-task';

export function mountIdm(chart: IChartApi, series: ISeriesApi<'Candlestick'>) {
  const name = 'Structural IDM', key = 'structural-idm';
  const row = document.createElement('div');
  row.className = 'indicator-row';
  row.dataset.smc = key;
  row.innerHTML = '<label class="indicator-choice"><input type="checkbox"><span>Structural IDM</span></label><button type="button" class="indicator-gear" aria-label="Параметры IDM" aria-haspopup="dialog" aria-controls="idm-options">⚙</button><output class="smc-status" role="status"></output>';
  document.getElementById('indicator-group-smc')!.append(row);
  const enabled = row.querySelector('input')!, status = row.querySelector('output')!;
  let settings = readIdmSettings(), data: MoexCandle[] = [], symbol = '', frame: Timeframe = '1m', tick = 0;
  let version: number | undefined, receivedAt = 0, lastKey: string | undefined;
  let currentWindow: CalculationWindow | undefined;
  let message = '';
  let levels: IdmLevel[] = [], refresh = () => {};
  const task = new IdmTask();
  let conflicts: IdmBoundaryConflict[] = [], errorText: string | null = null;
  let segments: { from: number; to: number; bars: number; historyOnly: boolean }[] = [];
  let rendered: ReturnType<typeof drawIdm> | undefined;
  const modelVersion = 'structural-idm/2';
  registerIdmSnapshot(() => {
    const { bars: _bars, ...window } = currentWindow ?? {};
    // Короткие ссылки внутри снимка однозначны при фиксированном контексте.
    const shortId = (id: string) => id.slice(id.lastIndexOf('/idm/') + 5);
    const compact = ({ id, ...level }: IdmLevel) => ({ ...level, id: shortId(id) });
    const primary = levels.find(l => l.state === 'primary');
    return { format: modelVersion, capturedAt: new Date().toISOString(), symbol, timeframe: frame,
      dataVersion: version ?? null, tick, settings, window, viewport: chart.timeScale().getVisibleRange(), segments, conflicts, status: status.textContent, error: errorText,
      primary: primary ? compact(primary) : null,
      taken: levels.filter(l => l.state === 'taken').map(compact),
      inactive: levels.filter(l => l.state === 'inactive').map(compact),
      layerHidden: isHidden('indicators'), rendered: rendered ? { ...rendered,
        lines: rendered.lines.map(shortId) } : null };
  });
  function clear() {
    conflicts = []; segments = []; errorText = null; rendered = undefined;
    task.cancel(); lastKey = undefined; currentWindow = undefined; levels = []; refresh();
    publishCalculationWindow(key, name);
  }
  function report(note: string) {
    if (!currentWindow) return;
    message = note;
    const details = note + (conflicts.length ? ' · Конфликты границ: ' + conflicts.length + ', независимых сегментов: ' + segments.length + ', до разрыва показаны только подтверждённые снятия' : '');
    status.textContent = details + ' · ' + calculationRangeText(currentWindow);
    publishCalculationWindow(key, name, currentWindow, details);
  }
  function fail(error: unknown) {
    errorText = String(error); rendered = undefined;
    task.cancel();
    lastKey = undefined;
    levels = [];
    refresh();
    report('Отказ: ' + calculationFailure(error));
  }
  function run() {
    if (!settings.enabled || !symbol || !tick || data.length < 2) {
      clear();
      status.textContent = settings.enabled ? 'Нет подтверждённых данных или шага цены' : '';
      return;
    }
    let end = data.length;
    while (end > 0 && data[end - 1].time > receivedAt) end--;
    const observed = end === data.length ? data : data.slice(0, end);
    const previous = currentWindow;
    const window = calculationWindow(observed, calculationDepth(), idmChartCap);
    try {
      const closed = window.bars.slice(0, -1);
      // Время следующего бара удостоверяет правую границу. Его OHLCV не участвуют.
      const nextKey = JSON.stringify([symbol, frame, tick, version, settings.parameters, closed, window.bars.at(-1)?.time]);
      if (nextKey === lastKey) {
        if (previous && (previous.totalClosed !== window.totalClosed || previous.requested !== window.requested)) {
          currentWindow = { ...previous, totalClosed: window.totalClosed, requested: window.requested, capped: window.capped, offset: window.offset };
          report(message);
        }
        return;
      }
      lastKey = nextKey;
      currentWindow = window;
      errorText = null; rendered = undefined; conflicts = []; segments = [];
      const prepared = idmChartInput(window.bars, symbol, frame, tick, modelVersion + '/' + (version ?? 'unknown'), receivedAt);
      conflicts = prepared.conflicts;
      const input = prepared.input;
      let start = 0;
      for (const [index, end] of [...prepared.archiveEnds, input.bars.length].entries()) {
        if (end > start) segments.push({ from: input.bars[start].time, to: input.bars[end-1].time,
          bars: end - start, historyOnly: index < prepared.archiveEnds.length });
        start = end;
      }
      currentWindow = { ...window, closedBars: input.bars.length,
        from: input.bars[0]?.time, to: input.bars.at(-1)?.time };
      if (!input.bars.length) throw new RangeError('Нет подтверждённых баров после проверки границ');
      levels = []; refresh(); report('Расчёт…');
      task.run(input, settings.parameters, result => {
        levels = result; refresh(); report(result.length ? result.length + ' уровней IDM' : conflicts.length ? 'Нет подтверждённых уровней для показа в сегментах' : 'Нет кандидатов IDM в окне');
      }, fail, prepared.archiveEnds);
    } catch (error) { fail(error); }
  }
  function apply(next: IdmSettings) {
    const changed = next.enabled !== settings.enabled || JSON.stringify(next.parameters) !== JSON.stringify(settings.parameters);
    settings = next;
    if (changed) run(); else refresh();
    try { localStorage.setItem(idmSettingsKey, JSON.stringify(settings)); }
    catch { status.textContent += ' · Не удалось сохранить настройки'; }
  }
  enabled.checked = settings.enabled;
  enabled.onchange = () => apply({ ...settings, enabled: enabled.checked });
  mountIdmSettings(row, () => settings, apply);
  series.attachPrimitive({ attached(p) { refresh = p.requestUpdate; }, paneViews: () => (['bottom', 'top'] as const).map(layer => ({
    zOrder: () => layer, renderer: () => ({ draw(target) {
      if (!settings.enabled || isHidden('indicators')) { rendered = undefined; return; }
      target.useMediaCoordinateSpace(({ context, mediaSize }) => {
        // Линии и маркеры остаются под свечами, подписи рисуются поверх них.
        const result = drawIdm(context, mediaSize.width, mediaSize.height, levels, settings,
          time => chart.timeScale().timeToCoordinate(time as UTCTimestamp), price => series.priceToCoordinate(price),
          layer === 'top' ? 'labels' : 'lines');
        if (layer === 'bottom') rendered = result;
        else if (rendered) rendered.labels = result.labels;
      });
    } }),
  })) });
  onLayerChange(refresh);
  onCalculationDepthChange(run);
  addEventListener('pagehide', clear);
  addEventListener('pageshow', event => { if (event.persisted) run(); });
  return { setData(bars: MoexCandle[], ticker: string | undefined, timeframe: Timeframe, step: number, v?: number) {
    data = bars; symbol = ticker ?? ''; frame = timeframe; tick = step; version = v; receivedAt = Date.now()/1000;
    run();
  } };
}
