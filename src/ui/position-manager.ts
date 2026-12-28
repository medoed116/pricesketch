import {
  aggregateClosedSlices, allocateEntryFee, applyPartialClose, calculateManualEntry, calculateNotional,
  calculatePnlPercent, calculatePositionPortfolio, openPositionRecord,
  pointValue, recalculateClosedSlice, remainingEntryFee, DEFAULT_FEE_CONFIG, resolveSideFeeBreakdown,
} from '../position-engine/index';
import type { InstrumentSpec, PositionRecord } from '../position-engine/index';
import { findInstrument } from '../data/instruments';
import type { Instrument } from '../data/instruments';
import type { mountChart } from '../chart/candlesticks';
import type { Drawing, DrawingPoint } from '../drawings/model';
import { resolveFinancialSelection,isPromotableLine,isEditablePortfolioLine,validFinancialAnchor } from '../drawings/financial-selection';
import { loadPositionPortfolio, savePositionPortfolio } from '../storage/position-portfolio';
import type { PositionPortfolioState, StorageLike, TradeJournalEntry } from '../storage/position-portfolio';
import { reconcilePositionJournal, validateCloseTimestamp, retimeJournalEntry } from '../storage/position-transactions';
import type { PositionLineAction, PositionLineActionResult } from '../drawings/position-line-actions';
import { displayDateTimeLocal, displayDateTimeToUnix, displayTimezone, displayTimezoneTag, onDisplayTimezoneChange } from '../chart/display-time';
import { exportPositionBackup, restoreRawPositionBackup } from '../storage/position-portfolio';
import { exportDrawings, saveDrawings } from '../storage/drawings';
import { emptyDocument } from '../drawings/model';
import type { DrawingDocument } from '../drawings/model';
import { planLocalPortfolioImport } from '../storage/local-portfolio-import';
import type { LocalPortfolioImportPlan } from '../storage/local-portfolio-import';

const modalMarkup = `
<dialog id="position-manager" class="position-manager" aria-labelledby="position-manager-title">

  <p class="position-status" id="position-status" role="status" aria-live="polite"></p>
  <p class="position-status" id="position-market-status" role="status" aria-live="polite"></p>
  <div class="position-panels">
    <section data-position-panel="entry">
      <form id="position-entry-form" class="position-form">
        <div class="position-grid">
          <label class="position-ticker-row"><span class="position-field-caption">Тикер</span><output id="position-ticker">—</output></label>
          <label><span class="position-field-caption">Цена входа</span><input id="position-entry-price" type="number" min="0" step="any" inputmode="decimal" required></label>
          <label><span class="position-field-caption">Направление</span><select id="position-direction"><option value="long">Long</option><option value="short">Short</option></select></label>
          <label><span class="position-field-caption">Количество контрактов / лотов</span><input id="position-qty" type="number" min="1" step="1" inputmode="numeric" required></label>
          <label><span class="position-field-caption">Дата и время входа <small id="position-timezone"></small></span><input id="position-opened-at" type="datetime-local" step="1" required></label>
          <label><span class="position-field-caption">Стоимость шага, ₽</span><input id="position-tick-value" type="number" min="0" step="any" inputmode="decimal" required></label>
          <label><span class="position-field-caption">Шаг цены</span><input id="position-tick-size" type="number" min="0" step="any" inputmode="decimal" required></label>
          <label><span class="position-field-caption">ГО на контракт / лот, ₽</span><input id="position-go" type="number" min="0" step="any" inputmode="decimal" placeholder="Не задано"></label>
          <label><span class="position-field-caption">Размер лота (справочно)</span><input id="position-lot-size" type="number" min="0" step="any" inputmode="decimal" required></label>
          <label><span class="position-field-caption">Комиссия биржи, ₽ за сторону</span><input id="position-exchange-fee" type="number" min="0" step="any" inputmode="decimal" value="0"></label>
          <label><span class="position-field-caption">Комиссия брокера, % за сторону</span><input id="position-broker-pct" type="number" min="0" max="99.999" step="any" inputmode="decimal" value="0"></label>
        </div>
        <fieldset class="position-link-options"><legend>Линия данных на графике</legend>
          <label class="position-check"><input id="position-link-line" type="checkbox" checked> Создать связанную линию данных</label>
          <label class="position-check"><input id="position-auto-follow" type="checkbox"> Следовать за ценой</label>
          <label>Баров левее последнего<input id="position-follow-offset" type="number" min="0" step="1" value="0" inputmode="numeric"></label>
        </fieldset>
        <div class="position-actions"><button id="position-submit" class="position-primary" type="submit">Открыть позицию</button><button id="position-cancel-edit" class="position-secondary" type="button" hidden>Отмена</button></div>
      </form>
    </section>
    <section data-position-panel="open" hidden>
      <div class="position-open-account-internal" hidden><label>Начальный депозит, ₽<input id="position-initial-deposit" type="number" min="0" step="any" inputmode="decimal" value="0"></label></div>
      <button id="position-import-open" class="position-secondary" type="button">Импорт позиций</button>
      <input id="position-import-file" type="file" accept="application/json,.json" hidden>
      <section id="position-import-preview" class="position-card" hidden aria-live="polite"></section>
      <div id="position-account" class="position-account" hidden></div>
      <label class="position-check position-average"><input id="position-average-line" type="checkbox"> Линия средней цены на графике</label>
      <div id="open-position-list" class="position-list"></div>
    </section>
    <section data-position-panel="journal" hidden>
      <details class="position-journal-summary"><summary>Финансовая сводка</summary><div class="position-deposit"><label>Начальный депозит, ₽<input id="journal-initial-deposit" type="number" min="0" step="any" inputmode="decimal" value="0"></label></div>
      <div id="journal-account" class="position-account"></div></details>
      <div id="trade-journal-list" class="position-list"></div>
    </section>
  </div>
  <nav class="position-tabs" aria-label="Разделы торговли">
    <button type="button" data-position-tab="entry" aria-pressed="true">Открыть</button>
    <button type="button" data-position-tab="open" aria-pressed="false">Позиции</button>
    <button type="button" data-position-tab="journal" aria-pressed="false">Журнал</button>
  </nav>
  <footer class="debug-heading position-footer"><h2 id="position-manager-title">Позиции и журнал</h2><form method="dialog"><button class="debug-close" aria-label="Закрыть">×</button></form></footer>
</dialog>`;

type ChartBridge = Pick<ReturnType<typeof mountChart>,
  'setShowAverageEntryLine' | 'subscribePositionDrawings' | 'syncPositionProjection'
  | 'subscribePositionLineActions' | 'canPromoteAuxiliaryLine' | 'canMoveAuxiliaryPosition' | 'moveAuxiliaryPositionEnd'>;

type Quote = { price: number; time: number };
const memoryStorage = new Map<string, string>();
const volatileStorage: StorageLike = {
  getItem: key => memoryStorage.get(key) ?? null,
  setItem: (key, value) => { memoryStorage.set(key, value); },
  removeItem: key => { memoryStorage.delete(key); },
};

const byId = <T extends HTMLElement>(id: string): T => document.getElementById(id)! as T;
const numberValue = (id: string): number | undefined => {
  const input = byId<HTMLInputElement>(id);
  if (input.value.trim() === '') return undefined;
  return Number.isFinite(input.valueAsNumber) ? input.valueAsNumber : undefined;
};
const money = (value: number | null | undefined): string => value === null || value === undefined || !Number.isFinite(value)
  ? '—' : `${value.toLocaleString('ru-RU', { maximumFractionDigits: 2 })} ₽`;
const priceText = (value: number | null | undefined): string => value === null || value === undefined || !Number.isFinite(value)
  ? '—' : value.toLocaleString('ru-RU', { maximumFractionDigits: 8 });
const percent = (value: number | null | undefined): string => value === null || value === undefined || !Number.isFinite(value)
  ? '—' : `${value.toLocaleString('ru-RU', { maximumFractionDigits: 2 })}%`;

