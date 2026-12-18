import { findInstrument } from '../data/instruments';
import { loadMarketPage } from '../data/market';
import { createDrawing, emptyDocument } from '../drawings/model';
import type { DrawingDocument, InfoLineDrawing } from '../drawings/model';
import { pointValue, openPositionRecord, sideFeeBreakdown } from '../position-engine/index';
import type { InstrumentSpec, PositionRecord } from '../position-engine/index';
import { exportDrawings, saveDrawings, saveShowAverageEntryLine } from './drawings';
import { exportPositionBackup, loadPositionPortfolio, restoreRawPositionBackup, savePositionPortfolio } from './position-portfolio';
import type { StorageLike } from './position-portfolio';

export const moexPortfolioEntries = [
  { ticker: 'IRUS.P', direction: 'long', qty: 3, price: 2753 },
  { ticker: 'IRUS.P', direction: 'long', qty: 4, price: 2747.5 },
  { ticker: 'IRUS.P', direction: 'long', qty: 4, price: 2745 },
  { ticker: 'IRUS.P', direction: 'long', qty: 2, price: 2729 },
  { ticker: 'IRUS.P', direction: 'long', qty: 10, price: 2714 },
  { ticker: 'IRUS.P', direction: 'long', qty: 4, price: 2670 },
  { ticker: 'IRUS.P', direction: 'long', qty: 15, price: 2503 },
  { ticker: 'MMH7', direction: 'short', qty: 23, price: 2218.75 },
  { ticker: 'MMM7', direction: 'short', qty: 4, price: 2513.5 },
  { ticker: 'MMM7', direction: 'short', qty: 4, price: 2648.3 },
  { ticker: 'MMM7', direction: 'short', qty: 5, price: 2337.35, time: Date.parse('2026-12-16T12:17:00+03:00') / 1000 },
  { ticker: 'MMM7', direction: 'short', qty: 10, price: 2340, time: Date.parse('2026-12-16T12:40:00+03:00') / 1000 },
] as const;

const fee = { brokerPct: 0.1, exchangeRubPerUnit: 2 };
export const moexPortfolioSpec = (ticker: string): InstrumentSpec => ({
  ticker, kind: 'futures', lotSize: 1, tickSize: 0.05, tickValue: 0.5, fee: { ...fee },
});

const importedId = (index: number) => `moex-portfolio-2026:${index + 1}`;
const drawingId = (id: string) => `financial-position:${id}`;

