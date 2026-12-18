import { adjustCashBalance, allocateEntryFee, applyPartialClose, balanceDeltaForClosedSlices, calculatePositionGroupSummary,
  groupClosedSliceNetPnl, pointValue, recalculateClosedSlice, remainingEntryFee, updateRealizedPnL } from '../position-engine/index';
import type { PositionGroupInput } from '../position-engine/index';
import type { InstrumentSpec, PositionRecord } from '../position-engine/index';
import { editDocument } from './model';
import type { BadgeAnchor, Drawing, DrawingDocument, InfoLineDrawing, PositionLink } from './model';
import { logicalToTime, timeToLogical } from './timeline';
import type { Timeframe } from '../data/instruments';
import type { MoexCandle } from '../data/moex';

export interface PartialClosePositionOnLineInput {
  document: DrawingDocument;
  drawingId: string;
  closeLots: number;
  exitPrice: number;
  exitTime: number;
  spec: InstrumentSpec;
  sliceId?: string;
  cashBalance?: number;
}

export interface PositionLineMutation {
  document: DrawingDocument;
  activeLine?: InfoLineDrawing;
  sliceLine?: InfoLineDrawing;
  removedSlice?: InfoLineDrawing;
  deltaNetPnL?: number;
  cashBalance?: number;
}

export interface AverageEntrySummary {
  direction: 'long' | 'short';
  lots: number;
  averageEntryPrice: number;
  currentNotional: number;
  netPnL: number;
  netPct: number;
  breakEvenPrice: number | null;
}

/** Автоследование использует close бара, ближайшего к целевому логическому индексу. */
export function followPositionLine(line: Drawing, bars: readonly MoexCandle[], frame: Timeframe): Drawing {
  if (!linked(line, 'active') || line.positionLink!.lots <= 0 || !line.positionLink!.autoFollow || !bars.length
    || !Number.isSafeInteger(line.positionLink!.followOffsetBars) || (line.positionLink!.followOffsetBars ?? -1) < 0) return line;
  const entryLogicalIndex = timeToLogical(bars, frame, line.points[0]!.time);
  const lastBarIndex = bars.length - 1;
  const targetLogicalIndex = Math.max(entryLogicalIndex, lastBarIndex - line.positionLink!.followOffsetBars!);
  const sampleBarIndex = Math.max(0, Math.min(lastBarIndex, Math.round(targetLogicalIndex)));
  return { ...line, points: [line.points[0]!, {
    time: logicalToTime(bars, frame, targetLogicalIndex), price: bars[sampleBarIndex]!.close,
  }] };
}

/** Считает независимую среднюю для каждого направления, не смешивая long и short. */
export function averageEntrySummaries(lines: readonly Drawing[], currentPrice: number, fallbackPointValue?: number, fallbackTickSize?: number): AverageEntrySummary[] {
  if (!Number.isFinite(currentPrice) || currentPrice < 0) return [];
  const realizedByPosition = groupClosedSliceNetPnl(lines.filter(line => linked(line, 'closed_slice'))
    .map(line => ({ positionId: line.positionLink!.positionId, netPnL: line.positionLink!.netPnL ?? 0 })));
  for (const line of lines) if (linked(line, 'active') && line.positionLink!.realizedPnL !== undefined) {
    realizedByPosition.set(line.positionLink!.positionId, line.positionLink!.realizedPnL);
  }
  return (['long', 'short'] as const).flatMap(direction => {
    const allDirection = lines.filter(line => linked(line, 'active') && line.positionLink!.direction === direction)
      .map(line => line as LinkedLine);
    const inputs: PositionGroupInput[] = allDirection.map(line => {
      const link = line.positionLink!, entryPv = link.pointValue ?? fallbackPointValue, pv = fallbackPointValue ?? entryPv;
      if (!entryPv || entryPv <= 0 || !Number.isFinite(entryPv) || !pv || pv <= 0 || !Number.isFinite(pv)) throw new RangeError(`Нет корректной стоимости пункта у ${line.id}`);
      return { id: link.positionId, direction, lots: link.lots, entryPrice: link.entryPrice,
        entryFee: link.entryFeeAllocated, realizedPnL: realizedByPosition.get(link.positionId) ?? 0,
        pointValue: pv, entryPointValue: entryPv, tickSize: link.tickSize ?? fallbackTickSize ?? 1,
        fee: link.feeConfig ?? { brokerPct: 0, exchangeRubPerUnit: 0 } };
    });
    const summary = calculatePositionGroupSummary(inputs, currentPrice);
    return summary ? [{ direction, lots: summary.totalLots, averageEntryPrice: summary.averageEntryPrice,
      currentNotional: summary.currentNotional, netPnL: summary.netPnL, netPct: summary.netPct,
      breakEvenPrice: summary.executableBreakEvenPrice }] : [];
  });
}

