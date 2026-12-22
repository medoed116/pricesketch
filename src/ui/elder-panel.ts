import type { mountChart, ChartMarketState } from '../chart/candlesticks';
import { elderScanSignal, elderWarmupBars } from '../chart/elder-signals';
import type { ElderContext, ElderOscillator, ElderSignal } from '../chart/elder-signals';
import { installElderHistory } from './elder-history';
import { instruments, intradaySeconds, timeframes } from '../data/instruments';
import type { Instrument, Timeframe } from '../data/instruments';
import { loadDataVersion, loadMarketPage } from '../data/market';
import type { MoexCandle } from '../data/moex';
import './elder-panel.css';
import {ElderHtfCache} from './elder-htf-cache';
import { smcChartInput } from '../chart/smc-view';
import { priceStep } from '../drawings/price-labels';
export const elderHigherFrames:Partial<Record<Timeframe,Timeframe>>={'1m':'5m','5m':'30m','10m':'1h','15m':'1h','30m':'3h','1h':'D','3h':'D','4h':'D',D:'W',W:'M'};


const preferenceKey = 'pricesketch.elder.oscillator';
const stylePreferenceKey = 'pricesketch.elder.trading-style';
const flatPreferenceKey = 'pricesketch.elder.flat-filter';
const scanInterval = 30_000;
const price = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 8 });
type TradingStyle = 'intraday' | 'swing';
const styleFrames: Record<TradingStyle, Timeframe[]> = {
  intraday: timeframes.filter(frame => (intradaySeconds[frame] ?? 0) >= 300 && (intradaySeconds[frame] ?? Infinity) <= 3600),
  swing: timeframes.filter(frame => ['1h', '3h', '4h', 'D'].includes(frame)),
};
const styleNames: Record<TradingStyle, string> = { intraday: 'Внутри дня', swing: 'Неделя (свинг)' };
type ScanRow = { dataVersion?:number; instrument: Instrument; timeframe: Timeframe; signal: ElderSignal; candles: MoexCandle[]; historical: boolean; flatFiltered: boolean; ready: boolean; warmup: number };

