import type { IChartApi, ISeriesApi, UTCTimestamp } from 'lightweight-charts';
import type { MoexCandle } from '../data/moex';
import type { Timeframe } from '../data/instruments';
import { isHidden, onLayerChange } from '../drawings/visibility';
import { idmChartCap, type IdmLevel } from '../trading-intelligence/smc/idm-chart-contract';
import { calculationDepth, onCalculationDepthChange, publishCalculationWindow } from '../ui/calculation-depth';
import { calculationFailure, calculationWindow, calculationRangeText, type CalculationWindow } from './calculation-window';
import { idmChartInput } from './idm-input';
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
  let version: number | undefined, receivedAt = 0, lastKey: string | undefined, revision = 0;
  let currentWindow: CalculationWindow | undefined;
  let message = '';
  let levels: IdmLevel[] = [], refresh = () => {};
  const task = new IdmTask();
  function clear() {
    task.cancel(); lastKey = undefined; currentWindow = undefined; levels = []; refresh();
    publishCalculationWindow(key, name);
  }
  function report(note: string) {
    if (!currentWindow) return;
    message = note;
    status.textContent = note + ' · ' + calculationRangeText(currentWindow);
    publishCalculationWindow(key, name, currentWindow, note);
  }
  function fail(error: unknown) {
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
    const window = currentWindow = calculationWindow(observed, calculationDepth(), idmChartCap);
    try {
      const closed = window.bars.slice(0, -1);
      // Время следующего бара удостоверяет правую границу. Его OHLCV не участвуют.
      const nextKey = JSON.stringify([symbol, frame, tick, version, settings.parameters, closed, window.bars.at(-1)?.time]);
      if (nextKey === lastKey) {
        if (previous?.totalClosed !== window.totalClosed || previous?.requested !== window.requested) report(message);
        return;
      }
      lastKey = nextKey;
      const input = idmChartInput(window.bars, symbol, frame, tick, 'idm-' + ++revision, receivedAt);
      levels = []; refresh(); report('Расчёт…');
      task.run(input, settings.parameters, result => {
        levels = result; refresh(); report(result.length + ' уровней IDM');
      }, fail);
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
  series.attachPrimitive({ attached(p) { refresh = p.requestUpdate; }, paneViews: () => [{
    zOrder: () => 'bottom', renderer: () => ({ draw(target) {
      if (!settings.enabled || !levels.length || isHidden('indicators')) return;
      target.useMediaCoordinateSpace(({ context, mediaSize }) => drawIdm(context, mediaSize.width, mediaSize.height,
        levels, settings, time => chart.timeScale().timeToCoordinate(time as UTCTimestamp), price => series.priceToCoordinate(price)));
    } }),
  }] });
  onLayerChange(refresh);
  onCalculationDepthChange(run);
  addEventListener('pagehide', clear);
  addEventListener('pageshow', event => { if (event.persisted) run(); });
  return { setData(bars: MoexCandle[], ticker: string | undefined, timeframe: Timeframe, step: number, v?: number) {
    data = bars; symbol = ticker ?? ''; frame = timeframe; tick = step; version = v; receivedAt = Date.now()/1000;
    run();
  } };
}