type LinkedLine = {
  id: string; type: 'info-line'; points: readonly { time: number; price: number }[];
  style: Drawing['style']; locked: boolean; badgeAnchor?: BadgeAnchor; positionLink: PositionLink;
};

function linked(line: Drawing | undefined, role: PositionLink['role']): line is LinkedLine {
  return line?.type === 'info-line' && line.positionLink?.role === role;
}

function sliceDrawing(active: LinkedLine, closed: ReturnType<typeof applyPartialClose>['closedSlice'], sliceId: string): InfoLineDrawing {
  const { positionLink } = active;
  const snapshot = closed.instrumentSnapshot!;
  const closingSnapshot = closed.closingInstrumentSnapshot!;
  return {
    id: sliceId, type: 'info-line', points: [active.points[0]!, { time: closed.closedAtTime, price: closed.exitPrice }],
    style: active.style, locked: true, badgeAnchor: active.badgeAnchor ?? 'right',
    positionLink: {
      positionId: positionLink.positionId, role: 'closed_slice', initialLots: positionLink.initialLots,
      initialEntryFee: positionLink.initialEntryFee, initialBrokerEntryFee: positionLink.initialBrokerEntryFee,
      initialExchangeEntryFee: positionLink.initialExchangeEntryFee, direction: positionLink.direction,
      lots: closed.closeLots, entryPrice: positionLink.entryPrice, entryFeeAllocated: closed.entryFeeSlice,
      brokerEntryFeeSlice: closed.brokerEntryFeeSlice, exchangeEntryFeeSlice: closed.exchangeEntryFeeSlice,
      exitPrice: closed.exitPrice, exitFee: closed.exitFee, grossPnL: closed.grossPnL, netPnL: closed.netPnL,
      brokerExitFee: closed.brokerExitFee, exchangeExitFee: closed.exchangeExitFee,
      pointValue: pointValueFromLink(positionLink) ?? pointValue({ ticker: closed.ticker, ...snapshot }), feeConfig: snapshot.fee,
      instrumentKind: snapshot.kind, lotSize: snapshot.lotSize,
      tickSize: snapshot.tickSize, tickValue: snapshot.tickValue,
      closingInstrumentSnapshot: closingSnapshot,
      autoFollow: false, followOffsetBars: positionLink.followOffsetBars ?? 0,
    },
  };
}

function pointValueFromLink(link: PositionLink): number | undefined {
  return link.pointValue;
}

function record(line: LinkedLine, drawings: readonly Drawing[] = []): PositionRecord {
  const link = line.positionLink;
  const fallbackRealized = groupClosedSliceNetPnl(drawings.filter(item => linked(item, 'closed_slice'))
    .map(item => ({ positionId: item.positionLink!.positionId, netPnL: item.positionLink!.netPnL ?? 0 }))).get(link.positionId) ?? 0;
  return {
    id: link.positionId, ticker: '', direction: link.direction, openLots: link.lots,
    initialLots: link.initialLots ?? link.lots, avgEntryPrice: link.entryPrice, remainingEntryFee: link.entryFeeAllocated,
    initialEntryFee: link.initialEntryFee, initialBrokerEntryFee: link.initialBrokerEntryFee,
    initialExchangeEntryFee: link.initialExchangeEntryFee,
    remainingBrokerEntryFee: link.brokerEntryFeeAllocated, remainingExchangeEntryFee: link.exchangeEntryFeeAllocated,
    realizedPnL: link.realizedPnL ?? fallbackRealized, realizedFees: 0, openedAtTime: line.points[0]!.time,
    status: link.lots ? 'open' : 'closed', autoFollow: link.autoFollow, followOffsetBars: link.followOffsetBars,
    drawingId: line.id,
    instrumentSnapshot: link.instrumentKind && link.lotSize && link.tickSize && link.tickValue
      ? { kind: link.instrumentKind, lotSize: link.lotSize, tickSize: link.tickSize, tickValue: link.tickValue,
        fee: link.feeConfig ?? { brokerPct: 0, exchangeRubPerUnit: 0 } } : undefined,
  };
}

