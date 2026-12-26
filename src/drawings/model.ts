import { degrees } from './degree';
import type { FibonacciOptions } from './fibonacci';
import type { Appearance } from './appearance';
import type { DrawingAlert } from './alert-rules';

export interface DrawingPoint {
  time: number;
  price: number;
}

export type BadgeAnchor = 'left' | 'center' | 'right';
export interface PositionLink {
  positionId: string;
  role: 'active' | 'closed_slice';
  /** Владельца финансовой проекции задаёт portfolio; legacy-связи без владельца остаются пользовательскими рисунками. */
  projectionOwner?: 'portfolio';
  initialLots?: number;
  initialEntryFee?: number;
  initialBrokerEntryFee?: number;
  initialExchangeEntryFee?: number;
  direction: 'long' | 'short';
  lots: number;
  entryPrice: number;
  entryFeeAllocated: number;
  brokerEntryFeeAllocated?: number;
  exchangeEntryFeeAllocated?: number;
  brokerEntryFeeSlice?: number;
  exchangeEntryFeeSlice?: number;
  realizedPnL?: number;
  exitPrice?: number;
  exitFee?: number;
  brokerExitFee?: number;
  exchangeExitFee?: number;
  grossPnL?: number;
  netPnL?: number;
  autoFollow?: boolean;
  followOffsetBars?: number;
  /** Расширенные поля позволяют корректно оценивать динамический бейдж и срез сделки. */
  pointValue?: number;
  feeConfig?: { brokerPct: number; exchangeRubPerUnit: number };
  /** Снапшот справочных параметров, действовавших при открытии позиции. */
  instrumentKind?: 'stock' | 'futures';
  lotSize?: number;
  tickSize?: number;
  tickValue?: number;
  /** Снимок спецификации и комиссии на момент исполнения конкретного среза. */
  closingInstrumentSnapshot?: {
    kind: 'stock' | 'futures'; lotSize: number; tickSize: number; tickValue: number;
    fee: { brokerPct: number; exchangeRubPerUnit: number };
  };
}

export type MagnetMode = 'off' | 'weak' | 'strong';

export function parseMagnetMode(value: string | null): MagnetMode {
  return value === 'weak' || value === 'strong' ? value : 'off';
}

export interface LineStyle {
  color: string;
  width: number;
  dash: 'solid' | 'dashed' | 'dotted';
}

export const drawingTools = {
  'trend-line': 'Линия тренда',
  'info-line': 'Линия данных',
  'horizontal-line': 'Горизонтальная линия',
  'vertical-line': 'Вертикальная линия',
  'cross-line': 'Перекрестие',
  arrow: 'Стрелка',
  circle: 'Круг',
  triangle: 'Треугольник',
  ray: 'Луч',
  rectangle: 'Прямоугольник',
  'text-note': 'Заметка',
  text: 'Текст',
  'price-note': 'Заметка цены',
  comment: 'Комментарий',
  'extended-line': 'Удлинённая линия',
  'horizontal-ray': 'Горизонтальный луч',
  'trend-angle': 'Угол тренда',
  'rotated-rectangle': 'Вращающийся прямоугольник',
  path: 'Траектория',
  ellipse: 'Эллипс',
  brush: 'Кисть',
  'fib-retracement': 'Коррекция Фибоначчи',
  'fib-extension': 'Расширение Фибоначчи',
  'fib-time-zones': 'Временные зоны Фибоначчи',
  'fib-trend-time': 'Расширение времени Фибоначчи',
  'fib-circles': 'Окружности Фибоначчи',
  'fib-arcs': 'Дуги Фибоначчи',
  'fib-fan': 'Веер Фибоначчи',
  'fib-channel': 'Канал Фибоначчи',
  channel: 'Параллельный канал',
  pitchfork: 'Вилы Эндрюса',
  'modified-schiff': 'Модифицированные вилы Шиффа',
  'flat-channel': 'Плоский верх/низ',
  'disjoint-channel': 'Раздельный канал',
  ruler: 'Линейка',
  'price-range': 'Диапазон цены',
  'date-range': 'Диапазон времени',
  'date-price-range': 'Диапазон цены и времени',
  'long-position': 'Длинная позиция',
  'short-position': 'Короткая позиция',
  'range-volume': 'Профиль объёма в диапазоне',
  'elliott-impulse': 'Импульс Эллиотта 1–5',
  'elliott-correction': 'Коррекция Эллиотта ABC',
  'elliott-triangle': 'Треугольник Эллиотта ABCDE',
  'elliott-double': 'Двойная комбинация WXY',
  'elliott-triple': 'Тройная комбинация WXYXZ',
} as const;