export function installElderPanel(chart: ReturnType<typeof mountChart>, select: (instrument: Instrument, frame: Timeframe) => Promise<void>): void {
  document.querySelector<HTMLButtonElement>('#elder-open')!.addEventListener('click', () => {
    document.querySelector<HTMLDialogElement>('#strategies')!.close();
    dialog.showModal();
    applyCurrent(current);
  });

  const dialog = document.createElement('dialog');
  dialog.className = 'drawing-style elder-sheet';
  dialog.setAttribute('aria-labelledby', 'elder-title');
  dialog.innerHTML = `
    <div class="elder-modes" role="group" aria-label="Стиль торговли">
        <button type="button" data-style="intraday" aria-pressed="true">Внутри дня</button>
        <button type="button" data-style="swing" aria-pressed="false">Неделя (свинг)</button>
      </div>
    <header class="debug-heading"><h2 id="elder-title">Три экрана Элдера</h2>
      <div class="elder-head-actions"><button type="button" data-action="collapse" aria-label="Свернуть панель">−</button>
      <button type="button" class="debug-close" data-action="close" aria-label="Закрыть">×</button></div>
    </header>
    <nav class="elder-tabs" role="tablist" aria-label="Режим панели">
      <button type="button" role="tab" aria-selected="true" data-tab="scanner">Сканер</button>
      <button type="button" role="tab" aria-selected="false" data-tab="history">История</button>
    </nav>
    <label class="elder-flat-filter"><input type="checkbox"> Фильтр боковика</label>
    <section class="elder-scanner" data-panel="scanner">
    <div class="elder-controls">
      <label>Осциллятор <select aria-label="Осциллятор">
        <option value="stochastic">Stochastic (5,3)</option><option value="force">Force Index (2)</option>
      </select></label>
      <button type="button" data-action="start">Запустить обход</button>
      <button type="button" data-action="stop" disabled>Остановить</button>
    </div>
    <div class="elder-controls elder-parameters">
      <label><input type="checkbox" data-option="showForce"> Force Index на графике</label>
      <label><input type="checkbox" data-option="showImpulse"> HTF Impulse на свечах</label>
      <label>Старший таймфрейм <select data-option="higherFrame"><option value="auto">Авто (явная карта)</option>${timeframes.map(f=>`<option>${f}</option>`).join('')}</select></label>
      <label>HTF MACD <select data-option="screenRule"><option value="slope">Наклон гистограммы</option><option value="sign">Знак гистограммы (проектный)</option></select></label>
      <label>Force Index <select data-option="forcePeriod"><option value="2">EMA2</option><option value="13">EMA13</option></select></label>
      <label><input type="checkbox" data-option="impulseFilter"> Фильтр Impulse System (HTF)</label>
      <label>Цвет покупки <input type="color" data-option="buyColor" value="#36c8a5"></label>
      <label>Цвет продажи <input type="color" data-option="sellColor" value="#ef7083"></label>
    </div>
    <p class="elder-summary" role="status">Выберите инструмент или запустите обход.</p>
    <p class="elder-method">Экспериментальная формализация Triple Screen; авторская сверка неполна. Настоящий HTF: EMA13, MACD12/26/9; без доступного старшего ряда — WAIT. Impulse: наклон EMA13 и гистограммы. Pullback и последующий пробой — разные закрытые бары. Фильтр боковика, стоп20 и TP1,5R — проектные эвристики. История загруженных данных не воспроизводит фактические задержки прошлых торгов.</p>
    <div class="elder-list"><div class="elder-list-head"><span>Инструмент · период</span><span>Сигнал</span><span>Вход · стоп</span></div><ul></ul></div>
    </section>`;
  document.body.append(dialog);

  const badge = document.createElement('button');
  badge.type = 'button';
  badge.className = 'elder-badge';
  badge.textContent = 'Элдер';
  badge.hidden = true;
  badge.addEventListener('click', () => { badge.hidden = true; dialog.showModal(); });
  document.body.append(badge);

  const summary = dialog.querySelector<HTMLElement>('.elder-summary')!;
  const list = dialog.querySelector<HTMLUListElement>('.elder-list ul')!;
  const oscillatorSelect = dialog.querySelector<HTMLSelectElement>('select')!;
  const startButton = dialog.querySelector<HTMLButtonElement>('[data-action="start"]')!;
  const stopButton = dialog.querySelector<HTMLButtonElement>('[data-action="stop"]')!;
  const flatFilterInput = dialog.querySelector<HTMLInputElement>('.elder-flat-filter input')!;
  const styleButtons = [...dialog.querySelectorAll<HTMLButtonElement>('[data-style]')];
  const settingsKey='pricesketch.elder.author-options';
  const fields=[...dialog.querySelectorAll<HTMLInputElement|HTMLSelectElement>('[data-option]')];
  try { const saved=JSON.parse(localStorage.getItem(settingsKey)??'{}');for(const f of fields){const v=saved[f.dataset.option!];if(v!==undefined){if(f instanceof HTMLInputElement&&f.type==='checkbox')f.checked=v===true;else f.value=String(v);}}}catch{/* Сохраняем прежние значения. */}
  const option=(name:string)=>fields.find(f=>f.dataset.option===name)!;
  function higherFrame(frame:Timeframe):Timeframe|undefined {const selected=option('higherFrame').value;return selected==='auto'?elderHigherFrames[frame]:timeframes.indexOf(selected as Timeframe)>timeframes.indexOf(frame)?selected as Timeframe:undefined;}
  let observedVersion:number|undefined;
  const higher=new ElderHtfCache(refreshResults);
  let currentLoad:AbortController|undefined;
  function observeVersion(version:number|undefined):void {
    // dataVersion монотонно растёт. Поздний старый snapshot не понижает контекст сессии.
    if(version!==undefined&&(observedVersion===undefined||version>observedVersion)){observedVersion=version;higher.setVersion(version);}
  }
  const htfKey=(instrument:Instrument,frame:Timeframe,htf=higherFrame(frame))=>instrument.ticker+'/'+frame+'/'+htf;
  function contextFor(instrument:Instrument,frame:Timeframe,candles:MoexCandle[],version?:number):ElderContext|undefined {
    const htfFrame=higherFrame(frame),data=higher.read(htfKey(instrument,frame,htfFrame),version);
    if(!htfFrame||!data)return;
    const now=Date.now()/1000,tick=priceStep(instrument.ticker)??.01;
    const ltf={...smcChartInput(candles,instrument.ticker,frame,tick,0,now),version:String(version)};
    const raw=smcChartInput(data.candles,instrument.ticker,htfFrame,tick,0,now);
    const htf={...raw,version:String(version),bars:raw.bars.map(b=>({...b,availableAt:data.receivedAt}))};
    return {ltf,htf,screenRule:option('screenRule').value==='sign'?'sign':'slope',forcePeriod:Number(option('forcePeriod').value),impulseFilter:(option('impulseFilter') as HTMLInputElement).checked};
  }
  async function loadHigher(instrument:Instrument,frame:Timeframe,sourceVersion:number|undefined,signal:AbortSignal,versionHint?:number):Promise<boolean> {
    const htf=higherFrame(frame);
    if(!htf){refreshResults();return false;}
    const ticket=higher.begin(htfKey(instrument,frame,htf));
    const cancel=()=>higher.fail(ticket);
    signal.addEventListener('abort',cancel,{once:true});
    try {
      if(signal.aborted){cancel();return false;}
      const version=versionHint??await loadDataVersion(signal);
      if(signal.aborted||!higher.current(ticket))return false;
      observeVersion(version);
      if(sourceVersion!==version||sourceVersion!==ticket.version||!higher.current(ticket))throw new Error('HTF data version mismatch');
      const page=await loadMarketPage(instrument,htf,0,signal,'no-cache',version);
      if(signal.aborted)return false;
      return higher.complete(ticket,page.dataVersion,page.candles,Date.now()/1000);
    }catch(error){higher.fail(ticket);throw error;}
    finally{signal.removeEventListener('abort',cancel);}
  }
  const rows = new Map<string, ScanRow>();
  const lastSeen = new Map<string, number>();
  let current: ChartMarketState = { timeframe: '1h', candles: [] };
  let scanController: AbortController | undefined;
  let restartRequested = false;
  let tradingStyle: TradingStyle = 'intraday';
  let collapseRequested = false;
  let audio: AudioContext | undefined;
  let titleTimer = 0;
  const originalTitle = document.title;
  const updateHistory = installElderHistory(dialog, chart, () => oscillatorSelect.value as ElderOscillator, () => flatFilterInput.checked, state=>{const instrument=instruments.find(i=>i.ticker===state.ticker);return instrument?contextFor(instrument,state.timeframe,state.candles,state.dataVersion):undefined;},()=>({buyColor:option('buyColor').value,sellColor:option('sellColor').value,showForce:(option('showForce') as HTMLInputElement).checked,showImpulse:(option('showImpulse') as HTMLInputElement).checked}));
  const tabButtons = [...dialog.querySelectorAll<HTMLButtonElement>('[data-tab]')];
  for (const button of tabButtons) button.addEventListener('click', () => {
    const tab = button.dataset.tab;
    for (const item of tabButtons) item.setAttribute('aria-selected', String(item === button));
    for (const panel of dialog.querySelectorAll<HTMLElement>('[data-panel]')) panel.hidden = panel.dataset.panel !== tab;
  });

  try { oscillatorSelect.value = localStorage.getItem(preferenceKey) === 'force' ? 'force' : 'stochastic'; } catch { /* Используется осциллятор по умолчанию. */ }
  try { tradingStyle = localStorage.getItem(stylePreferenceKey) === 'swing' ? 'swing' : 'intraday'; } catch { /* Используется режим по умолчанию. */ }
  try { flatFilterInput.checked = localStorage.getItem(flatPreferenceKey) !== 'false'; } catch { flatFilterInput.checked = true; }

  const stateKey = (ticker: string, frame: Timeframe) => `${ticker}/${frame}`;
  function displayPrice(value?: number): string { return value === undefined ? '—' : price.format(value); }
  function visibleFrames(): Timeframe[] { return styleFrames[tradingStyle]; }
  function signalFor(candles: MoexCandle[], instrument?:Instrument, frame?:Timeframe,version?:number): Pick<ScanRow, 'signal'|'historical'|'flatFiltered'|'ready'|'warmup'> {
    const result = elderScanSignal(candles, oscillatorSelect.value as ElderOscillator, flatFilterInput.checked,instrument&&frame?contextFor(instrument,frame,candles,version):undefined);
    const { historical, flatFiltered, ready, warmup, ...signal } = result;
    return { signal, historical, flatFiltered, ready, warmup };
  }

  function updateStyleButtons(): void {
    for (const button of styleButtons) button.setAttribute('aria-pressed', String(button.dataset.style === tradingStyle));
  }

  function refreshModeRows(): void {
    const frames = visibleFrames();
    for (const [key, row] of rows) if (!frames.includes(row.timeframe)) rows.delete(key);
    const instrument = instruments.find(candidate => candidate.ticker === current.ticker);
    if (instrument && frames.includes(current.timeframe) && current.candles.length) {
      rows.set(stateKey(instrument.ticker, current.timeframe), {
        instrument, timeframe: current.timeframe, candles: current.candles,dataVersion:current.dataVersion, ...signalFor(current.candles,instrument,current.timeframe,current.dataVersion),
      });
    }
    renderRows();
    summary.textContent = scanController
      ? `Обход (${styleNames[tradingStyle]}): 0 из ${instruments.length * frames.length}`
      : `${rows.size} строк · ${styleNames[tradingStyle]}`;
  }

  updateStyleButtons();
  for (const button of styleButtons) button.addEventListener('click', () => {
    const nextStyle = button.dataset.style as TradingStyle;
    if (nextStyle === tradingStyle) return;
    tradingStyle = nextStyle;
    try { localStorage.setItem(stylePreferenceKey, tradingStyle); } catch { /* Выбор действует до закрытия страницы. */ }
    updateStyleButtons();
    refreshModeRows();
    if (scanController) {
      restartRequested = true;
      scanController.abort();
    }
  });

  oscillatorSelect.addEventListener('change', () => {
    try { localStorage.setItem(preferenceKey, oscillatorSelect.value); } catch { /* Выбор действует до закрытия страницы. */ }
    for (const row of rows.values()) Object.assign(row, signalFor(row.candles,row.instrument,row.timeframe,row.dataVersion));
    renderRows();
    updateHistory(current);
  });

  flatFilterInput.addEventListener('change', () => {
    try { localStorage.setItem(flatPreferenceKey, String(flatFilterInput.checked)); } catch { /* Выбор действует до закрытия страницы. */ }
    for (const row of rows.values()) Object.assign(row, signalFor(row.candles,row.instrument,row.timeframe,row.dataVersion));
    renderRows();
    updateHistory(current);
  });

  function showAlert(row: ScanRow): void {
    if (row.signal.status !== 'STRONG BUY' && row.signal.status !== 'STRONG SELL') return;
    summary.textContent = `${row.signal.status} · ${row.instrument.ticker} · ${row.timeframe}`;
    const heading = dialog.querySelector<HTMLElement>('.debug-heading')!;
    heading.classList.remove('elder-flash');
    void heading.offsetWidth;
    heading.classList.add('elder-flash');
    window.clearTimeout(titleTimer);
    document.title = `● ${row.signal.status} · pricesketch`;
    titleTimer = window.setTimeout(() => { document.title = originalTitle; }, 8_000);
    if (audio?.state === 'running') {
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      oscillator.frequency.value = row.signal.status === 'STRONG BUY' ? 880 : 440;
      gain.gain.setValueAtTime(0.0001, audio.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.15, audio.currentTime + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.3);
      oscillator.connect(gain).connect(audio.destination);
      oscillator.start();
      oscillator.stop(audio.currentTime + 0.32);
    }
  }

  function updateRow(instrument: Instrument, timeframe: Timeframe, candles: MoexCandle[], notify: boolean,dataVersion?:number): void {
    const key = stateKey(instrument.ticker, timeframe);
    const computed = signalFor(candles,instrument,timeframe,dataVersion);
    const { signal } = computed;
    const seen = lastSeen.get(key);
    const row = { instrument, timeframe, candles, dataVersion,...computed };
    rows.set(key, row);
    if (notify && seen !== undefined && signal.candleTime > seen
      && (signal.status === 'STRONG BUY' || signal.status === 'STRONG SELL')) showAlert(row);
    if (notify && signal.candleTime > (seen ?? 0)) lastSeen.set(key, signal.candleTime);
    renderRows();
  }

  function renderRows(): void {
    list.replaceChildren();
    const ordered = [...rows.values()].sort((a, b) => {
      const priority = (status: ElderSignal['status']) => status === 'STRONG BUY' || status === 'STRONG SELL' ? 0 : status === 'EARLY BUY' ? 1 : 2;
      return priority(a.signal.status) - priority(b.signal.status)
        || a.instrument.ticker.localeCompare(b.instrument.ticker)
        || visibleFrames().indexOf(a.timeframe) - visibleFrames().indexOf(b.timeframe);
    });
    for (const row of ordered) {
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `elder-row elder-${row.signal.status.toLowerCase().replace(' ', '-')}`;
      const signalTime = row.historical ? new Date(row.signal.candleTime * 1000).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
      const note = row.historical ? `Срабатывание · ${signalTime}` : row.signal.status === 'WAIT' && !row.ready ? `Нужны ≥${row.warmup} закрытых HTF; без HTF — WAIT` : row.signal.status === 'WAIT' && row.flatFiltered ? 'Отфильтровано: боковик' : '';
      button.innerHTML = `<span>${row.instrument.ticker} <small>${row.timeframe}</small></span>
        <span class="elder-row-signal"><strong>${row.signal.status}</strong>${note ? `<small>${note}</small>` : ''}</span>
        <span>${row.signal.entry === undefined ? '—' : `${displayPrice(row.signal.entry)} · ${displayPrice(row.signal.stop)}`}</span>`;
      button.addEventListener('click', () => {
        void (async () => {
          await select(row.instrument, row.timeframe);
          if (row.signal.status !== 'WAIT') chart.focusCandle(row.signal.candleTime);
        })();
      });
      item.append(button);
      list.append(item);
    }
  }

  /** Обновляет только представление; не инициирует запросы и не использует last-known HTF. */
  function refreshResults(changedKey?:string):void {
    for(const row of rows.values())if(changedKey===undefined||htfKey(row.instrument,row.timeframe)===changedKey)Object.assign(row,signalFor(row.candles,row.instrument,row.timeframe,row.dataVersion));
    const instrument=instruments.find(i=>i.ticker===current.ticker);
    const currentChanged=changedKey===undefined||!!instrument&&htfKey(instrument,current.timeframe)===changedKey;
    if(instrument&&current.candles.length&&currentChanged)updateRow(instrument,current.timeframe,current.candles,false,current.dataVersion);
    else renderRows();
    if(!currentChanged)return;
    updateHistory(current);
    if(!instrument||!contextFor(instrument,current.timeframe,current.candles,current.dataVersion)){
      summary.textContent='HTF недоступен или обновляется — WAIT';
      window.clearTimeout(titleTimer);document.title=originalTitle;dialog.querySelector('.debug-heading')?.classList.remove('elder-flash');
    }
  }
  function applyCurrent(state: ChartMarketState): void {
    currentLoad?.abort();
    current=state;
    observeVersion(state.dataVersion);
    const instrument=instruments.find(i=>i.ticker===state.ticker);
    const active=dialog.open||!badge.hidden||(option('showForce') as HTMLInputElement).checked||(option('showImpulse') as HTMLInputElement).checked||dialog.querySelector<HTMLInputElement>('.elder-markers input')?.checked;
    if(!instrument||!active){higher.invalidateAll();refreshResults();return;}
    const controller=currentLoad=new AbortController(),captured=state;
    void loadHigher(instrument,state.timeframe,state.dataVersion,controller.signal).then(loaded=>{
      if(controller.signal.aborted||current!==captured)return;
      refreshResults();summary.textContent=loaded?`${instrument.ticker} · ${state.timeframe} → ${higherFrame(state.timeframe)}`:'HTF недоступен — WAIT';
    }).catch(()=>{if(!controller.signal.aborted&&current===captured){refreshResults();summary.textContent='HTF недоступен — WAIT';}});
  }

  async function scan(signal: AbortSignal): Promise<void> {
    higher.invalidateAll();
    const frames = visibleFrames();
    const jobs = instruments.flatMap(instrument => frames.map(timeframe => ({ instrument, timeframe })));
    let next = 0;
    let completed = 0;
    const version = await loadDataVersion(signal);
    observeVersion(version);
    summary.textContent = `Обход (${styleNames[tradingStyle]}): 0 из ${jobs.length}`;
    async function worker(): Promise<void> {
      while (!signal.aborted) {
        const job = jobs[next++];
        if (!job) return;
        const { instrument, timeframe } = job;
        const pending=higher.begin(htfKey(instrument,timeframe));
        try {
          const candles = current.ticker === instrument.ticker && current.timeframe === timeframe && current.dataVersion===version && current.candles.length - 1 >= elderWarmupBars
            ? current.candles
            : (await loadMarketPage(instrument, timeframe, 0, signal, 'no-cache', version)).candles;
          if (signal.aborted) return;
          await loadHigher(instrument,timeframe,version,signal,version);
          if(signal.aborted)return;
          updateRow(instrument, timeframe, candles, true,version);
        } catch {
          higher.fail(pending);
          if (signal.aborted) return;
          const row=rows.get(stateKey(instrument.ticker,timeframe));if(row)Object.assign(row,signalFor(row.candles,instrument,timeframe,row.dataVersion));
          refreshResults();
        }
        completed++;
        summary.textContent = `Обход (${styleNames[tradingStyle]}): ${completed} из ${jobs.length}`;
        renderRows();
      }
    }
    await Promise.all([worker(), worker(), worker()]);
  }

  async function runLoop(controller: AbortController): Promise<void> {
    while (!controller.signal.aborted && (dialog.open || !badge.hidden)) {
      try { await scan(controller.signal); } catch { if (!controller.signal.aborted) {higher.invalidateAll();summary.textContent = 'Данные HTF недоступны — WAIT';} }
      if (controller.signal.aborted || (!dialog.open && badge.hidden)) return;
      await new Promise<void>(resolve => {
        const timer = window.setTimeout(done, scanInterval);
        function done(): void {
          window.clearTimeout(timer);
          controller.signal.removeEventListener('abort', done);
          resolve();
        }
        controller.signal.addEventListener('abort', done, { once: true });
      });
    }
  }

  function startScan(): void {
    if (scanController) return;
    audio ??= new AudioContext();
    void audio.resume();
    const controller = new AbortController();
    scanController = controller;
    startButton.disabled = true;
    stopButton.disabled = false;
    void runLoop(controller).finally(() => {
      if (scanController === controller) {
        scanController = undefined;
        startButton.disabled = false;
        stopButton.disabled = true;
      }
      if (restartRequested) {
        restartRequested = false;
        if (dialog.open || !badge.hidden) startScan();
      }
    });
  }
  startButton.addEventListener('click', startScan);
  stopButton.addEventListener('click', () => { restartRequested = false; scanController?.abort(); });
  dialog.querySelector<HTMLButtonElement>('[data-action="collapse"]')!.addEventListener('click', () => {
    badge.hidden = false;
    collapseRequested = true;
    dialog.close();
  });
  dialog.querySelector<HTMLButtonElement>('[data-action="close"]')!.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    currentLoad?.abort();
    if (collapseRequested) collapseRequested = false;
    else { restartRequested = false; scanController?.abort(); }
  });
  for(const field of fields)field.addEventListener('change',()=>{
    if(field.dataset.option==='higherFrame'){higher.invalidateAll();currentLoad?.abort();}
    const saved=Object.fromEntries(fields.map(f=>[f.dataset.option,f instanceof HTMLInputElement&&f.type==='checkbox'?f.checked:f.value]));
    try{localStorage.setItem(settingsKey,JSON.stringify(saved));}catch{/* Настройки сессии. */}
    dialog.style.setProperty('--elder-buy',option('buyColor').value);dialog.style.setProperty('--elder-sell',option('sellColor').value);
    for(const row of rows.values())Object.assign(row,signalFor(row.candles,row.instrument,row.timeframe,row.dataVersion));renderRows();applyCurrent(current);
  });
  dialog.style.setProperty('--elder-buy',option('buyColor').value);dialog.style.setProperty('--elder-sell',option('sellColor').value);
  chart.subscribeMarketState(applyCurrent);
}