/** Закрывает долю позиции одним изменением документа, поэтому Undo возвращает оба рисунка сразу. */
export function partialClosePositionOnLine(input: PartialClosePositionOnLineInput): PositionLineMutation {
  const active = input.document.lines.find(line => line.id === input.drawingId);
  if (!linked(active, 'active')) throw new RangeError('Активная линия позиции не найдена');
  const link = active.positionLink;
  if (!Number.isInteger(input.closeLots) || input.closeLots <= 0 || input.closeLots > link.lots) {
    throw new RangeError('closeLots должен быть целым числом в диапазоне (0, lots]');
  }
  if (!Number.isFinite(input.exitTime)) throw new RangeError('exitTime должен быть конечным числом');
  const trade = record(active, input.document.lines);
  trade.ticker = input.spec.ticker;
  const closed = applyPartialClose(trade, input.closeLots, input.exitPrice, input.spec, input.exitTime, input.sliceId ?? `${active.id}:${input.exitTime}`);
  const activeLine: InfoLineDrawing = {
    ...active,
    positionLink: {
      ...link, lots: closed.position.openLots, entryFeeAllocated: closed.position.remainingEntryFee,
      brokerEntryFeeAllocated: closed.position.remainingBrokerEntryFee, exchangeEntryFeeAllocated: closed.position.remainingExchangeEntryFee,
      realizedPnL: updateRealizedPnL(link.realizedPnL ?? trade.realizedPnL, balanceDeltaForClosedSlices([closed.closedSlice], 'add')),
      pointValue: link.pointValue ?? pointValue(input.spec), feeConfig: closed.closedSlice.instrumentSnapshot!.fee,
      instrumentKind: closed.closedSlice.instrumentSnapshot!.kind, lotSize: closed.closedSlice.instrumentSnapshot!.lotSize,
      tickSize: closed.closedSlice.instrumentSnapshot!.tickSize, tickValue: closed.closedSlice.instrumentSnapshot!.tickValue,
    },
  };
  const sliceLine = sliceDrawing(active, closed.closedSlice, input.sliceId ?? closed.closedSlice.id);
  const lines = input.document.lines.map(line => line.id === active.id ? activeLine : line).concat(sliceLine);
  const deltaNetPnL = balanceDeltaForClosedSlices([closed.closedSlice], 'add');
  return { document: editDocument(input.document, lines), activeLine, sliceLine, deltaNetPnL,
    cashBalance: input.cashBalance === undefined ? undefined : adjustCashBalance(input.cashBalance, deltaNetPnL) };
}

export interface UpdateClosedSliceOnLineInput {
  document: DrawingDocument;
  sliceDrawingId: string;
  closeLots: number;
  exitPrice: number;
  exitTime?: number;
  spec: InstrumentSpec;
  cashBalance?: number;
}