export type DrawingTool = keyof typeof drawingTools;

interface DrawingObject {
  id: string;
  points: readonly DrawingPoint[];
  style: LineStyle;
  locked: boolean;
  label?: string;
  alert?: DrawingAlert;
  appearance?: Appearance;
  degree?: number;
  connectingLines?: boolean;
  extendStart?: boolean;
  extendEnd?: boolean;
  levels?: readonly number[];
  fibonacci?: FibonacciOptions;
}

export interface InfoLineDrawing extends DrawingObject {
  type: 'info-line';
  badgeAnchor?: BadgeAnchor;
  badgeVertical?: 'above' | 'on' | 'below';
  badgeHorizontal?: BadgeAnchor;
  positionLink?: PositionLink;
}

export type Annotation = 'text-note' | 'text' | 'price-note' | 'comment';
export function isAnnotation(tool: DrawingTool): tool is Annotation {
  return tool === 'text-note' || tool === 'text' || tool === 'price-note' || tool === 'comment';
}

type NonAnnotationTool = Exclude<DrawingTool, Annotation>;
type DrawingOf<T extends NonAnnotationTool> = T extends 'info-line' ? InfoLineDrawing : DrawingObject & { type: T };
export type Drawing = { [T in NonAnnotationTool]: DrawingOf<T> }[NonAnnotationTool]
  | (DrawingObject & { type: Annotation; text: string });

export interface DrawingDocument {
  lines: readonly Drawing[];
  undo: readonly (readonly Drawing[])[];
  redo: readonly (readonly Drawing[])[];
}

export const defaultStyle: LineStyle = { color: '#474747', width: 1, dash: 'solid' };
export const emptyDocument: DrawingDocument = { lines: [], undo: [], redo: [] };

export function createDrawing(type: 'info-line', points: readonly DrawingPoint[]): InfoLineDrawing;
export function createDrawing(type: Exclude<DrawingTool, Annotation>, points: readonly DrawingPoint[]): Drawing;
export function createDrawing(type: Exclude<DrawingTool, Annotation | 'info-line'>, points: readonly DrawingPoint[]): Drawing;
export function createDrawing(type: Annotation, points: readonly DrawingPoint[], text: string): Drawing;
export function createDrawing(type: DrawingTool, points: readonly DrawingPoint[], text = ''): Drawing {
  const base = { id: crypto.randomUUID(), points, style: defaultStyle, locked: false, ...(type.startsWith('elliott-') ? { degree: degrees.indexOf('Минуэт') } : {}) };
  if (isAnnotation(type)) return { ...base, type, text };
  if (type === 'info-line') return { ...base, type, badgeAnchor: 'right' };
  // Both special cases have already been narrowed out. Every remaining tool uses DrawingObject.
  return { ...base, type } as Drawing;
}

export function editDocument(document: DrawingDocument, lines: readonly Drawing[]): DrawingDocument {
  return { lines, undo: [...document.undo.slice(-49), document.lines], redo: [] };
}

