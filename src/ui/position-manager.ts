import {
  aggregateClosedSlices, allocateEntryFee, applyPartialClose, calculateEntryPlan, calculateNotional,
  calculatePnlPercent, calculatePositionPortfolio, calculateMarginRequirement, openPositionRecord,
  pointValue, recalculateClosedSlice, remainingEntryFee, sideFeeBreakdown, DEFAULT_FEE_CONFIG, resolveSideFeeBreakdown,
} from '../position-engine/index';
import type { InstrumentSpec, PositionRecord } from '../position-engine/index';
import { findInstrument } from '../data/instruments';
import type { Instrument } from '../data/instruments';
import type { mountChart } from '../chart/candlesticks';
import type { BadgeAnchor, Drawing } from '../drawings/model';
import { loadPositionPortfolio, savePositionPortfolio } from '../storage/position-portfolio';
import type { PositionPortfolioState, StorageLike, TradeJournalEntry } from '../storage/position-portfolio';
import { reconcilePositionJournal } from '../storage/position-transactions';
import type { PositionLineAction, PositionLineActionResult } from '../drawings/position-line-actions';
import { displayDateTimeLocal, displayDateTimeToUnix, displayTimezoneTag, onDisplayTimezoneChange } from '../chart/display-time';
import { exportPositionBackup, restoreRawPositionBackup } from '../storage/position-portfolio';
import { exportDrawings, saveDrawings } from '../storage/drawings';
import { emptyDocument } from '../drawings/model';
import type { DrawingDocument } from '../drawings/model';
import { planLocalPortfolioImport } from '../storage/local-portfolio-import';
import type { LocalPortfolioImportPlan } from '../storage/local-portfolio-import';

const modalMarkup = `
<dialog id="position-manager" class="position-manager" aria-labelledby="position-manager-title">
  <header class="debug-heading"><h2 id="position-manager-title">Позиции и журнал</h2><form method="dialog"><button class="debug-close" aria-label="Закрыть">×</button></form></header>
  <nav class="position-tabs" aria-label="Разделы торговли">
    <button type="button" data-position-tab="entry" aria-pressed="true">Открыть</button>
    <button type="button" data-position-tab="open" aria-pressed="false">Позиции</button>
    <button type="button" data-position-tab="journal" aria-pressed="false">Журнал</button>
  </nav>
  <p class="position-status" id="position-status" role="status" aria-live="polite"></p>
  <div class="position-panels">
    <section data-position-panel="entry">
      <form id="position-entry-form" class="position-form">
        <div class="position-grid">
          <label>Тикер <output id="position-ticker">—</output></label>
          <label>Направление<select id="position-direction"><option value="long">Long</option><option value="short">Short</option></select></label>
          <label>Цена входа<input id="position-entry-price" type="number" min="0" step="any" inputmode="decimal" required></label>
          <label>Дата и время входа <small id="position-timezone"></small><input id="position-opened-at" type="datetime-local" step="1" required></label>
          <label>Stop Loss<input id="position-stop-loss" type="number" min="0" step="any" inputmode="decimal" required></label>
          <label>Take Profit<input id="position-take-profit" type="number" min="0" step="any" inputmode="decimal"></label>
          <label>Количество контрактов / лотов<input id="position-qty" type="number" min="1" step="1" inputmode="numeric" required></label>
          <label>Шаг цены<input id="position-tick-size" type="number" min="0" step="any" inputmode="decimal" required></label>
          <label>Стоимость шага, ₽<input id="position-tick-value" type="number" min="0" step="any" inputmode="decimal" required></label>
          <label>Размер лота (справочно)<input id="position-lot-size" type="number" min="0" step="any" inputmode="decimal" required></label>
          <label>ГО на контракт / лот, ₽<input id="position-go" type="number" min="0" step="any" inputmode="decimal" placeholder="Не задано"></label>
          <label>Комиссия брокера, % за сторону<input id="position-broker-pct" type="number" min="0" max="99.999" step="any" inputmode="decimal" value="0"></label>
          <label>Комиссия биржи, ₽ за сторону<input id="position-exchange-fee" type="number" min="0" step="any" inputmode="decimal" value="0"></label>
          <label>Риск<select id="position-risk-mode"><option value="percent">% депозита</option><option value="amount">Сумма, ₽</option></select></label>
          <label>Значение риска<input id="position-risk-value" type="number" min="0" step="any" inputmode="decimal" value="1"></label>
        </div>
        <label class="position-check"><input id="position-include-fees" type="checkbox" checked> Учитывать комиссии в риске</label>
        <button id="position-plan-button" class="position-secondary" type="button">Подставить количество по риску</button>
        <output id="position-plan" class="position-plan" aria-live="polite">Введите цены, депозит и спецификацию.</output>
        <fieldset class="position-link-options"><legend>Линия данных на графике</legend>
          <label class="position-check"><input id="position-link-line" type="checkbox" checked> Создать связанную линию данных</label>
          <label>Бейдж у точки 2<select id="position-badge-anchor"><option value="left">Слева</option><option value="center">По центру</option><option value="right">Справа</option></select></label>
          <label class="position-check"><input id="position-auto-follow" type="checkbox"> Следовать за ценой</label>
          <label>Баров левее последнего<input id="position-follow-offset" type="number" min="0" step="1" value="0" inputmode="numeric"></label>
        </fieldset>
        <div class="position-actions"><button id="position-submit" class="position-primary" type="submit">Открыть позицию</button><button id="position-cancel-edit" class="position-secondary" type="button" hidden>Отмена</button></div>
      </form>
    </section>
    <section data-position-panel="open" hidden>
      <div class="position-deposit"><label>Начальный депозит, ₽<input id="position-initial-deposit" type="number" min="0" step="any" inputmode="decimal" value="0"></label></div>
      <button id="position-import-open" class="position-secondary" type="button">Импорт позиций</button>
      <input id="position-import-file" type="file" accept="application/json,.json" hidden>
      <section id="position-import-preview" class="position-card" hidden aria-live="polite"></section>
      <div id="position-account" class="position-account"></div>
      <label class="position-check position-average"><input id="position-average-line" type="checkbox"> Линия средней цены на графике</label>
      <div id="open-position-list" class="position-list"></div>
    </section>
    <section data-position-panel="journal" hidden>
      <div class="position-deposit"><label>Начальный депозит, ₽<input id="journal-initial-deposit" type="number" min="0" step="any" inputmode="decimal" value="0"></label></div>
      <div id="journal-account" class="position-account"></div>
      <div id="trade-journal-list" class="position-list"></div>
    </section>
  </div>
</dialog>`;