/** Пересчитывает запись-срез и распределяет изменившийся объём/входную комиссию обратно на активный остаток. */
export function updateClosedSliceOnLine(input: UpdateClosedSliceOnLineInput): PositionLineMutation {
  const slice = input.document.lines.find(line => line.id === input.sliceDrawingId);
  if (!linked(slice, 'closed_slice')) throw new RangeError('Линия закрытой части не найдена');
  const link = slice.positionLink!;
  const active = input.document.lines.find(line => linked(line, 'active') && line.positionLink!.positionId === link.positionId);
  if (!linked(active, 'active')) throw new RangeError('Активная линия позиции не найдена');
  const otherSlices = input.document.lines.filter(line => linked(line, 'closed_slice') && line.id !== slice.id && line.positionLink!.positionId === link.positionId)
    .map(line => line as LinkedLine);
  const totalLots = active.positionLink!.lots + link.lots + otherSlices.reduce((sum, line) => sum + line.positionLink!.lots, 0);
  const availableLots = active.positionLink!.lots + link.lots;
  if (!Number.isInteger(input.closeLots) || input.closeLots <= 0 || input.closeLots > availableLots) throw new RangeError('Объём закрытия выходит за доступный остаток');
  if (input.exitTime !== undefined && !Number.isFinite(input.exitTime)) throw new RangeError('exitTime должен быть конечным числом');
  const totalEntryFee = active.positionLink!.entryFeeAllocated + link.entryFeeAllocated
    + otherSlices.reduce((sum, line) => sum + line.positionLink!.entryFeeAllocated, 0);
  const brokerParts = [active.positionLink!.brokerEntryFeeAllocated, link.brokerEntryFeeSlice,
    ...otherSlices.map(line => line.positionLink!.brokerEntryFeeSlice)];
  const exchangeParts = [active.positionLink!.exchangeEntryFeeAllocated, link.exchangeEntryFeeSlice,
    ...otherSlices.map(line => line.positionLink!.exchangeEntryFeeSlice)];
  const totalBrokerEntryFee = brokerParts.every((value): value is number => value !== undefined) ? brokerParts.reduce((sum, value) => sum + value, 0) : undefined;
  const totalExchangeEntryFee = exchangeParts.every((value): value is number => value !== undefined) ? exchangeParts.reduce((sum, value) => sum + value, 0) : undefined;
  const result = recalculateClosedSlice({
    id: slice.id, positionId: link.positionId, ticker: input.spec.ticker, direction: link.direction,
    closeLots: link.lots, exitPrice: link.exitPrice ?? slice.points[1]!.price, closedAtTime: slice.points[1]!.time,
    entryFeeSlice: link.entryFeeAllocated, exitFee: link.exitFee ?? 0, grossPnL: link.grossPnL ?? 0, netPnL: link.netPnL ?? 0,
    instrumentSnapshot: link.instrumentKind && link.lotSize && link.tickSize && link.tickValue ? {
      kind: link.instrumentKind, lotSize: link.lotSize, tickSize: link.tickSize, tickValue: link.tickValue,
      fee: link.feeConfig ?? input.spec.fee,
    } : undefined,
    closingInstrumentSnapshot: link.closingInstrumentSnapshot,
  }, { closeLots: input.closeLots, exitPrice: input.exitPrice,
    position: { avgEntryPrice: link.entryPrice, direction: link.direction }, entryFeeSlice: allocateEntryFee(totalEntryFee, input.closeLots, totalLots),
    ...(totalBrokerEntryFee === undefined ? {} : { brokerEntryFeeSlice: allocateEntryFee(totalBrokerEntryFee, input.closeLots, totalLots) }),
    ...(totalExchangeEntryFee === undefined ? {} : { exchangeEntryFeeSlice: allocateEntryFee(totalExchangeEntryFee, input.closeLots, totalLots) }),
    spec: link.instrumentKind && link.lotSize && link.tickSize && link.tickValue
      ? { ticker: input.spec.ticker, kind: link.instrumentKind, lotSize: link.lotSize, tickSize: link.tickSize, tickValue: link.tickValue,
        goPerUnit: input.spec.goPerUnit, fee: link.feeConfig ?? input.spec.fee } : input.spec });
  const nextActiveLink: PositionLink = {
    ...active.positionLink!,
    lots: availableLots - input.closeLots,
    entryFeeAllocated: remainingEntryFee(totalEntryFee, result.entryFeeSlice + otherSlices.reduce((sum, line) => sum + line.positionLink!.entryFeeAllocated, 0)),
    ...(totalBrokerEntryFee === undefined ? {} : { brokerEntryFeeAllocated: remainingEntryFee(totalBrokerEntryFee,
      result.brokerEntryFeeSlice! + otherSlices.reduce((sum, line) => sum + line.positionLink!.brokerEntryFeeSlice!, 0)) }),
    ...(totalExchangeEntryFee === undefined ? {} : { exchangeEntryFeeAllocated: remainingEntryFee(totalExchangeEntryFee,
      result.exchangeEntryFeeSlice! + otherSlices.reduce((sum, line) => sum + line.positionLink!.exchangeEntryFeeSlice!, 0)) }),
    realizedPnL: updateRealizedPnL(active.positionLink!.realizedPnL ?? groupClosedSliceNetPnl([
      ...otherSlices.map(line => ({ positionId: line.positionLink!.positionId, netPnL: line.positionLink!.netPnL ?? 0 })),
      { positionId: link.positionId, netPnL: link.netPnL ?? 0 },
    ]).get(link.positionId) ?? 0, result.deltaNetPnL),
  };
  const activeLine = { ...active, positionLink: nextActiveLink };
  const sliceLine: InfoLineDrawing = {
    ...slice, points: [slice.points[0]!, { time: input.exitTime ?? slice.points[1]!.time, price: input.exitPrice }],
    positionLink: { ...link, lots: input.closeLots, entryFeeAllocated: result.entryFeeSlice, exitPrice: input.exitPrice,
      exitFee: result.exitFee, grossPnL: result.grossPnL, netPnL: result.netPnL,
      brokerEntryFeeSlice: result.brokerEntryFeeSlice, exchangeEntryFeeSlice: result.exchangeEntryFeeSlice,
      brokerExitFee: result.brokerExitFee, exchangeExitFee: result.exchangeExitFee,
      instrumentKind: result.instrumentSnapshot.kind, lotSize: result.instrumentSnapshot.lotSize,
      tickSize: result.instrumentSnapshot.tickSize, tickValue: result.instrumentSnapshot.tickValue,
      feeConfig: result.instrumentSnapshot.fee, closingInstrumentSnapshot: result.closingInstrumentSnapshot },
  };
  const lines = input.document.lines.map(line => line.id === active.id ? activeLine : line.id === slice.id ? sliceLine : line);
  return { document: editDocument(input.document, lines), activeLine, sliceLine, deltaNetPnL: result.deltaNetPnL,
    cashBalance: input.cashBalance === undefined ? undefined : adjustCashBalance(input.cashBalance, result.deltaNetPnL) };
}