/** Загрузка сохраняет существующий журнал и рисунки; при ошибке откатывает изменённые документы. */
export async function importMoexPortfolio(storage: StorageLike): Promise<{ added: number }> {
  const before = exportPositionBackup(storage);
  const state = loadPositionPortfolio(storage);
  if (state.storageWarning) throw new Error('Сначала восстановите повреждённые торговые данные из резервной копии');
  if (state.settings.initialDeposit !== 0 && state.settings.initialDeposit !== 682510.59) {
    throw new Error('Начальный депозит уже задан: импорт не будет его перезаписывать');
  }
  const tickers = ['IRUS.P', 'MMH7', 'MMM7'] as const;
  const pages = await Promise.all(tickers.map(async ticker => {
    const instrument = findInstrument(ticker);
    if (!instrument) throw new Error(`Не найден инструмент ${ticker}`);
    return [ticker, await loadMarketPage(instrument, '1h', 'tail')] as const;
  }));
  const market = new Map(pages);
  const storedDrawings = await exportDrawings();
  const originals = new Map<string, DrawingDocument>();
  const nextDocuments = new Map<string, DrawingDocument>();
  for (const ticker of tickers) {
    const original = storedDrawings[ticker] ?? emptyDocument;
    originals.set(ticker, original);
    nextDocuments.set(ticker, { ...original, lines: [...original.lines] });
  }
  const specs = { ...state.settings.instrumentSpecs };
  for (const ticker of tickers) {
    const desired = moexPortfolioSpec(ticker);
    const prior = specs[ticker];
    if (prior && JSON.stringify(prior) !== JSON.stringify(desired)
      && state.positions.some(position => position.ticker === ticker && !position.id.startsWith('moex-portfolio-2026:'))) {
      throw new Error(`Существующая спецификация ${ticker} используется другими позициями`);
    }
    specs[ticker] = desired;
  }
  const positions = [...state.positions];
  let added = 0;
  for (const [index, entry] of moexPortfolioEntries.entries()) {
    const id = importedId(index), bars = market.get(entry.ticker)!.candles;
    // Для неизвестных входов берём ближайший бар, при котором смещение на 20 баров ещё возможно.
    const openedAtTime = 'time' in entry ? entry.time : bars[Math.max(0, bars.length - 1 - 20)]!.time;
    const spec = specs[entry.ticker]!;
    const breakdown = sideFeeBreakdown(entry.qty, entry.price, spec.fee, pointValue(spec));
    const existing = positions.find(position => position.id === id);
    if (existing && (existing.ticker !== entry.ticker || existing.direction !== entry.direction)) {
      throw new Error(`Идентификатор ${id} уже занят другой позицией`);
    }
    if (existing && (existing.status === 'closed' || existing.openLots === 0)) continue;
    const position: PositionRecord = existing ?? {
      ...openPositionRecord({ id, ticker: entry.ticker, direction: entry.direction, lots: entry.qty,
        entryPrice: entry.price, openedAtTime, entryFee: breakdown.total,
        brokerEntryFee: breakdown.brokerFee, exchangeEntryFee: breakdown.exchangeFee,
        spec, autoFollow: true, followOffsetBars: 20, drawingId: drawingId(id) }),
      badgeAnchor: 'right', drawingVisibility: 'visible', drawingSyncStatus: 'synced',
    };
    if (!existing) { positions.push(position); added++; }
    const document = nextDocuments.get(entry.ticker)!;
    if (document.lines.some(line => line.id === drawingId(id))) {
      const line = document.lines.find(line => line.id === drawingId(id))!;
      if (line.type !== 'info-line' || line.positionLink?.positionId !== id) throw new Error(`Идентификатор линии ${drawingId(id)} уже занят`);
      continue;
    }
    const offsetIndex = Math.max(0, bars.length - 1 - 20);
    const line = createDrawing('info-line', [
      { time: position.openedAtTime, price: position.avgEntryPrice },
      { time: bars[offsetIndex]!.time, price: bars.at(-1)!.close },
    ]) as InfoLineDrawing;
    line.id = drawingId(id);
    line.badgeAnchor = 'right';
    line.positionLink = {
      positionId: id, role: 'active', projectionOwner: 'portfolio', direction: position.direction,
      lots: position.openLots, initialLots: position.initialLots, entryPrice: position.avgEntryPrice,
      initialEntryFee: position.initialEntryFee, initialBrokerEntryFee: position.initialBrokerEntryFee,
      initialExchangeEntryFee: position.initialExchangeEntryFee, entryFeeAllocated: position.remainingEntryFee,
      brokerEntryFeeAllocated: position.remainingBrokerEntryFee, exchangeEntryFeeAllocated: position.remainingExchangeEntryFee,
      pointValue: pointValue(spec), feeConfig: { ...spec.fee }, instrumentKind: spec.kind,
      lotSize: spec.lotSize, tickSize: spec.tickSize, tickValue: spec.tickValue,
      autoFollow: true, followOffsetBars: 20, realizedPnL: position.realizedPnL,
    };
    nextDocuments.set(entry.ticker, { ...document, lines: [...document.lines, line] });
  }
  const latestPrices = { ...state.settings.latestPrices };
  for (const ticker of tickers) {
    const bar = market.get(ticker)!.candles.at(-1)!;
    latestPrices[ticker] = { price: bar.close, time: bar.time };
  }
  const next = { ...state, positions, settings: { ...state.settings, initialDeposit: 682510.59,
    showAverageEntryLine: true, badgeAnchor: 'right' as const, autoFollow: true,
    followOffsetBars: 20, instrumentSpecs: specs, latestPrices } };
  const changed: string[] = [];
  try {
    for (const ticker of tickers) {
      if (!await saveDrawings(ticker, nextDocuments.get(ticker)!)) throw new Error(`Не удалось сохранить линии ${ticker} в IndexedDB`);
      changed.push(ticker);
    }
    if (!savePositionPortfolio(next, storage)) throw new Error('Не удалось сохранить портфель');
    saveShowAverageEntryLine(true);
  } catch (error) {
    let restored = restoreRawPositionBackup(before, storage);
    for (const ticker of changed) restored = await saveDrawings(ticker, originals.get(ticker)!) && restored;
    if (!restored) throw new Error('Импорт не завершён, автоматический откат не удался; восстановите резервную копию');
    throw error;
  }
  return { added };
}