export function stepHistory(document: DrawingDocument, direction: 'undo' | 'redo'): DrawingDocument {
  const lines = document[direction].at(-1);
  if (!lines) return document;
  return direction === 'undo'
    ? { lines, undo: document.undo.slice(0, -1), redo: [...document.redo, document.lines] }
    : { lines, undo: [...document.undo, document.lines], redo: document.redo.slice(0, -1) };
}

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function normalisePositionLink(value: unknown): PositionLink | undefined {
  if (!object(value) || typeof value.positionId !== 'string' || !value.positionId
    || (value.role !== 'active' && value.role !== 'closed_slice')
    || (value.direction !== 'long' && value.direction !== 'short')
    || typeof value.lots !== 'number' || !Number.isSafeInteger(value.lots) || value.lots < 0
    || typeof value.entryPrice !== 'number' || !Number.isFinite(value.entryPrice) || value.entryPrice < 0
    || typeof value.entryFeeAllocated !== 'number' || !Number.isFinite(value.entryFeeAllocated) || value.entryFeeAllocated < 0) return undefined;
  const result: PositionLink = {
    positionId: value.positionId, role: value.role, direction: value.direction, lots: value.lots,
    entryPrice: value.entryPrice, entryFeeAllocated: value.entryFeeAllocated,
  };
  if (value.projectionOwner !== undefined) {
    if (value.projectionOwner !== 'portfolio') return undefined;
    result.projectionOwner = value.projectionOwner;
  }
  if (value.initialLots !== undefined) {
    if (typeof value.initialLots !== 'number' || !Number.isSafeInteger(value.initialLots) || value.initialLots <= 0) return undefined;
    result.initialLots = value.initialLots;
  }
  for (const key of ['initialEntryFee', 'initialBrokerEntryFee', 'initialExchangeEntryFee'] as const) {
    const field = value[key];
    if (field !== undefined) {
      if (typeof field !== 'number' || !Number.isFinite(field) || field < 0) return undefined;
      result[key] = field;
    }
  }
  for (const key of ['exitPrice', 'exitFee', 'grossPnL', 'netPnL'] as const) {
    const field = value[key];
    if (field !== undefined) {
      if (typeof field !== 'number' || !Number.isFinite(field) || (key === 'exitPrice' || key === 'exitFee') && field < 0) return undefined;
      result[key] = field;
    }
  }
  for (const key of ['brokerEntryFeeAllocated', 'exchangeEntryFeeAllocated', 'brokerEntryFeeSlice', 'exchangeEntryFeeSlice', 'brokerExitFee', 'exchangeExitFee'] as const) {
    const field = value[key];
    if (field !== undefined) {
      if (typeof field !== 'number' || !Number.isFinite(field) || field < 0) return undefined;
      result[key] = field;
    }
  }
  if (value.realizedPnL !== undefined) {
    if (typeof value.realizedPnL !== 'number' || !Number.isFinite(value.realizedPnL)) return undefined;
    result.realizedPnL = value.realizedPnL;
  }
  result.autoFollow = value.autoFollow === true;
  result.followOffsetBars = Number.isSafeInteger(value.followOffsetBars) && (value.followOffsetBars as number) >= 0 ? value.followOffsetBars as number : 0;
  if (value.pointValue !== undefined) {
    if (typeof value.pointValue !== 'number' || !Number.isFinite(value.pointValue) || value.pointValue <= 0) return undefined;
    result.pointValue = value.pointValue;
  }
  for (const key of ['lotSize', 'tickSize', 'tickValue'] as const) {
    if (value[key] !== undefined) {
      if (typeof value[key] !== 'number' || !Number.isFinite(value[key]) || value[key] <= 0) return undefined;
      result[key] = value[key] as number;
    }
  }
  if (value.instrumentKind !== undefined) {
    if (value.instrumentKind !== 'stock' && value.instrumentKind !== 'futures') return undefined;
    result.instrumentKind = value.instrumentKind;
  }
  const snapshotKeys = [value.instrumentKind, value.lotSize, value.tickSize, value.tickValue];
  if (snapshotKeys.some(field => field !== undefined)) {
    if (value.instrumentKind === undefined || result.lotSize === undefined || result.tickSize === undefined || result.tickValue === undefined) return undefined;
    const snapPointValue = result.instrumentKind === 'stock' ? result.lotSize : result.tickValue / result.tickSize;
    if (result.pointValue !== undefined && Math.abs(result.pointValue - snapPointValue) > Math.max(1, snapPointValue) * 1e-9) return undefined;
    result.pointValue = snapPointValue;
  }
  if (result.role === 'closed_slice' && (result.lots <= 0 || result.exitPrice === undefined || result.exitFee === undefined
    || result.grossPnL === undefined || result.netPnL === undefined)) return undefined;
  if (value.feeConfig !== undefined) {
    const fee = value.feeConfig;
    if (!object(fee) || typeof fee.brokerPct !== 'number' || !Number.isFinite(fee.brokerPct) || fee.brokerPct < 0 || fee.brokerPct >= 100
      || typeof fee.exchangeRubPerUnit !== 'number' || !Number.isFinite(fee.exchangeRubPerUnit) || fee.exchangeRubPerUnit < 0) return undefined;
    result.feeConfig = { brokerPct: fee.brokerPct, exchangeRubPerUnit: fee.exchangeRubPerUnit };
  }
  if (value.closingInstrumentSnapshot !== undefined) {
    const snapshot = value.closingInstrumentSnapshot;
    if (!object(snapshot) || (snapshot.kind !== 'stock' && snapshot.kind !== 'futures')
      || !Number.isFinite(snapshot.lotSize) || (snapshot.lotSize as number) <= 0
      || !Number.isFinite(snapshot.tickSize) || (snapshot.tickSize as number) <= 0
      || !Number.isFinite(snapshot.tickValue) || (snapshot.tickValue as number) <= 0
      || !object(snapshot.fee) || typeof snapshot.fee.brokerPct !== 'number' || !Number.isFinite(snapshot.fee.brokerPct)
      || snapshot.fee.brokerPct < 0 || snapshot.fee.brokerPct >= 100
      || typeof snapshot.fee.exchangeRubPerUnit !== 'number' || !Number.isFinite(snapshot.fee.exchangeRubPerUnit)
      || snapshot.fee.exchangeRubPerUnit < 0) return undefined;
    result.closingInstrumentSnapshot = { kind: snapshot.kind, lotSize: snapshot.lotSize as number,
      tickSize: snapshot.tickSize as number, tickValue: snapshot.tickValue as number,
      fee: { brokerPct: snapshot.fee.brokerPct, exchangeRubPerUnit: snapshot.fee.exchangeRubPerUnit } };
  }
  if (result.role === 'closed_slice') result.autoFollow = false;
  return result;
}

