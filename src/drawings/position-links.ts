import { applyPartialClose, pointValue, recalculateClosedSlice } from '../position-engine/index';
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
}

export interface PositionLineMutation {
  document: DrawingDocument;
  activeLine?: InfoLineDrawing;
  sliceLine?: InfoLineDrawing;
  removedSlice?: InfoLineDrawing;
  deltaNetPnL?: number;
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
export function averageEntrySummaries(lines: readonly Drawing[], currentPrice: number, fallbackPointValue?: number): AverageEntrySummary[] {
  if (!Number.isFinite(currentPrice) || currentPrice < 0) return [];
  return (['long', 'short'] as const).flatMap(direction => {
    const active = lines.filter(line => linked(line, 'active') && line.positionLink!.direction === direction && line.positionLink!.lots > 0)
      .map(line => line as LinkedLine);
    if (!active.length) return [];
    const pvs = active.map(line => line.positionLink!.pointValue ?? fallbackPointValue);
    if (pvs.some(value => !value || value <= 0 || !Number.isFinite(value))) return [];
    const lots = active.reduce((sum, line) => sum + line.positionLink!.lots, 0);
    const averageEntryPrice = active.reduce((sum, line) => sum + line.positionLink!.entryPrice * line.positionLink!.lots, 0) / lots;
    let currentNotional = 0, initialNotional = 0, netPnL = 0, coefficient = 0, constant = 0;
    for (const [index, line] of active.entries()) {
      const link = line.positionLink!, pv = pvs[index]!, fee = link.feeConfig ?? { brokerPct: 0, exchangeRubPerUnit: 0 };
      const amount = link.lots * pv;
      const sign = direction === 'long' ? 1 : -1;
      const exitFee = link.lots * currentPrice * pv * fee.brokerPct / 100 + link.lots * fee.exchangeRubPerUnit;
      const realized = lines.filter(slice => linked(slice, 'closed_slice') && slice.positionLink!.positionId === link.positionId)
        .map(slice => slice as LinkedLine)
        .reduce((sum, slice) => sum + (slice.positionLink!.netPnL ?? 0), 0);
      currentNotional += amount * currentPrice;
      initialNotional += amount * link.entryPrice;
      netPnL += (currentPrice - link.entryPrice) * sign * amount - link.entryFeeAllocated - exitFee + realized;
      coefficient += amount * (sign - fee.brokerPct / 100);
      constant += -sign * link.entryPrice * amount - link.entryFeeAllocated - link.lots * fee.exchangeRubPerUnit + realized;
    }
    return [{ direction, lots, averageEntryPrice, currentNotional, netPnL,
      netPct: initialNotional ? netPnL / initialNotional * 100 : 0,
      breakEvenPrice: Math.abs(coefficient) > Number.EPSILON ? -constant / coefficient : null }];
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
  return {
    id: sliceId, type: 'info-line', points: [active.points[0]!, { time: closed.closedAtTime, price: closed.exitPrice }],
    style: active.style, locked: true, badgeAnchor: active.badgeAnchor ?? 'right',
    positionLink: {
      positionId: positionLink.positionId, role: 'closed_slice', direction: positionLink.direction,
      lots: closed.closeLots, entryPrice: positionLink.entryPrice, entryFeeAllocated: closed.entryFeeSlice,
      exitPrice: closed.exitPrice, exitFee: closed.exitFee, grossPnL: closed.grossPnL, netPnL: closed.netPnL,
      pointValue: pointValueFromLink(positionLink), feeConfig: positionLink.feeConfig,
      autoFollow: false, followOffsetBars: positionLink.followOffsetBars ?? 0,
    },
  };
}

function pointValueFromLink(link: PositionLink): number | undefined {
  return link.pointValue;
}

function record(line: LinkedLine): PositionRecord {
  const link = line.positionLink;
  return {
    id: link.positionId, ticker: '', direction: link.direction, openLots: link.lots,
    initialLots: link.lots, avgEntryPrice: link.entryPrice, remainingEntryFee: link.entryFeeAllocated,
    realizedPnL: 0, realizedFees: 0, openedAtTime: line.points[0]!.time,
    status: link.lots ? 'open' : 'closed', autoFollow: link.autoFollow, followOffsetBars: link.followOffsetBars,
    drawingId: line.id,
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
  const trade = record(active);
  trade.ticker = input.spec.ticker;
  const closed = applyPartialClose(trade, input.closeLots, input.exitPrice, input.spec, input.exitTime, input.sliceId);
  const activeLine: InfoLineDrawing = {
    ...active,
    positionLink: {
      ...link, lots: closed.position.openLots, entryFeeAllocated: closed.position.remainingEntryFee,
    },
  };
  const sliceLine = sliceDrawing(active, closed.closedSlice, input.sliceId ?? closed.closedSlice.id);
  const lines = input.document.lines.map(line => line.id === active.id ? activeLine : line).concat(sliceLine);
  return { document: editDocument(input.document, lines), activeLine, sliceLine };
}

export interface UpdateClosedSliceOnLineInput {
  document: DrawingDocument;
  sliceDrawingId: string;
  closeLots: number;
  exitPrice: number;
  exitTime?: number;
  spec: InstrumentSpec;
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
  const entryFeeSlice = totalLots ? totalEntryFee * input.closeLots / totalLots : 0;
  const result = recalculateClosedSlice({
    id: slice.id, positionId: link.positionId, ticker: input.spec.ticker, direction: link.direction,
    closeLots: link.lots, exitPrice: link.exitPrice ?? slice.points[1]!.price, closedAtTime: slice.points[1]!.time,
    entryFeeSlice: link.entryFeeAllocated, exitFee: link.exitFee ?? 0, grossPnL: link.grossPnL ?? 0, netPnL: link.netPnL ?? 0,
  }, { closeLots: input.closeLots, exitPrice: input.exitPrice,
    position: { avgEntryPrice: link.entryPrice, direction: link.direction }, entryFeeSlice, spec: input.spec });
  const nextActiveLink: PositionLink = {
    ...active.positionLink!,
    lots: availableLots - input.closeLots,
    entryFeeAllocated: Math.max(0, totalEntryFee - entryFeeSlice - otherSlices.reduce((sum, line) => sum + line.positionLink!.entryFeeAllocated, 0)),
  };
  const activeLine = { ...active, positionLink: nextActiveLink };
  const sliceLine: InfoLineDrawing = {
    ...slice, points: [slice.points[0]!, { time: input.exitTime ?? slice.points[1]!.time, price: input.exitPrice }],
    positionLink: { ...link, lots: input.closeLots, entryFeeAllocated: entryFeeSlice, exitPrice: input.exitPrice,
      exitFee: result.exitFee, grossPnL: result.grossPnL, netPnL: result.netPnL },
  };
  const lines = input.document.lines.map(line => line.id === active.id ? activeLine : line.id === slice.id ? sliceLine : line);
  return { document: editDocument(input.document, lines), activeLine, sliceLine, deltaNetPnL: result.deltaNetPnL };
}

export function removeClosedSliceLine(document: DrawingDocument, sliceDrawingId: string, restoreToActive = false): PositionLineMutation {
  const slice = document.lines.find(line => line.id === sliceDrawingId);
  if (!linked(slice, 'closed_slice')) return { document };
  let activeLine: InfoLineDrawing | undefined;
  let lines = document.lines.filter(line => line.id !== slice.id);
  if (restoreToActive) {
    const active = lines.find(line => linked(line, 'active') && line.positionLink!.positionId === slice.positionLink!.positionId);
    if (!linked(active, 'active')) throw new RangeError('Активная линия позиции не найдена для возврата объёма');
    activeLine = { ...active, positionLink: {
      ...active.positionLink!, lots: active.positionLink!.lots + slice.positionLink!.lots,
      entryFeeAllocated: active.positionLink!.entryFeeAllocated + slice.positionLink!.entryFeeAllocated,
    } };
    lines = lines.map(line => line.id === active.id ? activeLine! : line);
  }
  return { document: editDocument(document, lines), activeLine, removedSlice: slice, deltaNetPnL: -(slice.positionLink!.netPnL ?? 0) };
}