export function removeClosedSliceLine(document: DrawingDocument, sliceDrawingId: string, cashBalance?: number): PositionLineMutation {
  const slice = document.lines.find(line => line.id === sliceDrawingId);
  if (!linked(slice, 'closed_slice')) return { document };
  const active = document.lines.find(line => linked(line, 'active') && line.positionLink!.positionId === slice.positionLink!.positionId);
  if (!linked(active, 'active')) throw new RangeError('Активная линия позиции не найдена для возврата объёма');
  const deltaNetPnL = balanceDeltaForClosedSlices([{ netPnL: slice.positionLink!.netPnL ?? 0 }], 'remove');
  const realizedBefore = active.positionLink!.realizedPnL ?? groupClosedSliceNetPnl(document.lines.filter(item => linked(item, 'closed_slice'))
    .map(item => ({ positionId: item.positionLink!.positionId, netPnL: item.positionLink!.netPnL ?? 0 }))).get(slice.positionLink!.positionId) ?? 0;
  const activeLine: InfoLineDrawing = { ...active, positionLink: {
    ...active.positionLink!, lots: active.positionLink!.lots + slice.positionLink!.lots,
    entryFeeAllocated: active.positionLink!.entryFeeAllocated + slice.positionLink!.entryFeeAllocated,
    ...(active.positionLink!.brokerEntryFeeAllocated !== undefined && slice.positionLink!.brokerEntryFeeSlice !== undefined
      ? { brokerEntryFeeAllocated: active.positionLink!.brokerEntryFeeAllocated + slice.positionLink!.brokerEntryFeeSlice } : {}),
    ...(active.positionLink!.exchangeEntryFeeAllocated !== undefined && slice.positionLink!.exchangeEntryFeeSlice !== undefined
      ? { exchangeEntryFeeAllocated: active.positionLink!.exchangeEntryFeeAllocated + slice.positionLink!.exchangeEntryFeeSlice } : {}),
    realizedPnL: updateRealizedPnL(realizedBefore, deltaNetPnL),
  } };
  const lines = document.lines.filter(line => line.id !== slice.id).map(line => line.id === active.id ? activeLine : line);
  return { document: editDocument(document, lines), activeLine, removedSlice: slice, deltaNetPnL,
    cashBalance: cashBalance === undefined ? undefined : adjustCashBalance(cashBalance, deltaNetPnL) };
}