type ChartBridge = Pick<ReturnType<typeof mountChart>,
  'setShowAverageEntryLine' | 'subscribePositionDrawings' | 'syncPositionProjection'
  | 'subscribePositionLineActions'>;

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
const isBadgeAnchor = (value: string): value is BadgeAnchor => value === 'left' || value === 'center' || value === 'right';

function specForInstrument(instrument: Instrument, stored?: InstrumentSpec, defaultFee = DEFAULT_FEE_CONFIG): InstrumentSpec {
  if (stored) return { ...stored, ticker: instrument.ticker, fee: defaultFee };
  const stock = instrument.type === 'share';
  return { ticker: instrument.ticker, kind: stock ? 'stock' : 'futures', lotSize: instrument.lotSize ?? 1,
    tickSize: instrument.tickSize ?? 0, tickValue: instrument.tickValue ?? 0, fee: { ...defaultFee } };
}
function specFromPosition(position: PositionRecord): InstrumentSpec | undefined {
  return position.instrumentSnapshot ? { ticker: position.ticker, ...position.instrumentSnapshot } : undefined;
}
export function installPositionManager(chart: ChartBridge): { setMarket(instrument: Instrument, quote: Quote): void } {
  const toolbar = document.querySelector<HTMLElement>('.toolbar-market');
  if (!toolbar) throw new Error('Не найдена панель выбора рынка');
  toolbar.insertAdjacentHTML('beforeend', '<button id="positions-open" class="position-toolbar-button" type="button">Позиции</button><button id="journal-open" class="position-toolbar-button" type="button">Журнал</button>');
  document.body.insertAdjacentHTML('beforeend', modalMarkup);
  const storage = (() => { try { return window.localStorage; } catch { return volatileStorage; } })();
  let state: PositionPortfolioState = loadPositionPortfolio(storage);
  let portfolioRevision = 0;
  const pendingOperations = new Set<string>();
  const prices = new Map<string, Quote>();
  let currentInstrument: Instrument | undefined;
  let currentQuote: Quote | undefined;
  let entryPriceEdited = false;
  let editingPositionId: string | undefined;
  let activeTab: 'entry' | 'open' | 'journal' = 'entry';
  let suppressDrawingSync = false;
  let editingJournalId: string | undefined;
  let importPlan: LocalPortfolioImportPlan | undefined;
  let importExistingIds = new Set<string>();
  const dialog = byId<HTMLDialogElement>('position-manager');
  const status = byId<HTMLElement>('position-status');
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
    if (!savePositionPortfolio(next, storage)) {
      state.storageWarning = true;
      announce('Не удалось сохранить торговые данные. Проверьте свободное место и настройки LocalStorage.', true);
      return false;
    }
    next.storageWarning = false;
    state = next;
    portfolioRevision++;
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
    activeTab = tab;
    for (const button of document.querySelectorAll<HTMLButtonElement>('[data-position-tab]')) {
      button.setAttribute('aria-pressed', String(button.dataset.positionTab === tab));
    }
    for (const key of ['entry', 'open', 'journal']) panel(key).hidden = key !== tab;
    if (tab !== 'entry') editingPositionId = undefined;
    render();
  }
  function open(tab: 'entry' | 'open' | 'journal'): void {
    setTab(tab);
    if (!dialog.open) dialog.showModal();
  }
  byId<HTMLButtonElement>('positions-open').onclick = () => open('open');
  byId<HTMLButtonElement>('journal-open').onclick = () => open('journal');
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
          resetEntryForm(); render(); setTab('open'); announce('Импорт завершён. Существующие ID не изменялись.');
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
  function depositBalance(): number {
    return state.settings.initialDeposit > 0
      ? calculatePositionPortfolio({ initialDeposit: state.settings.initialDeposit, closedSlices: state.journal, positions: [],
        quotes: {}, specs: state.settings.instrumentSpecs, includeCommissionInRisk: state.settings.includeCommissionInRisk }).account!.cashBalance
      : 0;
  }
  function actualEntryFeeOverrides(): { brokerFee?: number; exchangeFee?: number } | undefined {
    const position = state.positions.find(item => item.id === editingPositionId);
    if (!position?.entryFeeSources) return undefined;
    return { ...(position.entryFeeSources.broker === 'actual' && position.initialBrokerEntryFee !== undefined ? { brokerFee: position.initialBrokerEntryFee } : {}),
      ...(position.entryFeeSources.exchange === 'actual' && position.initialExchangeEntryFee !== undefined ? { exchangeFee: position.initialExchangeEntryFee } : {}) };
  }
  function calculatePlan(manualLots?: number) {
    const spec = currentSpec();
    const entryPrice = numberValue('position-entry-price'), stopLoss = numberValue('position-stop-loss'), takeProfit = numberValue('position-take-profit');
    if (!entryPrice || !stopLoss) throw new RangeError('Укажите цену входа и Stop Loss');
    if (state.settings.initialDeposit <= 0) throw new RangeError('Сначала укажите начальный депозит во вкладке «Позиции»');
    const plan = calculateEntryPlan({ deposit: depositBalance(), riskMode: byId<HTMLSelectElement>('position-risk-mode').value as 'percent' | 'amount',
      riskValue: numberValue('position-risk-value') ?? 0, direction: byId<HTMLSelectElement>('position-direction').value as 'long' | 'short',
      entryPrice, stopLoss, ...(takeProfit ? { takeProfit } : {}), spec,
      includeCommissionInRisk: byId<HTMLInputElement>('position-include-fees').checked,
      ...(actualEntryFeeOverrides() ? { actualEntryFees: actualEntryFeeOverrides() } : {}),
      ...(manualLots !== undefined ? { manualLots } : {}) });
    return { spec, plan, entryPrice, stopLoss, takeProfit };
  }
  function showPlan(): void {
    const output = byId<HTMLOutputElement>('position-plan');
    try {
      const { plan } = calculatePlan();
      const portfolio = calculatePositionPortfolio({ initialDeposit: state.settings.initialDeposit, closedSlices: state.journal,
        positions: state.positions.filter(position => position.id !== editingPositionId), quotes: Object.fromEntries(prices), specs: state.settings.instrumentSpecs, defaultFeeConfig: state.settings.defaultFeeConfig,
        includeCommissionInRisk: state.settings.includeCommissionInRisk });
      const manualLots = numberValue('position-qty');
      const manual = manualLots && Number.isSafeInteger(manualLots) && manualLots > 0
        ? calculateEntryPlan({ deposit: depositBalance(), riskMode: byId<HTMLSelectElement>('position-risk-mode').value as 'percent' | 'amount',
          riskValue: numberValue('position-risk-value') ?? 0, direction: byId<HTMLSelectElement>('position-direction').value as 'long' | 'short',
          entryPrice: numberValue('position-entry-price')!, stopLoss: numberValue('position-stop-loss')!, spec: currentSpec(),
          includeCommissionInRisk: byId<HTMLInputElement>('position-include-fees').checked, manualLots }) : undefined;
      const marginCap = portfolio.freeFunds === null ? null : calculateMarginRequirement(0, currentSpec(), portfolio.freeFunds).maxLotsByMargin;
      const margin = marginCap === null ? 'Доступный объём по ГО неизвестен.'
        : `Объём по риску: ${plan.recommendedLots}; доступно по ГО: ${marginCap}.`;
      const limit = manual && marginCap !== null && manualLots! > marginCap
        ? ' ВНИМАНИЕ: ручной объём превышает доступное ГО.' : '';
      const riskWarning = manual && manual.riskRub > plan.riskRub + 1e-8 ? ' ВНИМАНИЕ: риск ручного объёма выше расчётного объёма по риску.' : '';
      output.textContent = `По риску: ${plan.recommendedLots} · риск ручного объёма: ${manual ? `${money(manual.riskRub)} (${percent(manual.riskPct)})` : 'укажите целое qty'} · round fee ${money(manual?.estimatedRoundFee ?? plan.estimatedRoundFee)}. ${margin}${limit}${riskWarning}`;
    } catch (error) { output.textContent = error instanceof Error ? error.message : 'Проверьте параметры сделки.'; }
  }
  for (const id of ['position-entry-price', 'position-stop-loss', 'position-take-profit', 'position-risk-value', 'position-tick-size',
    'position-tick-value', 'position-lot-size', 'position-go', 'position-broker-pct', 'position-exchange-fee', 'position-direction', 'position-risk-mode', 'position-qty']) {
    byId<HTMLElement>(id).addEventListener('input', showPlan);
    byId<HTMLElement>(id).addEventListener('change', showPlan);
  }
  byId<HTMLInputElement>('position-entry-price').addEventListener('input', () => { entryPriceEdited = true; });
  byId<HTMLInputElement>('position-include-fees').onchange = showPlan;
  byId<HTMLButtonElement>('position-plan-button').onclick = () => {
    try { byId<HTMLInputElement>('position-qty').value = String(calculatePlan().plan.recommendedLots); showPlan(); }
    catch (error) { announce(error instanceof Error ? error.message : 'Не удалось рассчитать количество.', true); }
  };

  function resetEntryForm(): void {
    editingPositionId = undefined;
    entryPriceEdited = false;
    byId<HTMLFormElement>('position-entry-form').reset();
    byId<HTMLInputElement>('position-include-fees').checked = state.settings.includeCommissionInRisk;
    byId<HTMLSelectElement>('position-risk-mode').value = state.settings.riskMode;
    byId<HTMLInputElement>('position-risk-value').value = String(state.settings.riskValue);
    byId<HTMLSelectElement>('position-badge-anchor').value = state.settings.badgeAnchor;
    byId<HTMLInputElement>('position-auto-follow').checked = state.settings.autoFollow;
    byId<HTMLInputElement>('position-follow-offset').value = String(state.settings.followOffsetBars);
    byId<HTMLInputElement>('position-link-line').checked = true;
    byId<HTMLButtonElement>('position-submit').textContent = 'Открыть позицию';
    byId<HTMLButtonElement>('position-cancel-edit').hidden = true;
    byId<HTMLInputElement>('position-link-line').disabled = false;
    if (currentInstrument) {
      fillSpec(currentInstrument);
      byId<HTMLSelectElement>('position-direction').value = 'long';
      byId<HTMLInputElement>('position-entry-price').value = currentQuote ? String(currentQuote.price) : '';
    }
    openedAtInput.value = localDateTimeValue(Date.now() / 1000);
    showPlan();
  }
  byId<HTMLButtonElement>('position-cancel-edit').onclick = resetEntryForm;
  let entrySubmitting = false;
  byId<HTMLFormElement>('position-entry-form').addEventListener('submit', async event => {
    event.preventDefault();
    if (entrySubmitting) return;
    entrySubmitting = true;
    const submitButton = byId<HTMLButtonElement>('position-submit');
    submitButton.disabled = true;
    try {
      const qty = numberValue('position-qty');
      if (!qty || !Number.isSafeInteger(qty)) throw new RangeError('Количество должно быть целым положительным числом');
      const { spec, entryPrice, stopLoss, takeProfit } = calculatePlan(qty);
      const openedAtTime = displayDateTimeToUnix(openedAtInput.value);
      if (!Number.isFinite(openedAtTime) || openedAtTime < 0) throw new RangeError('Укажите дату и время входа');
      const direction = byId<HTMLSelectElement>('position-direction').value as 'long' | 'short';
      const plan = calculateEntryPlan({ deposit: depositBalance(), riskMode: byId<HTMLSelectElement>('position-risk-mode').value as 'percent' | 'amount',
        riskValue: numberValue('position-risk-value') ?? 0, direction, entryPrice, stopLoss, ...(takeProfit ? { takeProfit } : {}), spec,
        includeCommissionInRisk: byId<HTMLInputElement>('position-include-fees').checked, manualLots: qty,
        ...(actualEntryFeeOverrides() ? { actualEntryFees: actualEntryFeeOverrides() } : {}) });
      const followOffsetBars = numberValue('position-follow-offset') ?? 0;
      if (!Number.isSafeInteger(followOffsetBars) || followOffsetBars < 0) throw new RangeError('Смещение баров должно быть целым числом от нуля');
      const autoFollow = byId<HTMLInputElement>('position-auto-follow').checked;
      const settings = { ...state.settings, riskMode: byId<HTMLSelectElement>('position-risk-mode').value as 'percent' | 'amount',
        riskValue: numberValue('position-risk-value') ?? 0, includeCommissionInRisk: byId<HTMLInputElement>('position-include-fees').checked,
        badgeAnchor: byId<HTMLSelectElement>('position-badge-anchor').value as BadgeAnchor, autoFollow, followOffsetBars,
        defaultFeeConfig: { ...spec.fee }, instrumentSpecs: { ...state.settings.instrumentSpecs, [spec.ticker]: spec } };
      const isEditing = editingPositionId !== undefined;
      const existing = isEditing ? state.positions.find(position => position.id === editingPositionId) : undefined;
      if (isEditing && !existing) throw new Error('Редактируемая позиция больше не найдена');
      if (existing) {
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
          status: openLots > 0 ? 'open' : 'closed', stopLossPrice: stopLoss, takeProfitPrice: takeProfit,
          entryRiskRub: plan.riskRub, instrumentSnapshot: { kind: spec.kind, lotSize: spec.lotSize, tickSize: spec.tickSize,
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
      const record = openPositionRecord({ id: crypto.randomUUID(), ticker: spec.ticker, direction, lots: qty, entryPrice,
        entryFee: plan.entryFee, openedAtTime, spec, autoFollow, followOffsetBars,
        stopLossPrice: stopLoss, takeProfitPrice: takeProfit, entryRiskRub: plan.riskRub,
        brokerEntryFee: plan.brokerEntryFee, exchangeEntryFee: plan.exchangeEntryFee, entryFeeSources: plan.entryFeeSources });
      const nextPosition: PositionRecord = { ...record, initialEntryFee: plan.entryFee, initialBrokerEntryFee: plan.brokerEntryFee,
        initialExchangeEntryFee: plan.exchangeEntryFee };
      const wantsLine = byId<HTMLInputElement>('position-link-line').checked;
      if (wantsLine && !isBadgeAnchor(byId<HTMLSelectElement>('position-badge-anchor').value)) throw new RangeError('Некорректное положение бейджа');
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
    finally { entrySubmitting = false; submitButton.disabled = false; }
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
        if (!persist({ ...state, positions: state.positions.map(position => position.id === current.id
          ? { ...position, drawingVisibility: 'hidden' as const, drawingSyncStatus: 'pending' as const } : position) })) return 'not_saved';
        const synced = await syncProjection(current.ticker);
        const statusSaved = persist({ ...state, positions: state.positions.map(position => position.id === current.id
          ? { ...position, drawingSyncStatus: synced ? 'synced' as const : 'error' as const } : position) });
        if (!synced || !statusSaved) {
          announce('Настройка позиции сохранена; визуальная линия ожидает синхронизации.', true);
          return 'saved_pending_projection';
        }
        return 'saved';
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
      const riskPlan = existing?.stopLossPrice !== undefined
        ? calculateEntryPlan({ deposit: depositBalance(), riskMode: state.settings.riskMode, riskValue: state.settings.riskValue,
            direction: action.direction, entryPrice: action.entryPrice, stopLoss: existing.stopLossPrice,
            ...(existing.takeProfitPrice === undefined ? {} : { takeProfit: existing.takeProfitPrice }), spec: action.spec,
            includeCommissionInRisk: state.settings.includeCommissionInRisk, manualLots: action.lots })
        : undefined;
      const updated = existing
        ? { ...existing, direction: action.direction, initialLots: action.lots, openLots: action.lots - aggregate.closeLots,
          avgEntryPrice: action.entryPrice, openedAtTime: action.openedAtTime, initialEntryFee: fees.total, entryFeeSources: fees.sources,
          remainingEntryFee: remainingEntryFee(fees.total, aggregate.entryFeeSlice), initialBrokerEntryFee: fees.brokerFee,
          remainingBrokerEntryFee: remainingEntryFee(fees.brokerFee, aggregate.brokerEntryFee ?? 0),
          initialExchangeEntryFee: fees.exchangeFee,
          remainingExchangeEntryFee: remainingEntryFee(fees.exchangeFee, aggregate.exchangeEntryFee ?? 0),
          realizedPnL: aggregate.netPnL, realizedFees: aggregate.entryFeeSlice + aggregate.exitFee,
          entryRiskRub: riskPlan?.riskRub,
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
      if (slices.length) rollback = window.confirm(`У позиции ${position.ticker} есть ${slices.length} записей закрытия.\n\nОК — удалить их из журнала и отменить их влияние на депозит.\nОтмена — удалить позицию, оставить закрытия как историю.`);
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
    editingPositionId = position.id;
    currentInstrument = instrument;
    byId<HTMLOutputElement>('position-ticker').textContent = position.ticker;
    fillSpec(instrument, specFromPosition(position));
    byId<HTMLSelectElement>('position-direction').value = position.direction;
    byId<HTMLInputElement>('position-entry-price').value = String(position.avgEntryPrice);
    openedAtInput.value = localDateTimeValue(position.openedAtTime);
    byId<HTMLInputElement>('position-stop-loss').value = position.stopLossPrice === undefined ? '' : String(position.stopLossPrice);
    byId<HTMLInputElement>('position-take-profit').value = position.takeProfitPrice === undefined ? '' : String(position.takeProfitPrice);
    byId<HTMLInputElement>('position-qty').value = String(position.initialLots);
    byId<HTMLSelectElement>('position-risk-mode').value = state.settings.riskMode;
    byId<HTMLInputElement>('position-risk-value').value = String(state.settings.riskValue);
    byId<HTMLInputElement>('position-include-fees').checked = state.settings.includeCommissionInRisk;
    byId<HTMLSelectElement>('position-badge-anchor').value = position.badgeAnchor ?? state.settings.badgeAnchor;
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

  async function editJournalEntry(slice: TradeJournalEntry, closeLots: number, exitPrice: number): Promise<PositionLineActionResult> {
    const latestSlice = state.journal.find(item => item.id === slice.id);
    if (!latestSlice) throw new Error('Запись закрытия уже удалена');
    slice = latestSlice;
    const position = state.positions.find(item => item.id === slice.positionId);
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
    const updatedSlice: TradeJournalEntry = { ...slice, closeLots, exitPrice, entryPrice, direction,
      instrumentSnapshot: recalculated.instrumentSnapshot, closingInstrumentSnapshot: recalculated.closingInstrumentSnapshot,
      positionInitialLots: initialLots, positionInitialEntryFee: totalEntryFee,
      positionInitialBrokerEntryFee: brokerEntryTotal, positionInitialExchangeEntryFee: exchangeEntryTotal,
      entryFeeSlice: recalculated.entryFeeSlice,
      exitFee: recalculated.exitFee, grossPnL: recalculated.grossPnL, netPnL: recalculated.netPnL,
      brokerEntryFeeSlice: recalculated.brokerEntryFeeSlice, exchangeEntryFeeSlice: recalculated.exchangeEntryFeeSlice,
      brokerExitFee: recalculated.brokerExitFee, exchangeExitFee: recalculated.exchangeExitFee };
    const journal = state.journal.map(item => item.id === slice.id ? updatedSlice : item);
    const aggregate = aggregateClosedSlices(journal.filter(item => item.positionId === slice.positionId));
    const openLots = initialLots - aggregate.closeLots;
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
  function renderAccount(host: HTMLElement): void {
    host.replaceChildren();
    const summary = calculatePositionPortfolio({ initialDeposit: state.settings.initialDeposit, closedSlices: state.journal,
      positions: state.positions, quotes: Object.fromEntries(prices), specs: state.settings.instrumentSpecs, defaultFeeConfig: state.settings.defaultFeeConfig,
      includeCommissionInRisk: state.settings.includeCommissionInRisk });
    const card = document.createElement('div'); card.className = 'position-account-grid';
    card.append(row('Денежный баланс', money(summary.account?.cashBalance)));
    card.append(row('Эквити', money(summary.account?.equity)));
    card.append(row('Плавающий чистый PnL', money(summary.openNetPnL)));
    card.append(row('Номинал по доступным котировкам', money(summary.totalNotional)));
    card.append(row('Занятое ГО', summary.marginUnknown ? 'Неизвестно: проверьте спецификации' : money(summary.marginUsed)));
    card.append(row('Свободные средства', summary.freeFunds === null ? 'Неизвестно из-за ГО' : money(summary.freeFunds)));
    card.append(row('Риск открытых позиций', summary.riskRub === null ? 'Не задан SL или спецификация' : money(summary.riskRub)));
    host.append(card);
    if (!state.settings.initialDeposit) {
      const hint = document.createElement('p'); hint.className = 'position-hint'; hint.textContent = 'Задайте начальный депозит, чтобы рассчитывать риск и эквити.'; host.append(hint);
    }
    if (!summary.quotesComplete) {
      const hint = document.createElement('p'); hint.className = 'position-hint'; hint.textContent = 'Для части тикеров нет котировки в текущей сессии; их плавающий PnL не включён в эквити.'; host.append(hint);
    }
  }
  function refreshLiveValues(): void {
    const summary = calculatePositionPortfolio({ initialDeposit: state.settings.initialDeposit, closedSlices: state.journal,
      positions: state.positions, quotes: Object.fromEntries(prices), specs: state.settings.instrumentSpecs, defaultFeeConfig: state.settings.defaultFeeConfig,
      includeCommissionInRisk: state.settings.includeCommissionInRisk });
    const accountValues: Record<string, string> = {
      'Денежный баланс': money(summary.account?.cashBalance), 'Эквити': money(summary.account?.equity),
      'Плавающий чистый PnL': money(summary.openNetPnL), 'Номинал по доступным котировкам': money(summary.totalNotional),
      'Занятое ГО': summary.marginUnknown ? 'Неизвестно: проверьте спецификации' : money(summary.marginUsed),
      'Свободные средства': summary.freeFunds === null ? 'Неизвестно из-за ГО' : money(summary.freeFunds),
      'Риск открытых позиций': summary.riskRub === null ? 'Не задан SL или спецификация' : money(summary.riskRub),
    };
    for (const hostId of ['position-account', 'journal-account']) {
      const host = byId<HTMLElement>(hostId);
      for (const metric of host.querySelectorAll<HTMLElement>(':scope > .position-account-grid [data-metric]')) {
        const value = metric.querySelector('strong');
        if (value && accountValues[metric.dataset.metric ?? ''] !== undefined) value.textContent = accountValues[metric.dataset.metric!]!;
      }
    }
    for (const position of summary.positions) {
      const card = byId<HTMLElement>('open-position-list').querySelector<HTMLElement>(`[data-position-id="${CSS.escape(position.positionId)}"]`);
      if (!card) continue;
      const values: Record<string, string> = {
        'Текущая цена': priceText(position.quote?.price), 'Номинал': money(position.valuation?.currentNotional),
        'Чистый плавающий PnL': money(position.valuation?.netUnrealizedPnL), 'PnL %': percent(position.valuation?.netUnrealizedPct),
        'Безубыточность': priceText(position.valuation?.executableBreakEvenPrice),
        'SL / риск': `${priceText(state.positions.find(item => item.id === position.positionId)?.stopLossPrice)} · ${money(position.riskRub)}`,
        'ГО': position.margin.marginUnknown ? 'Неизвестно' : money(position.margin.requiredMargin),
      };
      for (const metric of card.querySelectorAll<HTMLElement>('.position-account-grid [data-metric]')) {
        const value = metric.querySelector('strong');
        if (value && values[metric.dataset.metric ?? ''] !== undefined) value.textContent = values[metric.dataset.metric!]!;
      }
    }
  }
  function renderOpenPositions(): void {
    const host = byId<HTMLElement>('open-position-list'); host.replaceChildren();
    byId<HTMLInputElement>('position-initial-deposit').value = String(state.settings.initialDeposit || '');
    byId<HTMLInputElement>('journal-initial-deposit').value = String(state.settings.initialDeposit || '');
    byId<HTMLInputElement>('position-average-line').checked = state.settings.showAverageEntryLine;
    renderAccount(byId('position-account')); renderAccount(byId('journal-account'));
    const allPositions = [...state.positions].sort((a, b) => (a.status === 'closed' ? 1 : 0) - (b.status === 'closed' ? 1 : 0));
    if (!allPositions.length) { const empty = document.createElement('p'); empty.className = 'position-hint'; empty.textContent = 'Позиции ещё не создавались.'; host.append(empty); return; }
    const portfolio = calculatePositionPortfolio({ initialDeposit: state.settings.initialDeposit, closedSlices: state.journal,
      positions: state.positions, quotes: Object.fromEntries(prices), specs: state.settings.instrumentSpecs, defaultFeeConfig: state.settings.defaultFeeConfig,
      includeCommissionInRisk: state.settings.includeCommissionInRisk });
    for (const position of allPositions) {
      const item = document.createElement('article'); item.className = 'position-card'; item.dataset.positionId = position.id;
      const head = document.createElement('header'); const title = document.createElement('strong');
      title.textContent = `${position.ticker} · ${position.direction === 'long' ? 'Long' : 'Short'} · ${position.openLots} из ${position.initialLots} лот${position.status === 'closed' || position.openLots === 0 ? ' · закрыта' : ''}`;
      const openedAtLabel = position.openedAtTime === 0 ? 'Дата/время входа требуют уточнения'
        : new Date(position.openedAtTime * 1000).toLocaleString('ru-RU');
      const entry = document.createElement('small'); entry.textContent = `Вход ${priceText(position.avgEntryPrice)} · ${openedAtLabel}`;
      head.append(title, entry); item.append(head);
      const valuation = portfolio.positions.find(value => value.positionId === position.id)?.valuation;
      const currentPrice = portfolio.positions.find(value => value.positionId === position.id)?.quote?.price;
      const metrics = document.createElement('div'); metrics.className = 'position-account-grid';
      const entrySources = position.entryFeeSources;
      const sourceLabel = (source: 'actual' | 'estimated' | undefined) => source === 'actual' ? 'факт' : 'расчёт';
      metrics.append(row('Комиссия входа, зафиксирована · брокер / биржа',
        `${money(position.initialBrokerEntryFee)} (${sourceLabel(entrySources?.broker)}) / ${money(position.initialExchangeEntryFee)} (${sourceLabel(entrySources?.exchange)})`),
        row('Оценка комиссии закрытия', money(valuation?.estExitFee)));
      metrics.append(row('Текущая цена', priceText(currentPrice)), row('Номинал', money(valuation?.currentNotional)),
        row('Чистый плавающий PnL', money(valuation?.netUnrealizedPnL)), row('PnL %', percent(valuation?.netUnrealizedPct)),
        row('Безубыточность', priceText(valuation?.executableBreakEvenPrice)),
        row('SL / риск', `${priceText(position.stopLossPrice)} · ${money(portfolio.positions.find(v => v.positionId === position.id)?.riskRub)}`),
        row('ГО', portfolio.positions.find(v => v.positionId === position.id)?.margin.marginUnknown ? 'Неизвестно' : money(portfolio.positions.find(v => v.positionId === position.id)?.margin.requiredMargin)));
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
      controls.append(toggleLink, edit, remove); item.append(controls);
      if (position.status !== 'closed' && position.openLots > 0) {
      const closeForm = document.createElement('form'); closeForm.className = 'position-close-form';
      const closeQty = document.createElement('input'); closeQty.type = 'number'; closeQty.min = '1'; closeQty.step = '1'; closeQty.max = String(position.openLots); closeQty.value = String(position.openLots); closeQty.required = true; closeQty.setAttribute('aria-label', 'Количество лотов для закрытия');
      const closePrice = document.createElement('input'); closePrice.type = 'number'; closePrice.min = '0'; closePrice.step = 'any'; closePrice.required = true; closePrice.value = currentPrice ? String(currentPrice) : ''; closePrice.setAttribute('aria-label', 'Цена закрытия');
      const closeButton = document.createElement('button'); closeButton.type = 'submit'; closeButton.className = 'position-primary'; closeButton.textContent = 'Закрыть объём';
      closeForm.append(closeQty, closePrice, closeButton);
      closeForm.onsubmit = async event => {
        event.preventDefault(); closeButton.disabled = true;
        try { await withOperationLock(`position:${position.id}`, async () => performClose(position, closeQty.valueAsNumber, closePrice.valueAsNumber)); render(); }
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
    for (const entry of entries) {
      const card = document.createElement('article'); card.className = 'position-card journal-entry';
      const head = document.createElement('header'); const title = document.createElement('strong');
      title.textContent = `${entry.ticker} · ${entry.direction === 'long' ? 'Long' : 'Short'} · закрыто ${entry.closeLots} лот`;
      const stamp = document.createElement('small'); stamp.textContent = new Date(entry.closedAtTime * 1000).toLocaleString('ru-RU'); head.append(title, stamp); card.append(head);
      const linkedPosition = state.positions.find(position => position.id === entry.positionId);
      const entryPrice = linkedPosition?.avgEntryPrice ?? entry.entryPrice;
      const entrySnapshot = entry.instrumentSnapshot ?? linkedPosition?.instrumentSnapshot;
      const entryNotional = entrySnapshot && entryPrice !== undefined
        ? calculateNotional(entry.closeLots, entryPrice, pointValue({ ticker: entry.ticker, ...entrySnapshot })) : undefined;
      const pnlPercent = entryNotional ? calculatePnlPercent(entry.netPnL, entryNotional) : null;
      const fees = document.createElement('div'); fees.className = 'position-account-grid';
      fees.append(row('Вход · брокер / биржа', entry.brokerEntryFeeSlice === undefined || entry.exchangeEntryFeeSlice === undefined
        ? money(entry.entryFeeSlice) : `${money(entry.brokerEntryFeeSlice)} / ${money(entry.exchangeEntryFeeSlice)}`),
        row('Выход · брокер / биржа', entry.brokerExitFee === undefined || entry.exchangeExitFee === undefined
          ? money(entry.exitFee) : `${money(entry.brokerExitFee)} / ${money(entry.exchangeExitFee)}`),
        row('Вход / выход', `${priceText(entryPrice)} / ${priceText(entry.exitPrice)}`),
        row('Валовый PnL', money(entry.grossPnL)), row('Чистый PnL', money(entry.netPnL)), row('PnL % от номинала входа', percent(pnlPercent)));
      card.append(fees);
      const actions = document.createElement('div'); actions.className = 'position-controls';
      actions.append(button('Редактировать', () => { editingJournalId = editingJournalId === entry.id ? undefined : entry.id; renderJournal(); }),
        button('Удалить', () => { void withOperationLock(`journal:${entry.id}`, () => removeJournalEntry(entry))
          .catch(error => announce(error instanceof Error ? error.message : 'Не удалось удалить запись.', true)); }, 'position-danger'));
      card.append(actions);
      if (editingJournalId === entry.id) {
        const form = document.createElement('form'); form.className = 'position-close-form';
        const lots = document.createElement('input'); lots.type = 'number'; lots.min = '1'; lots.step = '1'; lots.value = String(entry.closeLots); lots.required = true; lots.setAttribute('aria-label', 'Количество закрытых лотов');
        const exit = document.createElement('input'); exit.type = 'number'; exit.min = '0'; exit.step = 'any'; exit.value = String(entry.exitPrice); exit.required = true; exit.setAttribute('aria-label', 'Цена выхода');
        const save = document.createElement('button'); save.type = 'submit'; save.className = 'position-primary'; save.textContent = 'Сохранить пересчёт';
        form.append(lots, exit, save); form.onsubmit = async event => {
          event.preventDefault(); if (editingJournalId !== entry.id) return; save.disabled = true;
          try { await withOperationLock(`journal:${entry.id}`, () => editJournalEntry(entry, lots.valueAsNumber, exit.valueAsNumber)); render(); }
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
  function persistRiskPreferences(): void {
    const riskMode = byId<HTMLSelectElement>('position-risk-mode').value as 'percent' | 'amount';
    const riskValue = numberValue('position-risk-value') ?? 0;
    const includeCommissionInRisk = byId<HTMLInputElement>('position-include-fees').checked;
    const next = { ...state, settings: { ...state.settings, riskMode, riskValue, includeCommissionInRisk } };
    persist(next);
  }
  for (const id of ['position-risk-mode', 'position-risk-value', 'position-include-fees']) byId<HTMLElement>(id).addEventListener('change', persistRiskPreferences);

  function render(): void {
    byId<HTMLInputElement>('position-initial-deposit').value = String(state.settings.initialDeposit || '');
    byId<HTMLInputElement>('journal-initial-deposit').value = String(state.settings.initialDeposit || '');
    byId<HTMLInputElement>('position-average-line').checked = state.settings.showAverageEntryLine;
    renderOpenPositions(); renderJournal();
  }

  if (state.storageWarning) announce('Некорректные или недоступные сохранённые данные заменены безопасными значениями.', true);
  else if (storage === volatileStorage) announce('LocalStorage недоступен: изменения будут храниться до закрытия вкладки.', true);
  chart.setShowAverageEntryLine(state.settings.showAverageEntryLine);
  render();
  return {
    setMarket(instrument, quote) {
      const tickerChanged = currentInstrument?.ticker !== instrument.ticker;
      const prior = prices.get(instrument.ticker);
      if (!Number.isFinite(quote.price) || quote.price <= 0 || !Number.isFinite(quote.time) || (prior && quote.time < prior.time)) return;
      currentInstrument = instrument; currentQuote = quote; prices.set(instrument.ticker, quote);
      if (!editingPositionId && tickerChanged) entryPriceEdited = false;
      if (!editingPositionId && tickerChanged) {
        fillSpec(instrument);
        const entry = byId<HTMLInputElement>('position-entry-price');
        if (!entryPriceEdited && document.activeElement !== entry) entry.value = String(quote.price);
      }
      refreshLiveValues();
    },
  };
}
