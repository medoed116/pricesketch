import { installHunter } from './harmonic-scanner';
import type { mountChart } from '../chart/candlesticks';
import { demoCandles } from '../data/demo';
import { findInstrument, minuteGridVersion, usesMinuteGrid } from '../data/instruments';
import type { Instrument, Timeframe } from '../data/instruments';
import { combineCandles, firstChangedCandle, loadDataVersion, loadMarketPage } from '../data/market';
import type { MarketPage } from '../data/market';
import { createMarketPoller, setMarketRapid } from '../data/market-polling';
import { moexClosure } from '../data/market-session';
import { marketFreshness } from '../data/market-freshness';
import { readHistory, readPreferences, saveHistory, savePreferences } from '../data/market-storage';
import type { CachedHistory } from '../data/market-storage';
import { formatDisplayTime,displayTimezoneTag,onDisplayTimezoneChange } from '../chart/display-time';
import { installMarketCollection } from './market-collection';
import { installElderPanel } from './elder-panel';
import { installMarketLegend } from './market-legend';
import { describeError } from './network-log';
import { installTickerSearch } from './ticker-search';
import { installTimeframePicker } from './timeframe-picker';
import { installPositionManager } from './position-manager';

const refreshError = 'Не удалось обновить свечи.';
const demoHistory = demoCandles.map(candle => ({ ...candle, volume: 0 }));

interface Selection {
  instrument: Instrument;
  frame: Timeframe;
  key: string;
  history?: CachedHistory;
  selectedCandle?: number;
  checkedAt?: number;
  loading: boolean;
}