/** Удаляет закрытие из финансового учёта и возвращает лоты/входную комиссию, оставляя рисунок как несвязанный визуальный объект. */
export function removeClosedSliceFinancial(document: DrawingDocument, sliceDrawingId: string, cashBalance?: number): PositionLineMutation {
  const slice = document.lines.find(line => line.id === sliceDrawingId);
  if (!linked(slice, 'closed_slice')) return { document };
  const active = document.lines.find(line => linked(line, 'active') && line.positionLink!.positionId === slice.positionLink!.positionId);
  if (!linked(active, 'active')) throw new RangeError('Активная линия позиции не найдена для возврата объёма');
  const deltaNetPnL = balanceDeltaForClosedSlices([{ netPnL: slice.positionLink!.netPnL ?? 0 }], 'remove');
  const realizedBefore = active.positionLink!.realizedPnL ?? groupClosedSliceNetPnl(document.lines.filter(item => linked(item, 'closed_slice'))
    .map(item => ({ positionId: item.positionLink!.positionId, netPnL: item.positionLink!.netPnL ?? 0 }))).get(slice.positionLink!.positionId) ?? 0;
  const activeLine: InfoLineDrawing = { ...active, positionLink: {
    ...active.positionLink!, lots: active.positionLink!.lots + slice.positionLink!.lots,
    entryFeeAllocated: active.positionLink!.entryFeeAllocated + slice.positionLink!.entryFeeAllocated,
    ...(active.positionLink!.brokerEntryFeeAllocated !== undefined && slice.positionLink!.brokerEntryFeeSlice !== undefined
      ? { brokerEntryFeeAllocated: active.positionLink!.brokerEntryFeeAllocated + slice.positionLink!.brokerEntryFeeSlice } : {}),
    ...(active.positionLink!.exchangeEntryFeeAllocated !== undefined && slice.positionLink!.exchangeEntryFeeSlice !== undefined
      ? { exchangeEntryFeeAllocated: active.positionLink!.exchangeEntryFeeAllocated + slice.positionLink!.exchangeEntryFeeSlice } : {}),
    realizedPnL: updateRealizedPnL(realizedBefore, deltaNetPnL),
  } };
  const visualLine: InfoLineDrawing = { ...slice, positionLink: undefined, locked: false };
  const lines = document.lines.map(line => line.id === active.id ? activeLine : line.id === slice.id ? visualLine : line);
  return { document: editDocument(document, lines), activeLine, removedSlice: slice, deltaNetPnL,
    cashBalance: cashBalance === undefined ? undefined : adjustCashBalance(cashBalance, deltaNetPnL) };
}

/** Удаляет только изображение с графика; финансовые lots/PnL и денежный баланс не меняются. */
export function removeClosedSliceVisualOnly(document: DrawingDocument, sliceDrawingId: string): PositionLineMutation {
  const slice = document.lines.find(line => line.id === sliceDrawingId);
  if (!linked(slice, 'closed_slice')) return { document };
  const active = document.lines.find(line => linked(line, 'active') && line.positionLink!.positionId === slice.positionLink!.positionId);
  let activeLine: InfoLineDrawing | undefined;
  if (linked(active, 'active') && active.positionLink!.realizedPnL === undefined) {
    const realizedPnL = groupClosedSliceNetPnl(document.lines.filter(line => linked(line, 'closed_slice'))
      .map(line => ({ positionId: line.positionLink!.positionId, netPnL: line.positionLink!.netPnL ?? 0 })))
      .get(slice.positionLink!.positionId) ?? 0;
    activeLine = { ...active, positionLink: { ...active.positionLink!, realizedPnL } };
  }
  const lines = document.lines.filter(line => line.id !== slice.id)
    .map(line => activeLine && line.id === activeLine.id ? activeLine : line);
  return { document: editDocument(document, lines), activeLine, removedSlice: slice };
}