/** Старые/импортированные линии получают безопасный якорь и только валидную связь позиции. */
export function normaliseDrawingExtras(drawing: Drawing): Drawing {
  if (drawing.type !== 'info-line') return drawing;
  const source = drawing as Drawing & { badgeAnchor?: unknown; badgeVertical?: unknown; badgeHorizontal?: unknown; positionLink?: unknown };
  const positionLink = normalisePositionLink(source.positionLink);
  const linked = positionLink !== undefined;
  const oldAnchor = source.badgeAnchor === 'left' || source.badgeAnchor === 'center' || source.badgeAnchor === 'right'
    ? source.badgeAnchor : linked ? 'center' : 'right';
  return {
    ...drawing,
    badgeAnchor: oldAnchor,
    ...(linked ? {
      badgeVertical: source.badgeVertical === 'above' || source.badgeVertical === 'on' || source.badgeVertical === 'below' ? source.badgeVertical : 'on',
      badgeHorizontal: source.badgeHorizontal === 'left' || source.badgeHorizontal === 'center' || source.badgeHorizontal === 'right' ? source.badgeHorizontal : 'center',
    } : {}),
    positionLink,
  };
}

export function normaliseDrawingDocument(document: DrawingDocument): DrawingDocument {
  return {
    lines: document.lines.map(normaliseDrawingExtras),
    undo: document.undo.map(lines => lines.map(normaliseDrawingExtras)),
    redo: document.redo.map(lines => lines.map(normaliseDrawingExtras)),
  };
}