export function installMarketScreen(chart: ReturnType<typeof mountChart>) {
  const preferences = readPreferences();
  const positionManager = installPositionManager(chart);
  const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id)! as T;
  $('strategies-open').addEventListener('click', () => {
    $<HTMLDialogElement>('indicators').close();
    $<HTMLDialogElement>('strategies').showModal();
  });
  const hunter = installHunter(chart.harmonic,select);
  installElderPanel(chart, select);
  const legend = installMarketLegend();
  const showFrame = installTimeframePicker(preferences.timeframe, frame => void select(findInstrument(preferences.ticker)!, frame));
  const status = $<HTMLParagraphElement>('market-status');
  const candleTime = $<HTMLTimeElement>('market-candle-time');
  const minuteTime = $<HTMLTimeElement>('market-minute-time');
  const checkTime = $<HTMLTimeElement>('market-check-time');
  const refreshButton = $<HTMLButtonElement>('market-refresh');
  const refreshStamp = $('market-refresh-status');
  const delayBadge = $('market-delay');
  const staleBadge = $('market-stale');
  const closedBadge = $('market-closed');
  const poll = createMarketPoller(error => setStatus(`${refreshError} ${describeError(error)}`));
  let requested: Selection | undefined;
  let displayed: Selection | undefined;
  let demo = false;
  const collection = installMarketCollection(() => requested?.history?.updatedAt, value => {
    poll.setRapid(value);
    setMarketRapid(value);
  });
  const portfolioPoll = createMarketPoller(error => {
    const message = describeError(error);
    if (message) positionManager.setPortfolioMarketError(`Не удалось обновить котировки портфеля. ${message}`);
  });
  // Смена графика не меняет состав портфеля. При изменении открытых тикеров
  // setTask отменяет прежний опрос, в том числе при закрытии последней позиции.
  let portfolio: Instrument[] = [];
  function watchPortfolio(): void {
    const previous = portfolio;
    portfolio = positionManager.openTickers();
    const active = new Set(portfolio.map(instrument => instrument.ticker));
    for (const { ticker } of previous) if (!active.has(ticker)) positionManager.clearPortfolioMarket(ticker);
    portfolioPoll.setTask(portfolio.length ? refreshPortfolioQuotes : undefined, true);
    if (!portfolio.length) positionManager.setPortfolioMarketError();
  }
  positionManager.subscribeOpenTickers(watchPortfolio);
  watchPortfolio();

  async function refreshPortfolioQuotes(signal: AbortSignal): Promise<void> {
    const snapshot = portfolio;
    const version = await loadDataVersion(signal);
    const results = await Promise.allSettled(snapshot.map(async instrument => {
      function apply(page?: MarketPage): void {
        const candle = page?.candles.at(-1);
        if (!page || !candle || signal.aborted) return;
        positionManager.setPortfolioMarket(instrument, { price: candle.close, time: candle.time },
          page.lastMinute, Boolean(moexClosure(page.updatedAt, page.closed)), Date.parse(page.updatedAt) / 1000);
      }
      const key = instrument.ticker + '/1m';
      const cached = await readHistory(key, version);
      if (signal.aborted) return;
      apply(cached);
      apply(await loadMarketPage(instrument, '1m', 'tail', signal, 'no-cache', version));
    }));
    if (signal.aborted) throw signal.reason;
    const failure = results.find(result => result.status === 'rejected');
    if (failure) throw failure.reason;
    positionManager.setPortfolioMarketError();
  }

  function setTime(element: HTMLTimeElement, seconds?: number): void {
    if (seconds === undefined) {
      element.removeAttribute('datetime');
      element.textContent = '—';
      return;
    }
    const date = new Date(seconds * 1000);
    element.dateTime = date.toISOString();
    element.textContent = formatDisplayTime(seconds)+' '+displayTimezoneTag();
  }

  onDisplayTimezoneChange(()=>{for(const el of [candleTime,minuteTime,checkTime])if(el.dateTime)setTime(el,Date.parse(el.dateTime)/1000);});

  function setStatus(message: string): void {
    status.textContent = message;
    status.hidden = !message;
  }

  function setLoading(selection: Selection, loading: boolean): void {
    selection.loading = loading;
    if (requested === selection) refreshButton.disabled = loading;
  }

  function updateQuote(selection: Selection, history: CachedHistory): void {
    hunter(selection.instrument,selection.frame,history);
    chart.setTapeMarket(selection.instrument.ticker, selection.frame, history.updatedAt);
    const last = history.candles.at(-1)!;
    positionManager.setMarket(selection.instrument, { price: last.close, time: last.time });
    const selected = selection.selectedCandle === undefined ? undefined : history.candles.find(candle => candle.time === selection.selectedCandle);
    selection.selectedCandle = selected?.time;
    legend.showQuote(last, history.candles.at(-2), selection.frame);
    legend.showCandle(selected ?? last, Boolean(selected));
    setTime(candleTime, (selected ?? last).time);
    const lastMinute = history.lastMinute ?? (selection.frame === '1m' ? last.time : undefined);
    chart.alertSnapshot(selection.instrument.ticker, lastMinute);
    setTime(minuteTime, lastMinute);
    setTime(checkTime, selection.checkedAt);
    updateSession(selection, history);
  }

  function updateSession(selection: Selection, history: CachedHistory): void {
    const closure = moexClosure(history.updatedAt, history.closed);
    const lastMinute = history.lastMinute ?? (selection.frame === '1m' ? history.candles.at(-1)?.time : undefined);
    const age = lastMinute === undefined ? undefined : Math.max(0, Math.floor((Date.now() / 1000 - lastMinute) / 60));
    delayBadge.hidden = false;
    delayBadge.textContent = age === undefined ? 'возраст неизвестен' : `${age} мин назад`;
    delayBadge.title = 'Возраст начала последней опубликованной минутной свечи';
    const freshness = marketFreshness({ closed: Boolean(closure), lastMinute, updatedAt: history.updatedAt, nowMs: Date.now() });
    staleBadge.hidden = freshness !== 'stale-snapshot' && freshness !== 'quiet-market';
    staleBadge.textContent = freshness === 'stale-snapshot' ? 'Снимок устарел' : 'Давно не было сделок';
    staleBadge.title = freshness === 'stale-snapshot'
      ? 'Последний опубликованный снимок старше 35 минут. Возможен сбой сбора или публикации.'
      : 'Снимок опубликован недавно, но по инструменту давно не было сделок. Это не означает сбой обновления.';
    closedBadge.hidden = !closure;
    closedBadge.textContent = closure === 'hours' ? 'Вне обычных часов торгов' : 'Торги недоступны по снимку';
    closedBadge.title = closure === 'hours' ? 'Оценка по типовым часам МСК, возможны особые сессии' : 'Статус инструмента на момент снимка';
    chart.setCountdown(history.candles.at(-1)!, selection.frame, history);
  }

  function show(selection: Selection, history: CachedHistory): void {
    const previousFirst = displayed === selection ? selection.history?.candles[0]?.time : undefined;
    const position = previousFirst === undefined ? -1 : history.candles.findIndex(candle => candle.time === previousFirst);
    selection.history = history;
    displayed = selection;
    demo = false;
    chart.show(history.candles, selection.frame, position >= 0 ? position : null, selection.instrument.ticker,history.dataVersion);
    legend.showInstrument(selection.instrument);
    updateQuote(selection, history);
    showFrame(selection.frame);
  }

  function applySnapshot(selection: Selection, first: MarketPage): void {
    const current = selection.history?.dataVersion === first.dataVersion ? selection.history : undefined;
    if (current && Date.parse(current.updatedAt) >= Date.parse(first.updatedAt)) return;
    const history = { ...first, nextPage: 1 };
    if (current && displayed === selection && current.candles.at(-1)!.time >= first.candles[0].time) {
      const offset = current.candles.findIndex(candle => candle.time >= first.candles[0].time);
      history.candles = [...current.candles.slice(0, offset), ...first.candles];
      const start = firstChangedCandle(current.candles, history.candles, offset);
      if (start < Math.max(history.candles.length, current.candles.length)) {
        chart.updateTail(current.candles, history.candles, start,history.dataVersion);
      }
      selection.history = history;
      updateQuote(selection, history);
    } else {
      show(selection, history);
    }
    void saveHistory(selection.key, history, history.dataVersion);
  }

  async function refresh(selection: Selection, signal?: AbortSignal, fresh = false): Promise<void> {
    const { instrument, frame, history } = selection;
    const tail = fresh || Boolean(signal && history);
    const cache = fresh ? 'no-store' : 'no-cache';
    try {
      let data = await loadMarketPage(instrument, frame, tail ? 'tail' : 0, signal, cache);
      if (tail && (!history || data.dataVersion !== history.dataVersion || data.candles[0].time > history.candles.at(-1)!.time)) {
        data = await loadMarketPage(instrument, frame, 0, signal, cache);
      }
      if (signal?.aborted) throw signal.reason;
      if (requested === selection) {
        applySnapshot(selection, data);
        collection.observeSnapshot(selection.history?.updatedAt ?? data.updatedAt);
      }
    } finally {
      if (requested === selection) {
        selection.checkedAt = Date.now() / 1000;
        if (!displayed || displayed === selection) setTime(checkTime, selection.checkedAt);
      }
    }
  }

  refreshButton.addEventListener('click', async () => {
    const selection = requested;
    if (!selection || selection.loading) return;
    setLoading(selection, true);
    refreshStamp.textContent = 'Обновляем…';
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(new DOMException('Истекло время ожидания.', 'TimeoutError')), 10_000);
    try {
      await refresh(selection, controller.signal, true);
      if (requested === selection) {
        refreshStamp.textContent = '';
        setStatus('');
      }
    } catch (error) {
      if (requested === selection) {
        refreshStamp.textContent = '';
        setStatus(`${refreshError} ${controller.signal.aborted ? 'Истекло время ожидания.' : describeError(error)}`);
      }
    } finally {
      window.clearTimeout(timeout);
      chart.checkAlerts();
      setLoading(selection, false);
    }
  });

  async function select(instrument: Instrument, frame: Timeframe): Promise<void> {
    const key = `${instrument.ticker}/${frame}${usesMinuteGrid(frame) ? `@${minuteGridVersion}` : ''}`;
    if (requested?.key === key && requested.loading) return;
    if (requested?.key === key && displayed === requested && status.hidden) return;

    poll.setTask();
    refreshStamp.textContent = '';
    preferences.ticker = instrument.ticker;
    preferences.timeframe = frame;
    savePreferences(preferences);
    const selection: Selection = { instrument, frame, key, loading: true };
    requested = selection;
    setLoading(selection, true);
    if (!displayed) {
      legend.showInstrument(instrument);
      showFrame(frame);
    }
    setStatus(`Загрузка ${instrument.ticker} · ${frame}…`);

    try {
      const cached = await readHistory(key);
      if (requested !== selection) return;
      if (cached?.candles.length) {
        show(selection, cached);
        setStatus('');
      }
      await refresh(selection);
      if (requested === selection) setStatus('');
    } catch (error) {
      if (requested !== selection) return;
      if (!displayed) {
        demo = true;
        chart.setTapeMarket(undefined, 'D');
        chart.show(demoHistory, 'D', null);
        const last = demoHistory.at(-1)!;
        legend.showCandle(last);
        setTime(candleTime, last.time);
        showFrame('D');
      }
      setStatus(`${instrument.ticker} · ${frame}. ${describeError(error)}`);
    } finally {
      setLoading(selection, false);
      if (requested === selection) poll.setTask(async signal => {
        if (selection.loading) return;
        const recovering = !selection.history;
        setLoading(selection, true);
        try {
          await refresh(selection, signal, collection.isWaiting());
          if (recovering || status.textContent?.startsWith(refreshError)) setStatus('');
        } finally {
          setLoading(selection, false);
        }
      });
    }
  }

  async function loadEarlier(): Promise<void> {
    const selection = requested;
    let history = selection?.history;
    if (!selection || selection !== displayed || selection.loading || !history || history.nextPage >= history.pages) return;
    setLoading(selection, true);
    setStatus('Загрузка ранних свечей…');

    try {
      const firstTime = history.candles[0].time;
      while (history.nextPage < history.pages) {
        const page = await loadMarketPage(selection.instrument, selection.frame, history.nextPage);
        if (requested !== selection) return;
        if (page.dataVersion !== history.dataVersion || page.updatedAt !== history.updatedAt) {
          await refresh(selection);
          break;
        }

        history = {
          ...history,
          nextPage: history.nextPage + 1,
          candles: combineCandles(page.candles, history.candles),
        };
        if (history.candles[0].time < firstTime) break;
      }
      if (requested !== selection) return;
      if (history.updatedAt === selection.history?.updatedAt) {
        show(selection, history);
        void saveHistory(selection.key, history, history.dataVersion);
      }
      setStatus('');
    } catch (error) {
      if (requested === selection) setStatus(describeError(error));
    } finally {
      setLoading(selection, false);
    }
  }

  installTickerSearch(preferences, instrument => void select(instrument, preferences.timeframe), () => savePreferences(preferences));
  window.addEventListener('pricesketch-focus-alert', async event => {
    const {ticker,id,frame,time} = (event as CustomEvent).detail;
    const instrument = findInstrument(ticker);
    if (!instrument) return;
    document.querySelector<HTMLButtonElement>('#workspace-primary-head:not([hidden]) button')?.click();
    const target = frame ?? preferences.timeframe;
    await select(instrument,target);
    const selection = displayed;
    if (!selection || selection.instrument.ticker !== ticker || selection.frame !== target) return;
    while (selection.history && time < selection.history.candles[0].time) {
      const first = selection.history.candles[0].time;
      await loadEarlier();
      if (selection !== displayed || selection !== requested) return;
      if (selection.history.candles[0].time >= first) break;
    }
    if (!await chart.focusAlert(id,time)) setStatus('Исходный объект оповещения не найден.');
  });
  chart.onNearStart(() => void loadEarlier());
  chart.onCandleSelection(candle => {
    if (displayed) {
      if (displayed.selectedCandle === candle?.time) return;
      displayed.selectedCandle = candle?.time;
    }
    const shown = candle ?? displayed?.history?.candles.at(-1) ?? (demo ? demoHistory.at(-1) : undefined);
    legend.showCandle(shown, Boolean(candle));
    setTime(candleTime, shown?.time);
  });
  function refreshSession(): void {
    if (!document.hidden && displayed?.history) updateSession(displayed, displayed.history);
  }
  document.addEventListener('visibilitychange', refreshSession);
  window.setInterval(refreshSession, 30_000);
  void select(findInstrument(preferences.ticker)!, preferences.timeframe);
  return positionManager;
}