function specForInstrument(instrument: Instrument, stored?: InstrumentSpec, defaultFee = DEFAULT_FEE_CONFIG): InstrumentSpec {
  if (stored) return { ...stored, ticker: instrument.ticker, fee: defaultFee };
  const stock = instrument.type === 'share';
  return { ticker: instrument.ticker, kind: stock ? 'stock' : 'futures', lotSize: instrument.lotSize ?? 1,
    tickSize: instrument.tickSize ?? 0, tickValue: instrument.tickValue ?? 0, fee: { ...defaultFee } };
}
function specFromPosition(position: PositionRecord): InstrumentSpec | undefined {
  return position.instrumentSnapshot ? { ticker: position.ticker, ...position.instrumentSnapshot } : undefined;
}
export function installPositionManager(chart: ChartBridge): {
  setMarket(instrument: Instrument, quote: Quote): void;
  openForMarket(instrument: Instrument, quote: Quote): boolean;
  openForDrawing(instrument:Instrument,quote:Quote,line:Drawing):boolean;
  openForDataLine(instrument:Instrument,quote:Quote,line:Drawing):boolean;
  moveFinancialAnchor(ticker:string,expected:Drawing,handle:0|1,point:DrawingPoint):Promise<boolean>;
  setPortfolioMarket(instrument: Instrument, quote: Quote, lastMinute?: number, marketClosed?: boolean, snapshotTime?: number): void;
  setPortfolioMarketError(message?: string): void;
  clearPortfolioMarket(ticker: string): void;
  openTickers(): Instrument[];
  subscribeOpenTickers(listener: () => void): () => void;
} {
  const toolbar = document.querySelector<HTMLElement>('.toolbar-market');
  if (!toolbar) throw new Error('Не найдена панель выбора рынка');
  const toolbarButtonMarkup = '<button id="positions-open" class="position-toolbar-button" type="button" aria-label="Доходность портфеля" title="Позиции и журнал">—</button>';
  toolbar.insertAdjacentHTML('beforeend', toolbarButtonMarkup);
  document.body.insertAdjacentHTML('beforeend', modalMarkup);
  const storage = (() => { try { return window.localStorage; } catch { return volatileStorage; } })();
  let state: PositionPortfolioState = loadPositionPortfolio(storage);
  let portfolioRevision = 0;
  const tickerListeners = new Set<() => void>();
  const pendingOperations = new Set<string>();
  const prices = new Map<string, Quote>();
  const quoteSnapshotTimes = new Map<string, number>();
  const quoteFreshness = new Map<string, 'fresh' | 'stale'>();
  let currentInstrument: Instrument | undefined;
  let currentQuote: Quote | undefined;
  let primaryMarket: {instrument:Instrument;quote:Quote}|undefined;
  let auxiliaryMarket: {instrument:Instrument;quote:Quote}|undefined;
  let promotionDraft:{ticker:string;line:Drawing}|undefined;
  let entryPriceEdited = false;
  let editingPositionId: string | undefined;
  let suppressDrawingSync = false;
  let editingJournalId: string | undefined;
  const expandedPositions = new Set<string>();
  const expandedJournal = new Set<string>();
  let toolbarDisplayMode = 0;
  let swipeStart: { x: number; y: number } | undefined;
  let swipeConsumed = false;
  const returnFormat = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  let toolbarPercent = '—';
  let toolbarPnl = '—';
  const renderToolbarValue = () => {
    const button = byId<HTMLButtonElement>('positions-open');
    button.textContent = [toolbarPercent, toolbarPnl, ''][toolbarDisplayMode];
    button.setAttribute('aria-label', ['Доходность портфеля', 'Плавающий чистый PnL', 'Открыть позиции и журнал'][toolbarDisplayMode]);
    button.dataset.sign = toolbarDisplayMode === 2 ? 'neutral' : button.dataset[toolbarDisplayMode === 0 ? 'percentSign' : 'pnlSign'] ?? 'neutral';
  };
  let importPlan: LocalPortfolioImportPlan | undefined;
  let importExistingIds = new Set<string>();
  const dialog = byId<HTMLDialogElement>('position-manager');
  const viewport = window.visualViewport;
  const syncDialogViewport = () => {
    if (!viewport) return;
    dialog.style.setProperty('--position-visual-height', `${viewport.height}px`);
    dialog.style.setProperty('--position-visual-top', `${viewport.offsetTop}px`);
  };
  viewport?.addEventListener('resize', syncDialogViewport);
  viewport?.addEventListener('scroll', syncDialogViewport);
  syncDialogViewport();
  const status = byId<HTMLElement>('position-status');
  const portfolioMarketStatus = byId<HTMLElement>('position-market-status');
  const openedAtInput = byId<HTMLInputElement>('position-opened-at');
  const openedAtTimezone = byId<HTMLElement>('position-timezone');
  const updateOpenedAtTimezone = () => { openedAtTimezone.textContent = `(${displayTimezoneTag()})`; };
  onDisplayTimezoneChange(updateOpenedAtTimezone);
  updateOpenedAtTimezone();
  const localDateTimeValue = (seconds: number) => displayDateTimeLocal(seconds, true);
  openedAtInput.value = localDateTimeValue(Date.now() / 1000);
  const panel = (tab: string) => document.querySelector<HTMLElement>(`[data-position-panel="${tab}"]`)!;

  function announce(message: string, error = false): void {
    status.textContent = message;
    status.dataset.error = String(error);
  }
  function persist(next: PositionPortfolioState): boolean {
    const priorTickers = [...new Set(state.positions.filter(position => position.openLots > 0 && position.status !== 'closed').map(position => position.ticker))].sort().join(',');
    if (!savePositionPortfolio(next, storage)) {
      state.storageWarning = true;
      announce('Не удалось сохранить торговые данные. Проверьте свободное место и настройки LocalStorage.', true);
      return false;
    }
    next.storageWarning = false;
    state = next;
    portfolioRevision++;
    const nextTickers = [...new Set(state.positions.filter(position => position.openLots > 0 && position.status !== 'closed').map(position => position.ticker))].sort().join(',');
    if (priorTickers !== nextTickers) for (const listener of tickerListeners) listener();
    if (storage === volatileStorage) announce('LocalStorage недоступен: изменения сохранены только до закрытия вкладки.', true);
    return true;
  }
  async function syncProjection(ticker: string): Promise<boolean> {
    try {
      for (let attempt = 0; attempt < 5; attempt++) {
        const revision = portfolioRevision;
        const result = await chart.syncPositionProjection(ticker, state.positions, state.journal, revision, state.settings.defaultFeeConfig);
        if (revision === portfolioRevision) return result;
      }
      return false;
    } catch { return false; }
  }
  async function applyLocalPortfolioImport(plan: LocalPortfolioImportPlan, replaceDeposit: boolean, applyDefaults: boolean): Promise<void> {
    if (plan.errors.length) throw new Error('Импорт содержит ошибки валидации.');
    const candidates = plan.trades.filter(trade => !importExistingIds.has(trade.id));
    const beforeBuckets = exportPositionBackup(storage), beforeState = state;
    const priorDocuments = await exportDrawings();
    const tickers = [...new Set(candidates.map(trade => trade.ticker))];
    const priorByTicker = new Map<string, DrawingDocument>(tickers.map(ticker => [ticker, priorDocuments[ticker] ?? emptyDocument]));
    try {
      for (const ticker of tickers) {
        for (const trade of candidates.filter(item => item.ticker === ticker)) {
          const result = await handlePositionLineAction({ kind: 'save', ticker, positionId: trade.id,
            drawingId: `financial-position:${trade.id}`, direction: trade.direction, lots: trade.quantity,
            entryPrice: trade.entryPrice, openedAtTime: trade.openedAtTime, entryFeeAllocated: trade.entryFee,
            autoFollow: trade.autoFollow, followOffsetBars: trade.followOffsetBars,
            badgeAnchor: state.settings.badgeAnchor, spec: trade.spec,
            brokerEntryFee: trade.brokerEntryFee, exchangeEntryFee: trade.exchangeEntryFee, entryFeeSources: trade.entryFeeSources,
            fixedEntryFees: { brokerFee: trade.brokerEntryFee, exchangeFee: trade.exchangeEntryFee, total: trade.entryFee,
              sources: trade.entryFeeSources }, updateDefaultFeeConfig: false });
          if (result !== 'saved') throw new Error(result === 'saved_pending_projection'
            ? `Сделка ${trade.id}: линия не сохранилась в IndexedDB.`
            : result === 'fee_mismatch' ? `Сделка ${trade.id}: комиссия отклонена финансовым ядром.`
              : `Сделка ${trade.id}: финансовая операция не сохранена.`);
        }
        if (!await syncProjection(ticker)) throw new Error(`Не удалось сохранить линии ${ticker} в IndexedDB.`);
      }
      if (replaceDeposit || applyDefaults) {
        const nextSettings = { ...state.settings,
          ...(replaceDeposit && plan.deposit !== undefined ? { initialDeposit: plan.deposit } : {}),
          ...(applyDefaults ? { autoFollow: plan.trades[0]?.autoFollow ?? state.settings.autoFollow,
            followOffsetBars: plan.trades[0]?.followOffsetBars ?? state.settings.followOffsetBars } : {}) };
        if (!persist({ ...state, settings: nextSettings })) throw new Error('Не удалось сохранить настройки.');
      }
      const importedTradeIds = [...new Set([...(state.settings.importedTradeIds ?? []), ...plan.trades.map(trade => trade.id)])];
      if (!persist({ ...state, settings: { ...state.settings, importedTradeIds } })) throw new Error('Не удалось сохранить список импортированных ID.');
    } catch (error) {
      const storageRestored = restoreRawPositionBackup(beforeBuckets, storage);
      state = beforeState; portfolioRevision++;
      let drawingsRestored = true;
      for (const ticker of tickers) drawingsRestored = await saveDrawings(ticker, priorByTicker.get(ticker)!) && drawingsRestored;
      for (const ticker of tickers) void syncProjection(ticker);
      if (!storageRestored || !drawingsRestored) throw new Error('Импорт остановлен; полный откат не удался. Проверьте LocalStorage и IndexedDB.');
      throw error;
    }
  }
  function updateProjectionStatus(ticker: string, synced: boolean): boolean {
    const positions = state.positions.map(position => position.ticker === ticker && position.drawingVisibility !== 'hidden'
      ? { ...position, ...(synced ? { drawingId: position.drawingId ?? `financial-position:${position.id}` } : {}),
        drawingSyncStatus: synced ? 'synced' as const : 'error' as const } : position);
    const journal = state.journal.map(slice => slice.ticker === ticker
      ? { ...slice, ...(synced ? { drawingId: slice.drawingId ?? `financial-slice:${slice.id}` } : {}),
        drawingSyncStatus: synced ? 'synced' as const : 'error' as const } : slice);
    if (positions.some((item, index) => item !== state.positions[index])
      || journal.some((item, index) => item !== state.journal[index])) return persist({ ...state, positions, journal });
    return true;
  }
  async function withOperationLock(id: string, operation: () => Promise<PositionLineActionResult>): Promise<PositionLineActionResult> {
    if (pendingOperations.has(id)) return 'not_saved';
    pendingOperations.add(id);
    try { return await operation(); } finally { pendingOperations.delete(id); }
  }
  function setTab(tab: 'entry' | 'open' | 'journal'): void {
    for (const button of document.querySelectorAll<HTMLButtonElement>('[data-position-tab]')) {
      button.setAttribute('aria-pressed', String(button.dataset.positionTab === tab));
    }
    for (const key of ['entry', 'open', 'journal']) panel(key).hidden = key !== tab;
    if (tab !== 'entry' && (editingPositionId||promotionDraft)) resetEntryForm();
    render();
  }
  function open(tab: 'entry' | 'open' | 'journal'): void {
    if(entrySubmitting)return;
    setTab(tab);
    if (!dialog.open) dialog.showModal();
  }
  const toolbarPnlButton = byId<HTMLButtonElement>('positions-open');
  toolbarPnlButton.addEventListener('touchstart', event => {
    const touch = event.touches[0];
    if (touch) { swipeStart = { x: touch.clientX, y: touch.clientY }; swipeConsumed = false; }
  }, { passive: true });
  toolbarPnlButton.addEventListener('touchend', event => {
    const touch = event.changedTouches[0];
    if (!touch || !swipeStart) return;
    const dx = touch.clientX - swipeStart.x;
    const dy = touch.clientY - swipeStart.y;
    swipeStart = undefined;
    if (Math.abs(dx) >= 30 && Math.abs(dx) > Math.abs(dy) * 1.3) {
      toolbarDisplayMode = (toolbarDisplayMode + 1) % 3;
      swipeConsumed = true;
      renderToolbarValue();
    }
  }, { passive: true });
  toolbarPnlButton.onclick = event => {
    if (swipeConsumed) { event.preventDefault(); swipeConsumed = false; return; }
    open('open');
  };
  const importFile = byId<HTMLInputElement>('position-import-file');
  const importPreview = byId<HTMLElement>('position-import-preview');
  byId<HTMLButtonElement>('position-import-open').onclick = () => importFile.click();
  importFile.onchange = async () => {
    const file = importFile.files?.[0];
    if (!file) return;
    importPlan = undefined;
    importPreview.replaceChildren(); importPreview.hidden = false;
    try {
      if (file.size > 5_000_000) throw new Error('Файл превышает допустимый размер 5 МБ.');
      const raw: unknown = JSON.parse(await file.text());
      if (raw && typeof raw === 'object' && 'drawings' in raw && 'settings' in raw && !('trades' in raw))
        throw new Error('Это резервная копия PriceSketch. Откройте «О приложении» → «Импортировать из JSON». Восстановление заменяет сохранённые данные; сначала экспортируйте текущее состояние.');
      const plan = planLocalPortfolioImport(raw);
      const ids = new Set([...state.positions.map(position => position.id), ...state.journal.map(slice => slice.positionId), ...(state.settings.importedTradeIds ?? [])]);
      importExistingIds = ids;
      const skipped = plan.trades.filter(trade => ids.has(trade.id)).length;
      const uniqueTrades = plan.trades.filter(trade => !ids.has(trade.id));
      importPlan = { ...plan, trades: uniqueTrades };
      const heading = document.createElement('strong'); heading.textContent = 'Предварительный просмотр'; importPreview.append(heading);
      const summary = document.createElement('p'); summary.textContent = `В файле ${plan.trades.length} сделок; новых ${uniqueTrades.length}; существующих ID пропущено ${skipped}.`; importPreview.append(summary);
      const list = document.createElement('ul');
      for (const trade of plan.trades) {
        const item = document.createElement('li');
        item.textContent = `${trade.id} · ${trade.ticker} · ${trade.direction} · ${trade.quantity} × ${priceText(trade.entryPrice)} · ${trade.openedAtUnknown ? 'ДАТА ТРЕБУЕТ УТОЧНЕНИЯ' : displayDateTimeLocal(trade.openedAtTime)} · комиссия входа ${money(trade.entryFee)}`;
        list.append(item);
      }
      importPreview.append(list);
      for (const message of [...plan.errors, ...plan.warnings]) {
        const note = document.createElement('p'); note.textContent = message; note.dataset.error = String(plan.errors.includes(message)); importPreview.append(note);
      }
      if (plan.errors.length) { importPlan = undefined; throw new Error('Исправьте ошибки файла и выберите его повторно.'); }
      const controls = document.createElement('div'); controls.className = 'position-actions';
      const useDeposit = document.createElement('label'); useDeposit.className = 'position-check';
      const depositCheckbox = document.createElement('input'); depositCheckbox.type = 'checkbox'; depositCheckbox.checked = false;
      const depositLabel = document.createElement('span'); depositLabel.textContent = `Заменить начальный депозит${plan.deposit === undefined ? ' (в файле не задан)' : ` на ${money(plan.deposit)}`}`;
      useDeposit.append(depositCheckbox, depositLabel);
      const useFollow = document.createElement('label'); useFollow.className = 'position-check';
      const followCheckbox = document.createElement('input'); followCheckbox.type = 'checkbox'; followCheckbox.checked = false;
      const followLabel = document.createElement('span'); followLabel.textContent = 'Применить defaults автоследования ко всему приложению';
      useFollow.append(followCheckbox, followLabel);
      const apply = document.createElement('button'); apply.type = 'button'; apply.className = 'position-primary'; apply.textContent = 'Подтвердить импорт';
      const cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'position-secondary'; cancel.textContent = 'Отмена';
      controls.append(useDeposit, useFollow, apply, cancel); importPreview.append(controls);
      cancel.onclick = () => { importPlan = undefined; importPreview.hidden = true; importPreview.replaceChildren(); importFile.value = ''; };
      apply.onclick = async () => {
        apply.disabled = true;
        try {
          await applyLocalPortfolioImport(importPlan!, depositCheckbox.checked, followCheckbox.checked);
          importPlan = undefined; importPreview.hidden = true; importPreview.replaceChildren(); importFile.value = '';
          resetEntryForm(); setTab('open'); announce('Импорт завершён. Существующие ID не изменялись.');
          if (dialog.open) dialog.close();
        } catch (error) { announce(error instanceof Error ? error.message : 'Импорт не сохранён.', true); }
        finally { apply.disabled = false; }
      };
    } catch (error) {
      importPlan = undefined;
      const message = document.createElement('p'); message.textContent = error instanceof Error ? error.message : 'Не удалось прочитать JSON.';
      importPreview.append(message);
    } finally { importFile.value = ''; }
  };
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-position-tab]')) {
    button.onclick = () => setTab(button.dataset.positionTab as 'entry' | 'open' | 'journal');
  }

  function currentSpec(): InstrumentSpec {
    if (!currentInstrument) throw new Error('Сначала выберите тикер на графике');
    const spec: InstrumentSpec = {
      ticker: currentInstrument.ticker,
      kind: currentInstrument.type === 'share' ? 'stock' : 'futures',
      lotSize: numberValue('position-lot-size') ?? 0,
      tickSize: numberValue('position-tick-size') ?? 0,
      tickValue: numberValue('position-tick-value') ?? 0,
      ...(numberValue('position-go') !== undefined ? { goPerUnit: numberValue('position-go') } : {}),
      fee: { brokerPct: numberValue('position-broker-pct') ?? 0, exchangeRubPerUnit: numberValue('position-exchange-fee') ?? 0 },
    };
    pointValue(spec);
    if (spec.goPerUnit !== undefined && spec.goPerUnit <= 0) throw new RangeError('ГО должно быть больше нуля или оставлено пустым');
    return spec;
  }
  function fillSpec(instrument: Instrument, override?: InstrumentSpec): void {
    const spec = specForInstrument(instrument, override ?? state.settings.instrumentSpecs[instrument.ticker], state.settings.defaultFeeConfig);
    byId<HTMLInputElement>('position-ticker').textContent = instrument.ticker;
    byId<HTMLInputElement>('position-lot-size').value = String(spec.lotSize);
    byId<HTMLInputElement>('position-tick-size').value = spec.tickSize ? String(spec.tickSize) : '';
    byId<HTMLInputElement>('position-tick-value').value = spec.tickValue ? String(spec.tickValue) : '';
    byId<HTMLInputElement>('position-go').value = spec.goPerUnit ? String(spec.goPerUnit) : '';
    byId<HTMLInputElement>('position-broker-pct').value = String(spec.fee.brokerPct);
    byId<HTMLInputElement>('position-exchange-fee').value = String(spec.fee.exchangeRubPerUnit);
  }
  function actualEntryFeeOverrides(): { brokerFee?: number; exchangeFee?: number } | undefined {
    const position = state.positions.find(item => item.id === editingPositionId);
    if (!position?.entryFeeSources) return undefined;
    return { ...(position.entryFeeSources.broker === 'actual' && position.initialBrokerEntryFee !== undefined ? { brokerFee: position.initialBrokerEntryFee } : {}),
      ...(position.entryFeeSources.exchange === 'actual' && position.initialExchangeEntryFee !== undefined ? { exchangeFee: position.initialExchangeEntryFee } : {}) };
  }
  function calculateManualPlan(manualLots: number) {
    const spec = currentSpec();
    const entryPrice = numberValue('position-entry-price');
    if (!entryPrice) throw new RangeError('Укажите цену входа');
    const plan = calculateManualEntry({ lots: manualLots, entryPrice, spec,
      ...(actualEntryFeeOverrides() ? { actualEntryFees: actualEntryFeeOverrides() } : {}) });
    return { spec, plan, entryPrice };
  }
  function showPlan(): void {
    try {
      const lots = numberValue('position-qty');
      if (!lots || !Number.isSafeInteger(lots) || lots <= 0) return;
      const { plan } = calculateManualPlan(lots);
      announce(`Номинал ${money(plan.notional)} · комиссия входа ${money(plan.entryFee)}${plan.marginUnknown ? '' : ` · ГО ${money(plan.requiredMargin)}`}`);
    } catch (error) { announce(error instanceof Error ? error.message : 'Проверьте параметры позиции.', true); }
  }
  for (const id of ['position-entry-price', 'position-tick-size', 'position-tick-value', 'position-lot-size', 'position-go', 'position-broker-pct', 'position-exchange-fee', 'position-direction', 'position-qty']) {
    byId<HTMLElement>(id).addEventListener('input', showPlan);
    byId<HTMLElement>(id).addEventListener('change', showPlan);
  }
  byId<HTMLInputElement>('position-entry-price').addEventListener('input', () => { entryPriceEdited = true; });

  function resetEntryForm(): void {
    editingPositionId = undefined;
    promotionDraft=undefined;
    entryPriceEdited = false;
    const origin=auxiliaryMarket??primaryMarket;
    currentInstrument=origin?.instrument;
    currentQuote=origin?.quote;
    byId<HTMLFormElement>('position-entry-form').reset();
    byId<HTMLInputElement>('position-auto-follow').checked = state.settings.autoFollow;
    byId<HTMLInputElement>('position-follow-offset').value = String(state.settings.followOffsetBars);
    byId<HTMLInputElement>('position-link-line').checked = true;
    byId<HTMLButtonElement>('position-submit').textContent = 'Открыть позицию';
    byId<HTMLButtonElement>('position-cancel-edit').hidden = true;
    byId<HTMLInputElement>('position-link-line').disabled = false;
    byId<HTMLInputElement>('position-entry-price').readOnly=false;
    openedAtInput.readOnly=false;
    if (currentInstrument) {
      fillSpec(currentInstrument);
      byId<HTMLSelectElement>('position-direction').value = 'long';
      byId<HTMLInputElement>('position-entry-price').value = currentQuote ? String(currentQuote.price) : '';
    }
    else byId<HTMLOutputElement>('position-ticker').textContent='—';
    openedAtInput.value = localDateTimeValue(Date.now() / 1000);
    showPlan();
  }
  byId<HTMLButtonElement>('position-cancel-edit').onclick = resetEntryForm;
  let entrySubmitting = false;
  function releaseAuxiliaryMarket(){
    if(!auxiliaryMarket||dialog.open||entrySubmitting)return;
    auxiliaryMarket=undefined;
    resetEntryForm();
  }
  dialog.addEventListener('close',releaseAuxiliaryMarket);
  byId<HTMLFormElement>('position-entry-form').addEventListener('submit', async event => {
    event.preventDefault();
    if (entrySubmitting) return;
    entrySubmitting = true;
    const submitButton = byId<HTMLButtonElement>('position-submit');
    submitButton.disabled = true;
    try {
      const qty = numberValue('position-qty');
      if (!qty || !Number.isSafeInteger(qty)) throw new RangeError('Количество должно быть целым положительным числом');
      const { spec, entryPrice, plan } = calculateManualPlan(qty);
      const openedAtTime = promotionDraft?.line.points[0].time??displayDateTimeToUnix(openedAtInput.value);
      if (!Number.isFinite(openedAtTime) || openedAtTime < 0) throw new RangeError('Укажите дату и время входа');
      const direction = byId<HTMLSelectElement>('position-direction').value as 'long' | 'short';
      const followOffsetBars = numberValue('position-follow-offset') ?? 0;
      if (!Number.isSafeInteger(followOffsetBars) || followOffsetBars < 0) throw new RangeError('Смещение баров должно быть целым числом от нуля');
      const autoFollow = byId<HTMLInputElement>('position-auto-follow').checked;
      const settings = { ...state.settings, autoFollow, followOffsetBars,
        defaultFeeConfig: { ...spec.fee }, instrumentSpecs: { ...state.settings.instrumentSpecs, [spec.ticker]: spec } };
      const isEditing = editingPositionId !== undefined;
      const existing = isEditing ? state.positions.find(position => position.id === editingPositionId) : undefined;
      if (isEditing && !existing) throw new Error('Редактируемая позиция больше не найдена');
      if (existing) {
        if(existing.ticker!==spec.ticker)throw Error('Тикер редактируемой позиции изменился. Откройте форму заново.');
        const slices = state.journal.filter(slice => slice.positionId === existing.id);
        const aggregate = aggregateClosedSlices(slices);
        if (aggregate.closeLots > qty) throw new RangeError('Объём не может быть меньше уже закрытого количества');
        const updatedJournal = state.journal.map(slice => {
          if (slice.positionId !== existing.id) return slice;
          const totalBrokerEntry = plan.brokerEntryFee;
          const totalExchangeEntry = plan.exchangeEntryFee;
          const brokerEntryFeeSlice = allocateEntryFee(totalBrokerEntry, slice.closeLots, qty);
          const exchangeEntryFeeSlice = allocateEntryFee(totalExchangeEntry, slice.closeLots, qty);
          const executionSnapshot = slice.closingInstrumentSnapshot ?? slice.instrumentSnapshot ?? existing.instrumentSnapshot;
          if (!executionSnapshot) throw new Error('В записи отсутствует historical snapshot спецификации');
          const recalculated = recalculateClosedSlice(slice, { closeLots: slice.closeLots, exitPrice: slice.exitPrice,
            position: { avgEntryPrice: entryPrice, direction },
            entryFeeSlice: allocateEntryFee(plan.entryFee, slice.closeLots, qty), brokerEntryFeeSlice, exchangeEntryFeeSlice,
            spec: { ticker: slice.ticker, ...executionSnapshot } });
          return { ...slice, direction, entryPrice, positionOpenedAtTime: openedAtTime, instrumentSnapshot: { kind: spec.kind, lotSize: spec.lotSize,
            tickSize: spec.tickSize, tickValue: spec.tickValue, fee: { ...spec.fee } },
            closingInstrumentSnapshot: recalculated.closingInstrumentSnapshot,
            positionInitialLots: qty, positionInitialEntryFee: plan.entryFee,
            positionInitialBrokerEntryFee: totalBrokerEntry, positionInitialExchangeEntryFee: totalExchangeEntry, entryFeeSources: plan.entryFeeSources,
            entryFeeSlice: recalculated.entryFeeSlice, exitFee: recalculated.exitFee,
            grossPnL: recalculated.grossPnL, netPnL: recalculated.netPnL,
            brokerEntryFeeSlice: recalculated.brokerEntryFeeSlice, exchangeEntryFeeSlice: recalculated.exchangeEntryFeeSlice,
            brokerExitFee: recalculated.brokerExitFee, exchangeExitFee: recalculated.exchangeExitFee };
        });
        const updatedAggregate = aggregateClosedSlices(updatedJournal.filter(slice => slice.positionId === existing.id));
        const openLots = qty - updatedAggregate.closeLots;
        const updated: PositionRecord = { ...existing, direction, initialLots: qty, openLots, avgEntryPrice: entryPrice, openedAtTime,
          initialEntryFee: plan.entryFee, initialBrokerEntryFee: plan.brokerEntryFee, initialExchangeEntryFee: plan.exchangeEntryFee, entryFeeSources: plan.entryFeeSources,
          remainingEntryFee: remainingEntryFee(plan.entryFee, updatedAggregate.entryFeeSlice),
          remainingBrokerEntryFee: remainingEntryFee(plan.brokerEntryFee, updatedAggregate.brokerEntryFee ?? plan.brokerEntryFee),
          remainingExchangeEntryFee: remainingEntryFee(plan.exchangeEntryFee, updatedAggregate.exchangeEntryFee ?? plan.exchangeEntryFee),
          realizedPnL: updatedAggregate.netPnL, realizedFees: updatedAggregate.entryFeeSlice + updatedAggregate.exitFee,
          status: openLots > 0 ? 'open' : 'closed', instrumentSnapshot: { kind: spec.kind, lotSize: spec.lotSize, tickSize: spec.tickSize,
            tickValue: spec.tickValue, fee: { ...spec.fee } }, badgeAnchor: settings.badgeAnchor };
        const oldState = state;
        const next = { ...state, settings, positions: state.positions.map(position => position.id === updated.id ? updated : position), journal: updatedJournal };
        if (!persist(next)) { state = oldState; announce('Изменение не сохранено; проверьте доступность LocalStorage.', true); return; }
        const syncFailed = updated.drawingVisibility !== 'hidden' && !await syncProjection(updated.ticker);
        if (updated.drawingVisibility !== 'hidden') updateProjectionStatus(updated.ticker, !syncFailed);
        if (syncFailed) {
          persist({ ...state, positions: state.positions.map(item => item.id === updated.id ? { ...item, drawingSyncStatus: 'error' as const } : item),
            journal: state.journal.map(slice => slice.positionId === updated.id ? { ...slice, drawingSyncStatus: 'error' as const } : slice) });
        }
        editingPositionId = undefined; resetEntryForm(); setTab('open');
        announce(syncFailed ? 'Финансовые изменения сохранены; проекция ожидает синхронизации.' : 'Позиция и связанные закрытия пересчитаны.', syncFailed); return;
      }
      if (!currentInstrument) throw new Error('Тикер графика не выбран');
      const promotion=promotionDraft;
      if(promotion){
        const line=promotion.line;
        if(!isPromotableLine(line)||spec.ticker!==promotion.ticker||entryPrice!==line.points[0].price||
          openedAtTime!==line.points[0].time||openedAtTime>Date.now()/1000||
          !chart.canPromoteAuxiliaryLine(promotion.ticker,line)||
          state.positions.some(p=>p.ticker===promotion.ticker&&p.drawingId===line.id)){
          throw Error('Линия изменилась, недоступна или уже связана. Закройте форму и выберите её заново.');
        }
        const result=await handlePositionLineAction({kind:'save',ticker:promotion.ticker,drawingId:line.id,
          positionId:crypto.randomUUID(),direction,lots:qty,entryPrice,openedAtTime,entryFeeAllocated:plan.entryFee,
          autoFollow,followOffsetBars,badgeAnchor:line.badgeAnchor??settings.badgeAnchor,spec,
          brokerEntryFee:plan.brokerEntryFee,exchangeEntryFee:plan.exchangeEntryFee,entryFeeSources:plan.entryFeeSources});
        if(result==='saved'||result==='saved_pending_projection'){
          resetEntryForm();setTab('open');
          announce(result==='saved'?'Позиция сохранена и связана с исходной линией':'Позиция сохранена финансово; линия ожидает синхронизации.',result!=='saved');
        }
        return;
      }
      const record = openPositionRecord({ id: crypto.randomUUID(), ticker: spec.ticker, direction, lots: qty, entryPrice,
        entryFee: plan.entryFee, openedAtTime, spec, autoFollow, followOffsetBars,
        brokerEntryFee: plan.brokerEntryFee, exchangeEntryFee: plan.exchangeEntryFee, entryFeeSources: plan.entryFeeSources });
      const nextPosition: PositionRecord = { ...record, initialEntryFee: plan.entryFee, initialBrokerEntryFee: plan.brokerEntryFee,
        initialExchangeEntryFee: plan.exchangeEntryFee };
      const wantsLine = byId<HTMLInputElement>('position-link-line').checked;
      const opened = { ...nextPosition, badgeAnchor: settings.badgeAnchor,
        drawingVisibility: wantsLine ? 'visible' as const : 'hidden' as const,
        ...(wantsLine ? { drawingSyncStatus: 'pending' as const } : {}) };
      const next = { ...state, settings, positions: [...state.positions, opened] };
      if (!persist(next)) return;
      if (wantsLine) {
        try {
          const synced = await syncProjection(opened.ticker);
          if (!synced) throw new Error('IndexedDB save failed');
          updateProjectionStatus(opened.ticker, true);
        } catch {
          persist({ ...state, positions: state.positions.map(item => item.id === opened.id
            ? { ...item, drawingSyncStatus: 'error' as const } : item) });
          announce('Позиция сохранена; линия не синхронизирована. Финансовые данные сохранены.', true);
        }
      }
      const failed = wantsLine && state.positions.find(item => item.id === opened.id)?.drawingSyncStatus === 'error';
      resetEntryForm(); setTab('open'); announce(failed ? 'Позиция сохранена; линия ожидает синхронизации.' : 'Независимая позиция сохранена.', failed);
    } catch (error) { announce(error instanceof Error ? error.message : 'Проверьте поля сделки.', true); }
    finally { entrySubmitting = false; submitButton.disabled = false; releaseAuxiliaryMarket(); }
  });

  async function syncDrawingSnapshot(snapshot: { ticker: string; lines: Drawing[] }): Promise<void> {
    if (suppressDrawingSync) return;
    const activeLines = new Map(snapshot.lines.flatMap(line => line.type === 'info-line'
      && line.positionLink?.projectionOwner === 'portfolio' && line.positionLink.role === 'active'
      ? [[line.positionLink.positionId, line] as const] : []));
    let preferenceChanged = false;
    const withPreferences = state.positions.map(position => {
      const line = position.ticker === snapshot.ticker ? activeLines.get(position.id) : undefined;
      if (!line?.positionLink) return position;
      const next = { ...position, badgeAnchor: line.badgeAnchor ?? 'right', autoFollow: line.positionLink.autoFollow ?? false,
        followOffsetBars: line.positionLink.followOffsetBars ?? 0 };
      if (next.badgeAnchor === position.badgeAnchor && next.autoFollow === position.autoFollow
        && next.followOffsetBars === position.followOffsetBars) return position;
      preferenceChanged = true;
      return next;
    });
    if (preferenceChanged && !persist({ ...state, positions: withPreferences })) return;
    const synced = await syncProjection(snapshot.ticker);
    updateProjectionStatus(snapshot.ticker, synced);
  }
  async function handlePositionLineAction(action: PositionLineAction): Promise<PositionLineActionResult> {
    const lockId = action.kind === 'save' ? `position:${action.positionId}` : `position:${action.positionId}`;
    return withOperationLock(lockId, async () => {
      if (action.kind === 'hide') {
        const current = state.positions.find(position => position.id === action.positionId && position.ticker === action.ticker);
        if (!current) throw new Error('Связанная финансовая позиция не найдена');
        return setPositionVisibility(current, 'hidden');
      }
      if (action.kind === 'close') {
        const position = state.positions.find(item => item.id === action.positionId && item.ticker === action.ticker);
        if (!position) throw new Error('Связанная финансовая позиция не найдена');
        if (position.drawingSyncStatus === 'error' || position.drawingSyncStatus === 'pending') {
          announce('Предыдущее закрытие сохранено, но линия ещё не синхронизирована. Повторное закрытие заблокировано.', true);
          return 'not_saved';
        }
        if (position.openLots !== action.expectedOpenLots) {
          announce('Позиция уже изменилась. Обновите графическую проекцию перед следующим закрытием.', true);
          return 'not_saved';
        }
        return performClose(position, action.closeLots, action.exitPrice, action.exitTime);
      }
      if (!Number.isSafeInteger(action.lots) || action.lots <= 0 || !Number.isFinite(action.entryPrice) || action.entryPrice <= 0
        || !Number.isFinite(action.openedAtTime) || action.openedAtTime < 0 || !Number.isSafeInteger(action.followOffsetBars)
        || action.followOffsetBars < 0 || !Number.isFinite(action.entryFeeAllocated) || action.entryFeeAllocated < 0) {
        throw new RangeError('Проверьте параметры позиции линии');
      }
      const existing = state.positions.find(item => item.id === action.positionId && item.ticker === action.ticker);
      if (state.positions.some(item => item.id === action.positionId && item.ticker !== action.ticker)) throw new Error('ID позиции уже занят другим тикером');
      const pv = pointValue(action.spec);
      const preservedActual = existing?.entryFeeSources;
      const fees = action.fixedEntryFees ?? resolveSideFeeBreakdown(action.lots, action.entryPrice, action.spec.fee, pv, {
        ...(preservedActual?.broker === 'actual' ? { brokerFee: existing?.initialBrokerEntryFee } : {}),
        ...(preservedActual?.exchange === 'actual' ? { exchangeFee: existing?.initialExchangeEntryFee } : {}),
        ...(action.entryFeeSources?.broker === 'actual' ? { brokerFee: action.brokerEntryFee } : {}),
        ...(action.entryFeeSources?.exchange === 'actual' ? { exchangeFee: action.exchangeEntryFee } : {}),
      });
      const slices = state.journal.filter(slice => slice.positionId === action.positionId);
      if (action.coordinateEdit && slices.some(slice => action.openedAtTime > slice.closedAtTime)) {
        throw new RangeError('Время входа не может быть позже уже зарегистрированного закрытия.');
      }
      const priorPosition = existing;
      const priorSlices = slices;
      const priorInstrumentSpec = state.settings.instrumentSpecs[action.ticker];
      const closedLots = aggregateClosedSlices(slices).closeLots;
      if (closedLots > action.lots) throw new RangeError('Новый объём меньше уже закрытого количества');
      const entrySnapshot = { kind: action.spec.kind, lotSize: action.spec.lotSize, tickSize: action.spec.tickSize,
        tickValue: action.spec.tickValue, fee: { ...action.spec.fee } };
      const journal = state.journal.map(slice => {
        if (slice.positionId !== action.positionId) return slice;
        const closingSnapshot = slice.closingInstrumentSnapshot ?? slice.instrumentSnapshot ?? entrySnapshot;
        const recalculated = recalculateClosedSlice(slice, { closeLots: slice.closeLots, exitPrice: slice.exitPrice,
          position: { avgEntryPrice: action.entryPrice, direction: action.direction },
          entryFeeSlice: allocateEntryFee(fees.total, slice.closeLots, action.lots),
          brokerEntryFeeSlice: allocateEntryFee(fees.brokerFee, slice.closeLots, action.lots),
          exchangeEntryFeeSlice: allocateEntryFee(fees.exchangeFee, slice.closeLots, action.lots),
          spec: { ticker: action.ticker, ...closingSnapshot } });
        return { ...slice, direction: action.direction, entryPrice: action.entryPrice, positionOpenedAtTime: action.openedAtTime, instrumentSnapshot: entrySnapshot,
          closingInstrumentSnapshot: slice.closingInstrumentSnapshot ?? closingSnapshot,
          positionInitialLots: action.lots, positionInitialEntryFee: fees.total,
          positionInitialBrokerEntryFee: fees.brokerFee, positionInitialExchangeEntryFee: fees.exchangeFee, entryFeeSources: fees.sources,
          entryFeeSlice: recalculated.entryFeeSlice, brokerEntryFeeSlice: recalculated.brokerEntryFeeSlice,
          exchangeEntryFeeSlice: recalculated.exchangeEntryFeeSlice, grossPnL: recalculated.grossPnL,
          exitFee: recalculated.exitFee, netPnL: recalculated.netPnL,
          brokerExitFee: recalculated.brokerExitFee, exchangeExitFee: recalculated.exchangeExitFee };
      });
      const aggregate = aggregateClosedSlices(journal.filter(slice => slice.positionId === action.positionId));
      const expectedRemainingEntryFee = remainingEntryFee(fees.total, aggregate.entryFeeSlice);
      const feeTolerance = Math.max(1e-8, Math.abs(expectedRemainingEntryFee) * 1e-10);
      if (!action.coordinateEdit && Math.abs(action.entryFeeAllocated - expectedRemainingEntryFee) > feeTolerance) {
        throw new RangeError(`Комиссия входа для остатка (${action.entryFeeAllocated.toFixed(2)} ₽) не совпадает с расчётом (${expectedRemainingEntryFee.toFixed(2)} ₽). Проверьте количество и комиссии.`);
      }
      const updated = existing
        ? { ...existing, direction: action.direction, initialLots: action.lots, openLots: action.lots - aggregate.closeLots,
          avgEntryPrice: action.entryPrice, openedAtTime: action.openedAtTime, initialEntryFee: fees.total, entryFeeSources: fees.sources,
          remainingEntryFee: remainingEntryFee(fees.total, aggregate.entryFeeSlice), initialBrokerEntryFee: fees.brokerFee,
          remainingBrokerEntryFee: remainingEntryFee(fees.brokerFee, aggregate.brokerEntryFee ?? 0),
          initialExchangeEntryFee: fees.exchangeFee,
          remainingExchangeEntryFee: remainingEntryFee(fees.exchangeFee, aggregate.exchangeEntryFee ?? 0),
          realizedPnL: aggregate.netPnL, realizedFees: aggregate.entryFeeSlice + aggregate.exitFee,
          status: action.lots - aggregate.closeLots ? 'open' as const : 'closed' as const,
          instrumentSnapshot: entrySnapshot, drawingId: action.drawingId, badgeAnchor: action.badgeAnchor,
          autoFollow: action.autoFollow, followOffsetBars: action.followOffsetBars,
          drawingVisibility: 'visible' as const, drawingSyncStatus: 'pending' as const }
        : { ...openPositionRecord({ id: action.positionId, ticker: action.ticker, direction: action.direction,
            lots: action.lots, entryPrice: action.entryPrice, entryFee: fees.total, brokerEntryFee: fees.brokerFee,
            exchangeEntryFee: fees.exchangeFee, entryFeeSources: fees.sources, openedAtTime: action.openedAtTime, spec: action.spec,
            autoFollow: action.autoFollow, followOffsetBars: action.followOffsetBars, drawingId: action.drawingId }),
          badgeAnchor: action.badgeAnchor, drawingVisibility: 'visible' as const, drawingSyncStatus: 'pending' as const };
      const settings = { ...state.settings, ...(action.updateDefaultFeeConfig === false ? {} : { defaultFeeConfig: { ...action.spec.fee } }),
        instrumentSpecs: { ...state.settings.instrumentSpecs, [action.ticker]: action.spec } };
      if (!persist({ ...state, settings, positions: existing
        ? state.positions.map(position => position.id === existing.id ? updated : position) : [...state.positions, updated], journal })) return 'not_saved';
      const synced = await syncProjection(action.ticker);
      const statusSaved = updateProjectionStatus(action.ticker, synced);
      if (!synced || !statusSaved) {
        if (action.coordinateEdit && priorPosition) {
          const restoredPositions = state.positions.map(item => item.id === priorPosition.id ? priorPosition : item);
          const restoredJournal = [...state.journal.filter(item => item.positionId !== action.positionId), ...priorSlices];
          const instrumentSpecs = { ...state.settings.instrumentSpecs };
          if (priorInstrumentSpec) instrumentSpecs[action.ticker] = priorInstrumentSpec;
          else delete instrumentSpecs[action.ticker];
          const restored = persist({ ...state, settings: { ...state.settings, instrumentSpecs },
            positions: restoredPositions, journal: restoredJournal });
          const restoredProjection = restored && await syncProjection(action.ticker);
          if (restoredProjection) updateProjectionStatus(action.ticker, true);
          announce(restoredProjection ? 'Финансовое или графическое сохранение не завершено; исходные координаты восстановлены.'
            : 'Изменение входа отменено финансово; проекция требует восстановления.', true);
          return 'not_saved';
        }
        announce('Позиция сохранена финансово; линия ожидает синхронизации.', true);
        return 'saved_pending_projection';
      }
      return 'saved';
    }).catch(error => {
      announce(error instanceof Error ? error.message : 'Не удалось синхронизировать позицию линии.', true);
      return error instanceof RangeError && error.message.startsWith('Комиссия входа для остатка') ? 'fee_mismatch' : 'not_saved';
    });
  }
  chart.subscribePositionDrawings(syncDrawingSnapshot);
  chart.subscribePositionLineActions(handlePositionLineAction);

  // Меняем только визуальные метаданные существующей позиции, не создаём финансовую запись.
  async function setPositionVisibility(position: PositionRecord, visibility: 'visible' | 'hidden'): Promise<PositionLineActionResult> {
    const current = state.positions.find(item => item.id === position.id && item.ticker === position.ticker);
    if (!current) return 'not_saved';
    if (!persist({ ...state, positions: state.positions.map(item => item.id === current.id
      ? { ...item, drawingVisibility: visibility, drawingSyncStatus: 'pending' as const } : item) })) return 'not_saved';
    const synced = await syncProjection(current.ticker);
    const statusSaved = persist({ ...state, positions: state.positions.map(item => item.id === current.id
      ? { ...item, ...(synced && visibility === 'visible' ? { drawingId: item.drawingId ?? `financial-position:${item.id}` } : {}),
        drawingSyncStatus: synced ? 'synced' as const : 'error' as const } : item) });
    const pending = !synced || !statusSaved;
    announce(pending ? 'Настройка сохранена; линия ожидает синхронизации. Повторите восстановление.'
      : visibility === 'visible' ? 'Линия позиции восстановлена.' : 'Линия скрыта. Позиция и журнал сохранены.', pending);
    render();
    return pending ? 'saved_pending_projection' : 'saved';
  }
  // Видимость закрытого среза — только метаданные графической проекции, не финансовые данные.
  async function toggleJournalVisibility(entry: TradeJournalEntry, visibility: 'visible' | 'hidden'): Promise<void> {
    try {
      await withOperationLock(`journal:${entry.id}`, async () => {
        const current = state.journal.find(item => item.id === entry.id && item.ticker === entry.ticker);
        if (!current) return 'not_saved';
        if (!persist({ ...state, journal: state.journal.map(item => item.id === current.id
          ? { ...item, drawingVisibility: visibility, drawingSyncStatus: 'pending' as const } : item) })) return 'not_saved';
        const synced = await syncProjection(current.ticker);
        const statusSaved = persist({ ...state, journal: state.journal.map(item => item.id === current.id
          ? { ...item, ...(synced && visibility === 'visible' ? { drawingId: item.drawingId ?? `financial-slice:${item.id}` } : {}),
            drawingSyncStatus: synced ? 'synced' as const : 'error' as const } : item) });
        const pending = !synced || !statusSaved;
        announce(pending ? 'Настройка сохранена; линия журнала ожидает синхронизации. Повторите действие.'
          : visibility === 'visible' ? 'Линия закрытой сделки восстановлена.' : 'Линия закрытой сделки скрыта.', pending);
        render();
        return pending ? 'saved_pending_projection' : 'saved';
      });
    } catch (error) { announce(error instanceof Error ? error.message : 'Не удалось изменить отображение линии журнала.', true); }
  }

  async function togglePositionVisibility(position: PositionRecord, visibility: 'visible' | 'hidden'): Promise<void> {
    try {
      await withOperationLock(`position:${position.id}`, async () => {
        const current = state.positions.find(item => item.id === position.id);
        if (!current) return 'not_saved';
        return setPositionVisibility(current, visibility);
      });
    } catch (error) { announce(error instanceof Error ? error.message : 'Не удалось изменить отображение позиции.', true); }
  }

  async function togglePositionSettings(position: PositionRecord, element: HTMLInputElement | HTMLSelectElement): Promise<void> {
    const existing = state.positions.find(item => item.id === position.id);
    if (!existing) return;
    const autoFollow = element.dataset.followOffset !== undefined ? existing.autoFollow ?? false
      : element instanceof HTMLInputElement ? element.checked : existing.autoFollow ?? false;
    const followOffsetBars = element.dataset.followOffset !== undefined ? Number(element.value) : existing.followOffsetBars ?? 0;
    const updated = { ...existing, autoFollow, followOffsetBars };
    if (!persist({ ...state, positions: state.positions.map(item => item.id === updated.id ? updated : item) })) return;
    if (updated.drawingVisibility !== 'hidden' && !await syncProjection(updated.ticker)) {
      persist({ ...state, positions: state.positions.map(item => item.id === updated.id
        ? { ...item, drawingSyncStatus: 'error' as const } : item) });
      announce('Параметры позиции сохранены; линия ожидает синхронизации.', true);
    }
  }

  async function removePosition(position: PositionRecord): Promise<void> {
    await withOperationLock(`position:${position.id}`, async () => {
      const latest = state.positions.find(item => item.id === position.id);
      if (!latest) { announce('Позиция уже удалена.', true); return 'not_saved'; }
      position = latest;
      const slices = state.journal.filter(slice => slice.positionId === position.id);
      let rollback = false;
      if (slices.length && !window.confirm(`Действительно удалить позицию ${position.ticker} · ${position.direction === 'long' ? 'Long' : 'Short'} · ${position.openLots} из ${position.initialLots} лот?\nОтмена — ничего не изменять.`)) return 'not_saved';
      if (slices.length) rollback = window.confirm(`У позиции ${position.ticker} есть ${slices.length} записей закрытия.\n\nОК — включить их удаление из журнала и отмену их влияния на депозит.\nОтмена — оставить записи как историю.\nНичего не удаляется до следующего подтверждения.`);
      if (!window.confirm(`Действительно удалить позицию ${position.ticker} · ${position.direction === 'long' ? 'Long' : 'Short'} · ${position.openLots} из ${position.initialLots} лот?\n\n${rollback ? 'Записи закрытия также будут удалены, депозит пересчитан.' : 'Записи закрытия сохранятся в журнале.'}\nОтмена — ничего не изменять.`)) return 'not_saved';
      const importedTradeIds = state.settings.importedTradeIds ?? [];
      const next = { ...state, settings: { ...state.settings, importedTradeIds: importedTradeIds.includes(position.id) ? importedTradeIds : [...importedTradeIds, position.id] },
        positions: state.positions.filter(item => item.id !== position.id),
        journal: rollback ? state.journal.filter(slice => slice.positionId !== position.id) : state.journal };
      if (!persist(next)) return 'not_saved';
      const synced = await syncProjection(position.ticker);
      if (editingPositionId === position.id) resetEntryForm();
      announce(synced ? (rollback ? 'Позиция и связанные финансовые закрытия удалены; депозит пересчитан из журнала.' : 'Позиция удалена; записи журнала сохранены как история.')
        : 'Финансовое удаление сохранено, но проекция ожидает повторной синхронизации.', !synced);
      render();
      return synced ? 'saved' : 'saved_pending_projection';
    }).catch(error => announce(error instanceof Error ? error.message : 'Не удалось удалить позицию.', true));
  }

  function startEdit(position: PositionRecord): void {
    const instrument = findInstrument(position.ticker);
    if (!instrument) { announce('Неизвестный тикер позиции.', true); return; }
    if(promotionDraft)resetEntryForm();
    editingPositionId = position.id;
    currentInstrument = instrument;
    byId<HTMLOutputElement>('position-ticker').textContent = position.ticker;
    fillSpec(instrument, specFromPosition(position));
    byId<HTMLSelectElement>('position-direction').value = position.direction;
    byId<HTMLInputElement>('position-entry-price').value = String(position.avgEntryPrice);
    openedAtInput.value = localDateTimeValue(position.openedAtTime);
    byId<HTMLInputElement>('position-qty').value = String(position.initialLots);
    byId<HTMLInputElement>('position-auto-follow').checked = position.autoFollow ?? false;
    byId<HTMLInputElement>('position-follow-offset').value = String(position.followOffsetBars ?? 0);
    byId<HTMLInputElement>('position-link-line').checked = false;
    byId<HTMLInputElement>('position-link-line').disabled = true;
    byId<HTMLButtonElement>('position-submit').textContent = 'Сохранить изменения';
    byId<HTMLButtonElement>('position-cancel-edit').hidden = false;
    setTab('entry');
    if (!dialog.open) dialog.showModal();
    announce('Исторические комиссии исполнения сохраняются из snapshots; изменённые входные параметры пересчитают связанные срезы.');
  }

  async function performClose(position: PositionRecord, closeLots: number, exitPrice: number, exitTime = Date.now() / 1000): Promise<PositionLineActionResult> {
    const latestPosition = state.positions.find(item => item.id === position.id);
    if (!latestPosition || latestPosition.status === 'closed' || latestPosition.openLots <= 0) throw new Error('Позиция уже закрыта или удалена');
    position = latestPosition;
    validateCloseTimestamp(exitTime, position.openedAtTime, Date.now() / 1000);
    if (position.drawingVisibility !== 'hidden'
      && (position.drawingSyncStatus === 'error' || position.drawingSyncStatus === 'pending')) {
      announce('Предыдущее финансовое действие сохранено, но линия ещё не синхронизирована. Повторное закрытие заблокировано.', true);
      return 'not_saved';
    }
    const spec = { ...(state.settings.instrumentSpecs[position.ticker] ?? specFromPosition(position)), fee: state.settings.defaultFeeConfig } as InstrumentSpec;
    if (!spec) throw new Error('Не найдена спецификация для закрытия');
    const sliceId = crypto.randomUUID();
    const result = applyPartialClose(position, closeLots, exitPrice, spec, exitTime, sliceId);
    const nextSlice: TradeJournalEntry = { ...result.closedSlice,
      ...(position.drawingId ? { drawingSyncStatus: 'pending' as const } : {}) };
    const next = { ...state, positions: state.positions.map(item => item.id === position.id ? result.position : item),
      journal: [...state.journal, nextSlice] };
    if (!persist(next)) return 'not_saved';
    let syncFailed = false;
    let statusFailed = false;
    if (position.drawingVisibility !== 'hidden') {
      try {
        const synced = await syncProjection(position.ticker);
        if (!synced) throw new Error('IndexedDB save failed');
        statusFailed = !updateProjectionStatus(position.ticker, true);
      } catch {
        syncFailed = true;
        statusFailed = !updateProjectionStatus(position.ticker, false);
      }
    }
    const pending = syncFailed || statusFailed;
    announce(pending ? 'Закрытие сохранено финансово; линия среза ожидает синхронизации.'
      : `Закрыто ${closeLots} лот. Баланс пересчитан из журнала.`, pending);
    return pending ? 'saved_pending_projection' : 'saved';
  }

  async function editJournalEntry(slice: TradeJournalEntry, closeLots: number, exitPrice: number, closedAtTime: number): Promise<PositionLineActionResult> {
    const latestSlice = state.journal.find(item => item.id === slice.id);
    if (!latestSlice) throw new Error('Запись закрытия уже удалена');
    slice = latestSlice;
    const position = state.positions.find(item => item.id === slice.positionId);
    const timedSlice = retimeJournalEntry(slice, closedAtTime, position?.openedAtTime, Date.now() / 1000);
    // При правке времени не запускаем финансовый пересчёт: сохраняем точные суммы и снимки.
    if (closeLots === slice.closeLots && exitPrice === slice.exitPrice) {
      const journal = state.journal.map(item => item.id === slice.id ? timedSlice : item);
      if (!persist({ ...state, journal })) return 'not_saved';
      const synced = await syncProjection(slice.ticker);
      const statusSaved = updateProjectionStatus(slice.ticker, synced);
      editingJournalId = undefined;
      const pending = !synced || !statusSaved;
      announce(pending ? 'Время закрытия сохранено; линия ожидает синхронизации.'
        : 'Время закрытия сохранено. Финансовый результат не изменился.', pending);
      return pending ? 'saved_pending_projection' : 'saved';
    }
    const entryPrice = position?.avgEntryPrice ?? slice.entryPrice;
    const direction = position?.direction ?? slice.direction;
    const initialLots = position?.initialLots ?? slice.positionInitialLots ?? slice.closeLots;
    if (entryPrice === undefined) throw new Error('В записи отсутствует цена входа для пересчёта');
    const existingSlices = state.journal.filter(item => item.positionId === slice.positionId);
    const totalEntryFee = position?.initialEntryFee ?? slice.positionInitialEntryFee
      ?? (position ? position.remainingEntryFee + aggregateClosedSlices(existingSlices).entryFeeSlice : slice.entryFeeSlice);
    const allForPosition = state.journal.filter(item => item.positionId === slice.positionId && item.id !== slice.id);
    const oldAllocated = aggregateClosedSlices(allForPosition).closeLots;
    const totalLots = initialLots - oldAllocated;
    if (!Number.isSafeInteger(closeLots) || closeLots <= 0 || closeLots > totalLots) throw new RangeError('Объём закрытия выходит за доступный исходный объём');
    const entryFeeSlice = allocateEntryFee(totalEntryFee, closeLots, initialLots);
    const brokerEntryTotal = position?.initialBrokerEntryFee ?? slice.positionInitialBrokerEntryFee ?? 0;
    const exchangeEntryTotal = position?.initialExchangeEntryFee ?? slice.positionInitialExchangeEntryFee ?? 0;
    const execution = slice.closingInstrumentSnapshot ?? slice.instrumentSnapshot ?? position?.instrumentSnapshot;
    if (!execution) throw new Error('Нет исторического snapshot спецификации сделки');
    const spec = { ticker: slice.ticker, ...execution };
    const recalculated = recalculateClosedSlice(slice, { closeLots, exitPrice, position: { avgEntryPrice: entryPrice, direction },
      entryFeeSlice, brokerEntryFeeSlice: allocateEntryFee(brokerEntryTotal, closeLots, initialLots),
      exchangeEntryFeeSlice: allocateEntryFee(exchangeEntryTotal, closeLots, initialLots), spec });
    const updatedSlice: TradeJournalEntry = { ...timedSlice, closeLots, exitPrice, entryPrice, direction,
      instrumentSnapshot: recalculated.instrumentSnapshot, closingInstrumentSnapshot: recalculated.closingInstrumentSnapshot,
      positionInitialLots: initialLots, positionInitialEntryFee: totalEntryFee,
      positionInitialBrokerEntryFee: brokerEntryTotal, positionInitialExchangeEntryFee: exchangeEntryTotal,
      entryFeeSlice: recalculated.entryFeeSlice,
      exitFee: recalculated.exitFee, grossPnL: recalculated.grossPnL, netPnL: recalculated.netPnL,
      brokerEntryFeeSlice: recalculated.brokerEntryFeeSlice, exchangeEntryFeeSlice: recalculated.exchangeEntryFeeSlice,
      brokerExitFee: recalculated.brokerExitFee, exchangeExitFee: recalculated.exchangeExitFee };
    const journal = state.journal.map(item => item.id === slice.id ? updatedSlice : item);
    const updatedPosition: PositionRecord | undefined = position ? reconcilePositionJournal(position, journal) : undefined;
    if (!persist({ ...state, positions: updatedPosition ? state.positions.map(item => item.id === updatedPosition.id ? updatedPosition : item) : state.positions, journal })) return 'not_saved';
    const synced = await syncProjection(slice.ticker);
    const statusSaved = updateProjectionStatus(slice.ticker, synced);
    editingJournalId = undefined;
    const pending = !synced || !statusSaved;
    announce(pending ? 'Закрытие пересчитано финансово; линия ожидает синхронизации.'
      : `Закрытие пересчитано. Изменение баланса ${money(recalculated.deltaNetPnL)}.`, pending);
    return pending ? 'saved_pending_projection' : 'saved';
  }

  async function removeJournalEntry(slice: TradeJournalEntry): Promise<PositionLineActionResult> {
    const latestSlice = state.journal.find(item => item.id === slice.id);
    if (!latestSlice) throw new Error('Запись закрытия уже удалена');
    slice = latestSlice;
    const position = state.positions.find(item => item.id === slice.positionId);
    const journal = state.journal.filter(item => item.id !== slice.id);
    let positions = state.positions;
    if (position) {
      positions = state.positions.map(item => item.id === position.id ? reconcilePositionJournal(item, journal) : item);
    }
    if (!persist({ ...state, positions, journal })) return 'not_saved';
    const synced = await syncProjection(slice.ticker);
    const statusSaved = updateProjectionStatus(slice.ticker, synced);
    editingJournalId = undefined;
    const pending = !synced || !statusSaved;
    announce(pending ? 'Запись удалена финансово; проекция ожидает повторной синхронизации.'
      : `Запись удалена. Её чистый результат ${money(slice.netPnL)} исключён из баланса.`, pending);
    render();
    return pending ? 'saved_pending_projection' : 'saved';
  }

  function row(label: string, value: string): HTMLElement {
    const item = document.createElement('div'); item.className = 'position-metric';
    item.dataset.metric = label;
    const name = document.createElement('span'); name.textContent = label;
    const number = document.createElement('strong'); number.textContent = value;
    item.append(name, number); return item;
  }
  function button(label: string, action: () => void, className = 'position-secondary'): HTMLButtonElement {
    const value = document.createElement('button'); value.type = 'button'; value.className = className; value.textContent = label;
    value.addEventListener('click', action); return value;
  }
  function portfolioSummary() {
    return calculatePositionPortfolio({ initialDeposit: state.settings.initialDeposit, closedSlices: state.journal,
      positions: state.positions, quotes: Object.fromEntries(prices), specs: state.settings.instrumentSpecs, defaultFeeConfig: state.settings.defaultFeeConfig,
      includeCommissionInRisk: state.settings.includeCommissionInRisk });
  }
  type Summary = ReturnType<typeof portfolioSummary>;

  function accountValues(summary: Summary): Record<string, string> {
    return {
      'Денежный баланс': money(summary.account?.cashBalance),
      'Эквити': summary.quotesComplete ? money(summary.account?.equity) : '—',
      'Доходность': toolbarPercent,
      'Плавающий чистый PnL': toolbarPnl,
      'Номинал по доступным котировкам': money(summary.totalNotional),
      'Занятое ГО': summary.marginUnknown ? 'Неизвестно: проверьте спецификации' : money(summary.marginUsed),
      'Свободные средства': summary.freeFunds === null ? 'Неизвестно из-за ГО' : money(summary.freeFunds),
    };
  }
  function renderAccount(host: HTMLElement, summary: Summary, values: Record<string, string>): void {
    const card = document.createElement('div'); card.className = 'position-account-grid';
    for (const [label, value] of Object.entries(values)) card.append(row(label, value));
    host.replaceChildren(card);
    if (!state.settings.initialDeposit) {
      const hint = document.createElement('p'); hint.className = 'position-hint'; hint.textContent = 'Задайте начальный депозит для расчёта эквити и доходности.'; host.append(hint);
    }
    const hint = document.createElement('p');
    hint.className = 'position-hint position-missing-quotes';
    hint.textContent = 'Для части тикеров нет котировки в текущей сессии. Их плавающий PnL не включён в эквити.';
    hint.hidden = summary.quotesComplete;
    host.append(hint);
  }
  function updateToolbar(summary: Summary): void {
    const deposit = state.settings.initialDeposit;
    const numericReturn = deposit > 0 && summary.quotesComplete && summary.account
      ? (summary.account.equity - deposit) / deposit * 100 : NaN;
    const toolbarReturn = byId<HTMLButtonElement>('positions-open');
    toolbarPercent = Number.isFinite(numericReturn)
      ? (numericReturn >= 0 ? '+' : '') + returnFormat.format(numericReturn) + '%' : '—';
    toolbarPnl = summary.quotesComplete ? money(summary.openNetPnL) : '—';
    const stale = state.positions.some(item => item.status !== 'closed' && item.openLots > 0
      && prices.has(item.ticker) && quoteFreshness.get(item.ticker) === 'stale');
    toolbarReturn.dataset.stale = String(stale);
    toolbarReturn.dataset.percentSign = !Number.isFinite(numericReturn) || Math.abs(numericReturn) < 0.005 ? 'neutral' : numericReturn < 0 ? 'negative' : 'positive';
    toolbarReturn.dataset.pnlSign = !summary.quotesComplete || !Number.isFinite(summary.openNetPnL) || summary.openNetPnL === 0 ? 'neutral' : summary.openNetPnL < 0 ? 'negative' : 'positive';
    renderToolbarValue();
    toolbarReturn.title = 'Открыть позиции и журнал';
  }

  function refreshLiveValues(): void {
    const summary = portfolioSummary();
    updateToolbar(summary);
    if (!dialog.open) return;
    const values = accountValues(summary);
    for (const hostId of ['position-account', 'journal-account']) {
      const host = byId<HTMLElement>(hostId);
      const hint = host.querySelector<HTMLElement>('.position-missing-quotes');
      if (hint) hint.hidden = summary.quotesComplete;
      for (const metric of host.querySelectorAll<HTMLElement>(':scope > .position-account-grid [data-metric]')) {
        const value = metric.querySelector('strong');
        if (value && values[metric.dataset.metric ?? ''] !== undefined) value.textContent = values[metric.dataset.metric!]!;
      }
    }
    const cards = new Map(Array.from(byId('open-position-list').querySelectorAll<HTMLElement>('[data-position-id]'),
      card => [card.dataset.positionId, card] as const));
    for (const position of summary.positions) {
      const card = cards.get(position.positionId);
      if (!card) continue;
      const values: Record<string, string> = {
        'Оценка комиссии закрытия': money(position.valuation?.estExitFee), 'Текущая цена': priceText(position.quote?.price), 'Номинал': money(position.valuation?.currentNotional),
        'Чистый плавающий PnL': money(position.valuation?.netUnrealizedPnL), 'PnL %': percent(position.valuation?.netUnrealizedPct),
        'Безубыточность': priceText(position.valuation?.executableBreakEvenPrice),
        'ГО': position.margin.marginUnknown ? 'Неизвестно' : money(position.margin.requiredMargin),
      };
      for (const metric of card.querySelectorAll<HTMLElement>('.position-account-grid [data-metric]')) {
        const value = metric.querySelector('strong');
        if (value && values[metric.dataset.metric ?? ''] !== undefined) value.textContent = values[metric.dataset.metric!]!;
      }
    }
  }
  // Пустое время при новом закрытии означает момент подтверждения, а не момент открытия формы.
  // Часовой пояс фиксируется для конкретного поля; неизменённый текст сохраняет точный UTC
  // даже на повторяющемся локальном часу при переходе с летнего времени.
  function closeTimeField(initial?: number) {
    const zone = displayTimezone();
    const label = document.createElement('label'); label.className = 'position-close-time';
    label.textContent = 'Дата и время закрытия (' + displayTimezoneTag() + ')' + (initial === undefined ? ' · пусто — сейчас' : '');
    const input = document.createElement('input'); input.type = 'datetime-local'; input.step = '1';
    input.setAttribute('aria-label', 'Дата и время закрытия');
    input.required = initial !== undefined;
    label.dataset.zone = displayTimezoneTag();
    const original = initial === undefined ? '' : displayDateTimeLocal(initial, true, zone);
    input.value = original;
    // HTML нормализует строку datetime-local, в частности убирает нулевые секунды.
    const normalized = input.value;
    label.append(input);
    return { label, read: () => initial !== undefined && input.value === normalized ? initial
      : !input.value && initial === undefined ? Date.now() / 1000 : displayDateTimeToUnix(input.value, zone),
      format: (time: number) => displayDateTimeLocal(time, true, zone).replace('T', ' ') + ' (' + label.dataset.zone + ')' };
  }

  function renderOpenPositions(portfolio: Summary): void {
    const host = byId<HTMLElement>('open-position-list'); host.replaceChildren();
    const allPositions = state.positions.filter(position => position.status !== 'closed' && position.openLots > 0);
    if (!allPositions.length) { const empty = document.createElement('p'); empty.className = 'position-hint'; empty.textContent = 'Нет открытых позиций.'; host.append(empty); return; }
    const byPosition = new Map(portfolio.positions.map(item => [item.positionId, item]));
    for (const position of allPositions) {
      const item = document.createElement('details'); item.className = 'position-card position-collapsible'; item.dataset.positionId = position.id;
      item.open = expandedPositions.has(position.id);
      item.ontoggle = () => { if (item.open) expandedPositions.add(position.id); else expandedPositions.delete(position.id); };
      const head = document.createElement('summary'); const title = document.createElement('strong');
      title.textContent = `${position.ticker} · ${position.direction === 'long' ? 'Long' : 'Short'} · ${position.openLots} из ${position.initialLots} лот${position.status === 'closed' || position.openLots === 0 ? ' · закрыта' : ''}`;
      const openedAtLabel = position.openedAtTime === 0 ? 'Дата/время входа требуют уточнения'
        : new Date(position.openedAtTime * 1000).toLocaleString('ru-RU');
      const entry = document.createElement('small'); entry.textContent = `Вход ${priceText(position.avgEntryPrice)} · ${openedAtLabel}`;
      head.append(title, entry); item.append(head);
      const current = byPosition.get(position.id);
      const valuation = current?.valuation;
      const currentPrice = current?.quote?.price;
      const metrics = document.createElement('div'); metrics.className = 'position-account-grid';
      const entrySources = position.entryFeeSources;
      const sourceLabel = (source: 'actual' | 'estimated' | undefined) => source === 'actual' ? 'факт' : 'расчёт';
      metrics.append(row('Комиссия входа, зафиксирована · брокер / биржа',
        `${money(position.initialBrokerEntryFee)} (${sourceLabel(entrySources?.broker)}) / ${money(position.initialExchangeEntryFee)} (${sourceLabel(entrySources?.exchange)})`),
        row('Оценка комиссии закрытия', money(valuation?.estExitFee)));
      metrics.append(row('Текущая цена', priceText(currentPrice)), row('Номинал', money(valuation?.currentNotional)),
        row('Чистый плавающий PnL', money(valuation?.netUnrealizedPnL)), row('PnL %', percent(valuation?.netUnrealizedPct)),
        row('Безубыточность', priceText(valuation?.executableBreakEvenPrice)),
        row('ГО', current?.margin.marginUnknown ? 'Неизвестно' : money(current?.margin.requiredMargin)));
      item.append(metrics);
      const controls = document.createElement('div'); controls.className = 'position-controls';
      const followLabel = document.createElement('label'); followLabel.className = 'position-check';
      const follow = document.createElement('input'); follow.type = 'checkbox'; follow.checked = position.autoFollow ?? false;
      const followText = document.createElement('span'); followText.textContent = 'Автоследование'; followLabel.append(follow, followText);
      follow.onchange = () => togglePositionSettings(position, follow);
      const offsetLabel = document.createElement('label'); offsetLabel.textContent = 'Баров влево';
      const offset = document.createElement('input'); offset.type = 'number'; offset.min = '0'; offset.step = '1'; offset.value = String(position.followOffsetBars ?? 0);
      offset.dataset.followOffset = 'true'; offset.onchange = () => togglePositionSettings(position, offset); offsetLabel.append(offset);
      controls.append(followLabel, offsetLabel);
      const toggleLink = button(state.settings.showAverageEntryLine ? 'Скрыть среднюю цену' : 'Показать среднюю цену', () => {
        const value = !state.settings.showAverageEntryLine;
        if (!persist({ ...state, settings: { ...state.settings, showAverageEntryLine: value } })) return;
        chart.setShowAverageEntryLine(value); render();
      });
      const edit = button('Редактировать', () => startEdit(position));
      const remove = button('Удалить позицию', () => removePosition(position), 'position-danger');
      const visibilityPending = position.drawingSyncStatus === 'error' || position.drawingSyncStatus === 'pending';
      const hidden = position.drawingVisibility === 'hidden';
      const visibilityLabel = visibilityPending ? (hidden ? 'Повторить скрытие' : 'Восстановить линию')
        : hidden ? 'Показать на графике' : 'Скрыть на графике';
      const targetVisibility = visibilityPending ? (hidden ? 'hidden' : 'visible') : hidden ? 'visible' : 'hidden';
      const visibility = button(visibilityLabel, () => void togglePositionVisibility(position, targetVisibility));
      visibility.dataset.positionVisibility = position.drawingVisibility ?? 'visible';
      controls.append(toggleLink, visibility, edit, remove); item.append(controls);
      if (position.status !== 'closed' && position.openLots > 0) {
      const closeForm = document.createElement('form'); closeForm.className = 'position-close-form';
      const closeQty = document.createElement('input'); closeQty.type = 'number'; closeQty.min = '1'; closeQty.step = '1'; closeQty.max = String(position.openLots); closeQty.value = String(position.openLots); closeQty.required = true; closeQty.setAttribute('aria-label', 'Количество лотов для закрытия');
      const closePrice = document.createElement('input'); closePrice.type = 'number'; closePrice.min = '0'; closePrice.step = 'any'; closePrice.required = true; closePrice.value = currentPrice ? String(currentPrice) : ''; closePrice.setAttribute('aria-label', 'Цена закрытия');
      const closeButton = document.createElement('button'); closeButton.type = 'submit'; closeButton.className = 'position-primary'; closeButton.textContent = 'Закрыть объём';
      const closeTime = closeTimeField();
      closeForm.append(closeQty, closePrice, closeButton, closeTime.label);
      closeForm.onsubmit = async event => {
        event.preventDefault(); closeButton.disabled = true;
        try {
          const lots = closeQty.valueAsNumber, price = closePrice.valueAsNumber;
          const result = await withOperationLock(`position:${position.id}`, async () => {
            const latest = state.positions.find(item => item.id === position.id);
            if (!latest || latest.status === 'closed' || !Number.isSafeInteger(lots) || lots <= 0 || lots > latest.openLots || !Number.isFinite(price) || price <= 0) {
              announce('Проверьте объём и цену закрытия.', true); return 'not_saved';
            }
            const exitTime = validateCloseTimestamp(closeTime.read(), latest.openedAtTime, Date.now() / 1000);
            if (!window.confirm(`Действительно закрыть ${lots} из ${latest.openLots} лот позиции ${latest.ticker} · ${latest.direction === 'long' ? 'Long' : 'Short'} по цене ${price}, время ${closeTime.format(exitTime)}?\n\nЗакрытие будет записано в журнал и изменит расчёт баланса.\nОтмена — ничего не изменять.`)) return 'not_saved';
            return performClose(latest, lots, price, exitTime);
          });
          if (result !== 'not_saved') render();
        }
        catch (error) { announce(error instanceof Error ? error.message : 'Не удалось закрыть позицию.', true); }
        finally { closeButton.disabled = false; }
      };
      item.append(closeForm);
      }
      host.append(item);
    }
  }

  function renderJournal(): void {
    const host = byId<HTMLElement>('trade-journal-list'); host.replaceChildren();
    const entries = [...state.journal].sort((a, b) => b.closedAtTime - a.closedAtTime);
    if (!entries.length) { const empty = document.createElement('p'); empty.className = 'position-hint'; empty.textContent = 'Закрытых сделок пока нет.'; host.append(empty); return; }
    const positionsById = new Map(state.positions.map(position => [position.id, position]));
    for (const entry of entries) {
      const card = document.createElement('details'); card.className = 'position-card position-collapsible journal-entry';card.dataset.journalId=entry.id;
      card.open = expandedJournal.has(entry.id) || editingJournalId === entry.id;
      card.ontoggle = () => { if (card.open) expandedJournal.add(entry.id); else expandedJournal.delete(entry.id); };
      const head = document.createElement('summary'); const title = document.createElement('strong');
      title.textContent = `${entry.ticker} · ${entry.direction === 'long' ? 'Long' : 'Short'} · закрыто ${entry.closeLots} лот`;
      const stamp = document.createElement('small'); stamp.textContent = localDateTimeValue(entry.closedAtTime).replace('T', ' ') + ' (' + displayTimezoneTag() + ')'; head.append(title, stamp); card.append(head);
      const linkedPosition = positionsById.get(entry.positionId);
      const entryPrice = linkedPosition?.avgEntryPrice ?? entry.entryPrice;
      const entrySnapshot = entry.instrumentSnapshot ?? linkedPosition?.instrumentSnapshot;
      const entryNotional = entrySnapshot && entryPrice !== undefined
        ? calculateNotional(entry.closeLots, entryPrice, pointValue({ ticker: entry.ticker, ...entrySnapshot })) : undefined;
      const pnlPercent = entryNotional ? calculatePnlPercent(entry.netPnL, entryNotional) : null;
      const headlinePnl = document.createElement('span'); headlinePnl.className = 'position-journal-pnl'; headlinePnl.textContent = money(entry.netPnL);
      const headlinePct = document.createElement('span'); headlinePct.className = 'position-journal-pct'; headlinePct.textContent = percent(pnlPercent);
      head.append(headlinePnl, headlinePct);
      const fees = document.createElement('div'); fees.className = 'position-account-grid';
      fees.append(row('Вход · брокер / биржа', entry.brokerEntryFeeSlice === undefined || entry.exchangeEntryFeeSlice === undefined
        ? money(entry.entryFeeSlice) : `${money(entry.brokerEntryFeeSlice)} / ${money(entry.exchangeEntryFeeSlice)}`),
        row('Выход · брокер / биржа', entry.brokerExitFee === undefined || entry.exchangeExitFee === undefined
          ? money(entry.exitFee) : `${money(entry.brokerExitFee)} / ${money(entry.exchangeExitFee)}`),
        row('Вход / выход', `${priceText(entryPrice)} / ${priceText(entry.exitPrice)}`),
        row('Валовый PnL', money(entry.grossPnL)), row('Чистый PnL', money(entry.netPnL)), row('PnL % от номинала входа', percent(pnlPercent)));
      card.append(fees);
      const actions = document.createElement('div'); actions.className = 'position-controls';
      const visibilityPending = entry.drawingSyncStatus === 'error' || entry.drawingSyncStatus === 'pending';
      const hidden = entry.drawingVisibility === 'hidden';
      const visibilityLabel = visibilityPending ? (hidden ? 'Повторить скрытие' : 'Восстановить линию')
        : hidden ? 'Показать на графике' : 'Скрыть на графике';
      const visibility = button(visibilityLabel, () => void toggleJournalVisibility(entry, visibilityPending
        ? (hidden ? 'hidden' : 'visible') : hidden ? 'visible' : 'hidden'));
      visibility.dataset.journalVisibility = entry.drawingVisibility ?? 'visible';
      actions.append(visibility,
        button('Редактировать', () => { editingJournalId = editingJournalId === entry.id ? undefined : entry.id; renderJournal(); }),
        button('Удалить', () => { void withOperationLock(`journal:${entry.id}`, () => removeJournalEntry(entry))
          .catch(error => announce(error instanceof Error ? error.message : 'Не удалось удалить запись.', true)); }, 'position-danger'));
      card.append(actions);
      if (editingJournalId === entry.id) {
        const form = document.createElement('form'); form.className = 'position-close-form';
        const lots = document.createElement('input'); lots.type = 'number'; lots.min = '1'; lots.step = '1'; lots.value = String(entry.closeLots); lots.required = true; lots.setAttribute('aria-label', 'Количество закрытых лотов');
        const exit = document.createElement('input'); exit.type = 'number'; exit.min = '0'; exit.step = 'any'; exit.value = String(entry.exitPrice); exit.required = true; exit.setAttribute('aria-label', 'Цена выхода');
        const save = document.createElement('button'); save.type = 'submit'; save.className = 'position-primary'; save.textContent = 'Сохранить пересчёт';
        const closeTime = closeTimeField(entry.closedAtTime);
        form.append(lots, exit, save, closeTime.label); form.onsubmit = async event => {
          event.preventDefault(); if (editingJournalId !== entry.id) return; save.disabled = true;
          try { await withOperationLock(`journal:${entry.id}`, () => editJournalEntry(entry, lots.valueAsNumber, exit.valueAsNumber, closeTime.read())); render(); }
          catch (error) { announce(error instanceof Error ? error.message : 'Не удалось пересчитать запись.', true); }
          finally { save.disabled = false; }
        };
        card.append(form);
      }
      host.append(card);
    }
  }
  function changeDeposit(input: HTMLInputElement): void {
    const value = input.valueAsNumber;
    if (!Number.isFinite(value) || value < 0) { announce('Депозит должен быть конечным неотрицательным числом.', true); return; }
    if (persist({ ...state, settings: { ...state.settings, initialDeposit: value } })) {
      byId<HTMLInputElement>('position-initial-deposit').value = String(value || '');
      byId<HTMLInputElement>('journal-initial-deposit').value = String(value || '');
      announce('Начальный депозит сохранён. Баланс пересчитан по журналу.');
      render();
    }
  }
  byId<HTMLInputElement>('position-initial-deposit').onchange = event => changeDeposit(event.currentTarget as HTMLInputElement);
  byId<HTMLInputElement>('journal-initial-deposit').onchange = event => changeDeposit(event.currentTarget as HTMLInputElement);
  byId<HTMLInputElement>('position-average-line').onchange = event => {
    const value = (event.currentTarget as HTMLInputElement).checked;
    if (persist({ ...state, settings: { ...state.settings, showAverageEntryLine: value } })) chart.setShowAverageEntryLine(value);
  };
  function render(): void {
    byId<HTMLInputElement>('position-initial-deposit').value = String(state.settings.initialDeposit || '');
    byId<HTMLInputElement>('journal-initial-deposit').value = String(state.settings.initialDeposit || '');
    byId<HTMLInputElement>('position-average-line').checked = state.settings.showAverageEntryLine;
    const summary = portfolioSummary();
    updateToolbar(summary);
    const values = accountValues(summary);
    renderAccount(byId('position-account'), summary, values);
    renderAccount(byId('journal-account'), summary, values);
    renderOpenPositions(summary);
    renderJournal();
  }

  function portfolioInstruments(): Instrument[] {
    return [...new Set(state.positions.filter(position => position.openLots > 0 && position.status !== 'closed').map(position => position.ticker))]
      .map(ticker => findInstrument(ticker)).filter((instrument): instrument is Instrument => Boolean(instrument));
  }

  if (state.storageWarning) announce('Некорректные или недоступные сохранённые данные заменены безопасными значениями.', true);
  else if (storage === volatileStorage) announce('LocalStorage недоступен: изменения будут храниться до закрытия вкладки.', true);
  chart.setShowAverageEntryLine(state.settings.showAverageEntryLine);
  updateToolbar(portfolioSummary());
  return {
    async moveFinancialAnchor(ticker,expected,handle,point){
      if(dialog.open||entrySubmitting||!isEditablePortfolioLine(expected)||!validFinancialAnchor(point)||
        (handle!==0&&handle!==1)||!chart.canMoveAuxiliaryPosition(ticker,expected))return false;
      const target=resolveFinancialSelection(ticker,expected,state.positions,state.journal);
      const position=target?.kind==='position'?state.positions.find(p=>p.id===target.id&&p.ticker===ticker):undefined;
      if(!position||position.drawingSyncStatus==='pending'||position.drawingSyncStatus==='error'||
        position.openLots!==expected.positionLink!.lots||position.avgEntryPrice!==expected.points[0].price||
        position.openedAtTime!==expected.points[0].time)return false;
      if(handle===1){
        const result=await withOperationLock('position:'+position.id,async()=>{
          if(!await chart.moveAuxiliaryPositionEnd(ticker,expected,point))return 'not_saved';
          const latest=state.positions.find(p=>p.id===position.id&&p.ticker===ticker);
          if(!latest||latest.autoFollow!==false)return 'not_saved';
          const synced=await syncProjection(ticker);
          const statusSaved=updateProjectionStatus(ticker,synced);
          return synced&&statusSaved?'saved':'saved_pending_projection';
        });
        return result==='saved';
      }
      const spec=specFromPosition(position);
      if(!spec||point.time>Date.now()/1000||
        (point.time===expected.points[0].time&&point.price===expected.points[0].price)||
        state.journal.some(slice=>slice.positionId===position.id&&point.time>slice.closedAtTime))return false;
      return await handlePositionLineAction({kind:'save',ticker,drawingId:expected.id,positionId:position.id,
        direction:position.direction,lots:position.initialLots,entryPrice:point.price,openedAtTime:point.time,
        entryFeeAllocated:position.remainingEntryFee,autoFollow:position.autoFollow??false,
        followOffsetBars:position.followOffsetBars??0,badgeAnchor:position.badgeAnchor??expected.badgeAnchor??'right',
        spec,coordinateEdit:true,updateDefaultFeeConfig:false})==='saved';
    },
    openForDataLine(instrument,quote,line){
      if(dialog.open||entrySubmitting||!Number.isFinite(quote.price)||quote.price<=0||!Number.isFinite(quote.time)||
        !isPromotableLine(line)||line.points[0].time>Date.now()/1000||
        !chart.canPromoteAuxiliaryLine(instrument.ticker,line)||
        state.positions.some(p=>p.ticker===instrument.ticker&&p.drawingId===line.id))return false;
      auxiliaryMarket={instrument,quote:{...quote}};
      resetEntryForm();
      promotionDraft={ticker:instrument.ticker,line};
      const entry=byId<HTMLInputElement>('position-entry-price');
      entry.value=String(line.points[0].price);entry.readOnly=true;
      openedAtInput.value=localDateTimeValue(line.points[0].time);openedAtInput.readOnly=true;
      const link=byId<HTMLInputElement>('position-link-line');link.checked=true;link.disabled=true;
      byId<HTMLButtonElement>('position-submit').textContent='Связать с линией';
      byId<HTMLButtonElement>('position-cancel-edit').hidden=false;
      open('entry');
      announce('Вход взят из первой точки линии '+instrument.ticker+'. Проверьте объём, направление и комиссии.');
      return true;
    },
    openForDrawing(instrument,quote,line){
      if(dialog.open||entrySubmitting||!Number.isFinite(quote.price)||quote.price<=0||!Number.isFinite(quote.time))return false;
      const target=resolveFinancialSelection(instrument.ticker,line,state.positions,state.journal);
      if(!target)return false;
      auxiliaryMarket={instrument,quote:{...quote}};
      resetEntryForm();editingJournalId=undefined;
      open(target.kind==='position'?'open':'journal');
      const selector=target.kind==='position'?'data-position-id':'data-journal-id';
      const card=dialog.querySelector<HTMLElement>('['+selector+'="'+CSS.escape(target.id)+'"]');
      if(card){
        card.classList.add('position-selected-from-chart');
        card.scrollIntoView({block:'nearest'});
      }
      announce(target.kind==='position'?'Выбрана позиция '+instrument.ticker:'Выбрано закрытие '+instrument.ticker);
      return true;
    },
    openForMarket(instrument,quote){
      if(dialog.open||entrySubmitting||!Number.isFinite(quote.price)||quote.price<=0||!Number.isFinite(quote.time))return false;
      auxiliaryMarket={instrument,quote:{...quote}};
      resetEntryForm();
      announce('График '+instrument.ticker+' · цена из выбранного окна. Позиции и журнал общие.');
      open('entry');
      return true;
    },
    setMarket(instrument, quote) {
      if (!Number.isFinite(quote.price) || quote.price <= 0 || !Number.isFinite(quote.time)) return;
      primaryMarket={instrument,quote:{...quote}};
      if(auxiliaryMarket||editingPositionId){refreshLiveValues();return;}
      const tickerChanged = currentInstrument?.ticker !== instrument.ticker;
      currentInstrument = instrument; currentQuote = quote;
      if (!editingPositionId && tickerChanged) entryPriceEdited = false;
      if (!editingPositionId && tickerChanged) {
        fillSpec(instrument);
        const entry = byId<HTMLInputElement>('position-entry-price');
        if (!entryPriceEdited && document.activeElement !== entry) entry.value = String(quote.price);
      }
      refreshLiveValues();
    },
    openTickers: portfolioInstruments,
    subscribeOpenTickers(listener) {
      tickerListeners.add(listener);
      return () => tickerListeners.delete(listener);
    },
    setPortfolioMarket(instrument, quote, lastMinute, marketClosed = false, snapshotTime = quote.time) {
      const prior = prices.get(instrument.ticker);
      const priorSnapshot = quoteSnapshotTimes.get(instrument.ticker) ?? -Infinity;
      if (!Number.isFinite(quote.price) || quote.price <= 0 || !Number.isFinite(quote.time) || !Number.isFinite(snapshotTime)
        || (prior && prior.time > quote.time) || snapshotTime < priorSnapshot) return;
      const stale = lastMinute === undefined || Date.now() / 1000 - lastMinute > 20 * 60;
      const freshness = !marketClosed && stale ? 'stale' : 'fresh';
      quoteSnapshotTimes.set(instrument.ticker, snapshotTime);
      if (prior?.time === quote.time && prior.price === quote.price && quoteFreshness.get(instrument.ticker) === freshness) return;
      prices.set(instrument.ticker, quote);
      quoteFreshness.set(instrument.ticker, freshness);
      refreshLiveValues();
    },
    setPortfolioMarketError(message) {
      portfolioMarketStatus.textContent = message ?? '';
      portfolioMarketStatus.dataset.error = String(Boolean(message));
    },
    clearPortfolioMarket(ticker) {
      if (!portfolioInstruments().some(instrument => instrument.ticker === ticker)) {
        prices.delete(ticker); quoteSnapshotTimes.delete(ticker); quoteFreshness.delete(ticker);
      }
      refreshLiveValues();
    },
  };
}
