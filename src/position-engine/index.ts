/** Чистое расчётное ядро позиций. Все цены, суммы и комиссии указаны в рублях. */

export type Direction = 'long' | 'short';
export type InstrumentKind = 'stock' | 'futures';
export type FeeConfig = { brokerPct: number; exchangeRubPerUnit: number };
export const DEFAULT_FEE_CONFIG: FeeConfig = { brokerPct: 0.1, exchangeRubPerUnit: 2 };
export type FeeSource = 'actual' | 'estimated';
export type FeeSources = { broker: FeeSource; exchange: FeeSource };
export type InstrumentSpec = {
  ticker: string;
  kind: InstrumentKind;
  lotSize: number;
  tickSize: number;
  tickValue: number;
  goPerUnit?: number;
  fee: FeeConfig;
};
export type InstrumentSnapshot = Pick<InstrumentSpec, 'kind' | 'lotSize' | 'tickSize' | 'tickValue' | 'fee'>;

export type EntryPlanInput = {
  deposit: number;
  riskMode: 'percent' | 'amount';
  riskValue: number;
  direction: Direction;
  entryPrice: number;
  stopLoss: number;
  takeProfit?: number;
  spec: InstrumentSpec;
  includeCommissionInRisk: boolean;
  manualLots?: number;
  actualEntryFees?: { brokerFee?: number; exchangeFee?: number };
};

export type EntryPlan = {
  recommendedLots: number;
  notional: number;
  entryFee: number;
  brokerEntryFee: number;
  exchangeEntryFee: number;
  entryFeeSources?: FeeSources;
  estimatedRoundFee: number;
  brokerRoundFee: number;
  exchangeRoundFee: number;
  riskRub: number;
  riskPct: number;
  requiredMargin: number | null;
  maxLotsByMargin: number | null;
  marginUnknown: boolean;
  breakEvenPrice: number | null;
  executableBreakEvenPrice: number | null;
  rewardRub?: number;
  rrNet?: number;
};

export type PositionStatus = 'open' | 'closed';
export type PositionRecord = {
  id: string;
  ticker: string;
  direction: Direction;
  openLots: number;
  initialLots: number;
  avgEntryPrice: number;
  /** Входная комиссия, ещё не распределённая на закрытые части. */
  remainingEntryFee: number;
  realizedPnL: number;
  realizedFees: number;
  openedAtTime: number;
  autoFollow?: boolean;
  followOffsetBars?: number;
  drawingId?: string;
  badgeAnchor?: 'left' | 'center' | 'right';
  status?: PositionStatus;
  instrumentSnapshot?: InstrumentSnapshot;
  stopLossPrice?: number;
  takeProfitPrice?: number;
  entryRiskRub?: number;
  remainingBrokerEntryFee?: number;
  remainingExchangeEntryFee?: number;
  initialEntryFee?: number;
  initialBrokerEntryFee?: number;
  initialExchangeEntryFee?: number;
  entryFeeSources?: FeeSources;
  drawingSyncStatus?: 'pending' | 'synced' | 'error';
  drawingVisibility?: 'visible' | 'hidden';
};

export type OpenPositionInput = {
  id: string; ticker: string; direction: Direction; lots: number; entryPrice: number;
  entryFee: number; openedAtTime: number; spec: InstrumentSpec;
  autoFollow?: boolean; followOffsetBars?: number; drawingId?: string;
  stopLossPrice?: number; takeProfitPrice?: number; entryRiskRub?: number;
  brokerEntryFee?: number; exchangeEntryFee?: number;
  entryFeeSources?: FeeSources;
};

/** Создаёт запись позиции со снимком инструмента и комиссий на момент входа. */
export function openPositionRecord(input: OpenPositionInput): PositionRecord {
  const { id, ticker, direction, lots, entryPrice, entryFee, openedAtTime, spec } = input;
  if (!id || !ticker || ticker !== spec.ticker || (direction !== 'long' && direction !== 'short') || !Number.isSafeInteger(lots) || lots <= 0
    || !Number.isFinite(entryPrice) || entryPrice <= 0 || !Number.isFinite(entryFee) || entryFee < 0
    || !Number.isFinite(openedAtTime)) throw new RangeError('Invalid position opening values');
  pointValue(spec); validateFee(spec.fee);
  const followOffsetBars = input.followOffsetBars;
  if (followOffsetBars !== undefined && (!Number.isSafeInteger(followOffsetBars) || followOffsetBars < 0)) throw new RangeError('followOffsetBars must be a non-negative integer');
  const brokerEntryFee = input.brokerEntryFee, exchangeEntryFee = input.exchangeEntryFee;
  if ((brokerEntryFee !== undefined && (!Number.isFinite(brokerEntryFee) || brokerEntryFee < 0))
    || (exchangeEntryFee !== undefined && (!Number.isFinite(exchangeEntryFee) || exchangeEntryFee < 0))
    || (brokerEntryFee !== undefined && exchangeEntryFee !== undefined && Math.abs(brokerEntryFee + exchangeEntryFee - entryFee) > 1e-6)) {
    throw new RangeError('Entry fee components must be finite, non-negative and add up to entryFee');
  }
  return { id, ticker, direction, openLots: lots, initialLots: lots, avgEntryPrice: entryPrice,
    remainingEntryFee: entryFee, initialEntryFee: entryFee,
    initialBrokerEntryFee: brokerEntryFee, initialExchangeEntryFee: exchangeEntryFee,
    remainingBrokerEntryFee: brokerEntryFee, remainingExchangeEntryFee: exchangeEntryFee,
    realizedPnL: 0, realizedFees: 0, openedAtTime, status: 'open',
    autoFollow: input.autoFollow, followOffsetBars, drawingId: input.drawingId,
    stopLossPrice: input.stopLossPrice, takeProfitPrice: input.takeProfitPrice, entryRiskRub: input.entryRiskRub, entryFeeSources: input.entryFeeSources,
    instrumentSnapshot: { kind: spec.kind, lotSize: spec.lotSize, tickSize: spec.tickSize, tickValue: spec.tickValue, fee: { ...spec.fee } } };
}

export type ClosedSliceRecord = {
  id: string;
  positionId: string;
  ticker: string;
  direction: Direction;
  entryPrice?: number;
  positionInitialLots?: number;
  positionInitialEntryFee?: number;
  positionInitialBrokerEntryFee?: number;
  positionInitialExchangeEntryFee?: number;
  positionOpenedAtTime?: number;
  drawingSyncStatus?: 'pending' | 'synced' | 'error';
  closeLots: number;
  exitPrice: number;
  closedAtTime: number;
  entryFeeSlice: number;
  exitFee: number;
  grossPnL: number;
  netPnL: number;
  instrumentSnapshot?: InstrumentSnapshot;
  closingInstrumentSnapshot?: InstrumentSnapshot;
  brokerEntryFeeSlice?: number;
  exchangeEntryFeeSlice?: number;
  brokerExitFee?: number;
  exchangeExitFee?: number;
  entryFeeSources?: FeeSources; exitFeeSources?: FeeSources;
};

export type PartialCloseResult = { position: PositionRecord; closedSlice: ClosedSliceRecord };

const EPSILON = 1e-10;
const dirSign = (direction: Direction): 1 | -1 => direction === 'long' ? 1 : -1;
const assertFinite = (name: string, value: number): void => {
  if (!Number.isFinite(value)) throw new RangeError(`${name} must be finite`);
};

function validateFee(fee: FeeConfig): void {
  if (!fee || typeof fee !== 'object') throw new RangeError('fee must be configured');
  assertFinite('brokerPct', fee.brokerPct);
  assertFinite('exchangeRubPerUnit', fee.exchangeRubPerUnit);
  if (fee.brokerPct < 0 || fee.brokerPct >= 100 || fee.exchangeRubPerUnit < 0) {
    throw new RangeError('Fee rates must be non-negative and brokerPct must be below 100');
  }
}

export function pointValue(spec: InstrumentSpec): number {
  if (!spec || (spec.kind !== 'stock' && spec.kind !== 'futures') || !Number.isFinite(spec.lotSize)
    || !Number.isFinite(spec.tickSize) || !Number.isFinite(spec.tickValue)
    || !(spec.lotSize > 0) || !(spec.tickSize > 0) || (spec.kind === 'futures' && !(spec.tickValue > 0))) {
    throw new RangeError('Instrument lotSize, tickSize and tickValue must be positive');
  }
  if (spec.kind === 'stock') return spec.lotSize;
  // Для фьючерса qty уже задаётся контрактами; справочный lotSize повторно не применяется.
  return spec.tickValue / spec.tickSize;
}

export function instrumentSpecFromPointValue(input: { ticker: string; kind: InstrumentKind; pointValue: number; tickSize: number; lotSize: number; fee: FeeConfig; goPerUnit?: number }): InstrumentSpec {
  for (const [name, value] of Object.entries({ pointValue: input.pointValue, tickSize: input.tickSize, lotSize: input.lotSize })) {
    assertFinite(name, value); if (value <= 0) throw new RangeError(`${name} must be positive`);
  }
  validateFee(input.fee);
  return { ticker: input.ticker, kind: input.kind, lotSize: input.kind === 'stock' ? input.pointValue : input.lotSize,
    tickSize: input.tickSize, tickValue: input.pointValue * input.tickSize, goPerUnit: input.goPerUnit, fee: { ...input.fee } };
}

export function calculateNotional(lots: number, price: number, valuePerPoint: number): number {
  for (const [name, value] of Object.entries({ lots, price, valuePerPoint })) assertFinite(name, value);
  if (!Number.isSafeInteger(lots) || lots < 0 || price < 0 || valuePerPoint <= 0) throw new RangeError('Invalid notional inputs');
  const result = lots * price * valuePerPoint; assertFinite('notional', result); return result;
}

export function allocateEntryFee(totalEntryFee: number, closeLots: number, totalLots: number): number {
  for (const [name, value] of Object.entries({ totalEntryFee, closeLots, totalLots })) assertFinite(name, value);
  if (totalEntryFee < 0 || !Number.isSafeInteger(closeLots) || closeLots <= 0
    || !Number.isSafeInteger(totalLots) || closeLots > totalLots) throw new RangeError('Invalid entry fee allocation');
  return totalEntryFee * closeLots / totalLots;
}

export function remainingEntryFee(totalEntryFee: number, allocatedEntryFees: number): number {
  assertFinite('totalEntryFee', totalEntryFee); assertFinite('allocatedEntryFees', allocatedEntryFees);
  if (totalEntryFee < 0 || allocatedEntryFees < 0 || allocatedEntryFees > totalEntryFee + EPSILON) throw new RangeError('Invalid remaining entry fee');
  return Math.max(0, totalEntryFee - allocatedEntryFees);
}

export function updateRealizedPnL(currentRealizedPnL: number, deltaNetPnL: number): number {
  assertFinite('currentRealizedPnL', currentRealizedPnL); assertFinite('deltaNetPnL', deltaNetPnL);
  return currentRealizedPnL + deltaNetPnL;
}

export function balanceDeltaForClosedSlices(slices: readonly Pick<ClosedSliceRecord, 'netPnL'>[], action: 'add' | 'remove'): number {
  if (slices.some(slice => !Number.isFinite(slice.netPnL))) throw new RangeError('Closed slice net PnL must be finite');
  const total = slices.reduce((sum, slice) => sum + slice.netPnL, 0);
  return action === 'add' ? total : -total;
}

export function groupClosedSliceNetPnl(slices: readonly Pick<ClosedSliceRecord, 'positionId' | 'netPnL'>[]): Map<string, number> {
  const grouped = new Map<string, number>();
  for (const slice of slices) {
    if (!slice.positionId || !Number.isFinite(slice.netPnL)) throw new RangeError('Invalid closed slice for aggregation');
    grouped.set(slice.positionId, (grouped.get(slice.positionId) ?? 0) + slice.netPnL);
  }
  return grouped;
}

export type ClosedSliceAggregate = {
  closeLots: number; entryFeeSlice: number; exitFee: number; grossPnL: number; netPnL: number;
  brokerEntryFee: number | null; exchangeEntryFee: number | null; brokerExitFee: number | null; exchangeExitFee: number | null;
};
/** Сводит журнал без финансовой арифметики в адаптерах и пользовательском слое. */
export function aggregateClosedSlices(slices: readonly ClosedSliceRecord[]): ClosedSliceAggregate {
  return slices.reduce<ClosedSliceAggregate>((total, slice) => ({
    closeLots: total.closeLots + slice.closeLots,
    entryFeeSlice: total.entryFeeSlice + slice.entryFeeSlice,
    exitFee: total.exitFee + slice.exitFee,
    grossPnL: total.grossPnL + slice.grossPnL,
    netPnL: total.netPnL + slice.netPnL,
    brokerEntryFee: total.brokerEntryFee === null || slice.brokerEntryFeeSlice === undefined ? null : total.brokerEntryFee + slice.brokerEntryFeeSlice,
    exchangeEntryFee: total.exchangeEntryFee === null || slice.exchangeEntryFeeSlice === undefined ? null : total.exchangeEntryFee + slice.exchangeEntryFeeSlice,
    brokerExitFee: total.brokerExitFee === null || slice.brokerExitFee === undefined ? null : total.brokerExitFee + slice.brokerExitFee,
    exchangeExitFee: total.exchangeExitFee === null || slice.exchangeExitFee === undefined ? null : total.exchangeExitFee + slice.exchangeExitFee,
  }), { closeLots: 0, entryFeeSlice: 0, exitFee: 0, grossPnL: 0, netPnL: 0,
    brokerEntryFee: 0, exchangeEntryFee: 0, brokerExitFee: 0, exchangeExitFee: 0 });
}

/** Комиссия одной стороны: брокерская с номинала исполнения плюс биржевая за единицу. */
export function sideFee(qty: number, price: number, fee: FeeConfig, valuePerPoint = 1): number {
  assertFinite('qty', qty);
  assertFinite('price', price);
  if (qty < 0 || price < 0 || !Number.isFinite(valuePerPoint) || !(valuePerPoint > 0)) throw new RangeError('qty, price and point value must be non-negative/positive');
  return sideFeeBreakdown(qty, price, fee, valuePerPoint).total;
}

export type SideFeeBreakdown = { brokerFee: number; exchangeFee: number; total: number };
export type ResolvedSideFeeBreakdown = SideFeeBreakdown & { sources: FeeSources };

/** Разбивает комиссию исполнения на брокерскую и биржевую части в одном финансовом месте. */
export function sideFeeBreakdown(qty: number, price: number, fee: FeeConfig, valuePerPoint = 1): SideFeeBreakdown {
  assertFinite('qty', qty); assertFinite('price', price);
  if (qty < 0 || price < 0 || !Number.isFinite(valuePerPoint) || valuePerPoint <= 0) throw new RangeError('qty, price and point value must be non-negative/positive');
  validateFee(fee);
  const brokerFee = qty * price * valuePerPoint * fee.brokerPct / 100;
  const exchangeFee = qty * fee.exchangeRubPerUnit;
  const total = brokerFee + exchangeFee;
  for (const [name, value] of Object.entries({ brokerFee, exchangeFee, total })) assertFinite(name, value);
  return { brokerFee, exchangeFee, total };
}

/** Prefer imported actual commission per component and estimate only missing components. */
export function resolveSideFeeBreakdown(qty: number, price: number, fee: FeeConfig, valuePerPoint = 1,
  actual?: { brokerFee?: number; exchangeFee?: number }): ResolvedSideFeeBreakdown {
  const estimated = sideFeeBreakdown(qty, price, fee, valuePerPoint);
  for (const [name, value] of Object.entries(actual ?? {})) {
    if (name !== 'brokerFee' && name !== 'exchangeFee') throw new RangeError('Unknown actual fee component');
    if (value !== undefined && (!Number.isFinite(value) || value < 0)) throw new RangeError('Actual fees must be finite and non-negative');
  }
  const brokerFee = actual?.brokerFee ?? estimated.brokerFee;
  const exchangeFee = actual?.exchangeFee ?? estimated.exchangeFee;
  return { brokerFee, exchangeFee, total: brokerFee + exchangeFee,
    sources: { broker: actual?.brokerFee === undefined ? 'estimated' : 'actual', exchange: actual?.exchangeFee === undefined ? 'estimated' : 'actual' } };
}

export type GroupNetPnlPosition = {
  lots: number; entryPrice: number; direction: Direction; pointValue: number;
  entryFee: number; exitFeeConfig: FeeConfig; realizedPnL: number;
};
export type GroupNetPnlEvaluation = { netPnL: number; grossPnL: number; priceSensitivity: number };

/** Чистый PnL группы при фиксированной на момент оценки стоимости пункта каждой позиции. */
export function groupNetPnL(positions: readonly GroupNetPnlPosition[], price: number): GroupNetPnlEvaluation {
  assertFinite('group price', price);
  if (price <= 0) throw new RangeError('Group price must be positive');
  let net = 0, gross = 0, priceSensitivity = 0;
  for (const position of positions) {
    if (!Number.isSafeInteger(position.lots) || position.lots < 0 || !Number.isFinite(position.entryPrice) || position.entryPrice <= 0
      || !Number.isFinite(position.pointValue) || position.pointValue <= 0 || !Number.isFinite(position.entryFee) || position.entryFee < 0
      || !Number.isFinite(position.realizedPnL) || (position.direction !== 'long' && position.direction !== 'short')) {
      throw new RangeError('Invalid position in group PnL');
    }
    const priceChangeMoney = (price - position.entryPrice) * dirSign(position.direction) * position.lots * position.pointValue;
    gross += priceChangeMoney;
    net += priceChangeMoney - position.entryFee - sideFee(position.lots, price, position.exitFeeConfig, position.pointValue) + position.realizedPnL;
    priceSensitivity += position.lots * position.pointValue * (dirSign(position.direction) - position.exitFeeConfig.brokerPct / 100);
  }
  assertFinite('group net PnL', net);
  assertFinite('group gross PnL', gross);
  assertFinite('group PnL price sensitivity', priceSensitivity);
  return { netPnL: net, grossPnL: gross, priceSensitivity };
}

/** Решает groupNetPnL(P)=0 аналитически для зафиксированного контекста (линейная функция цены). */
export function solveGroupBreakEvenPrice(positions: readonly GroupNetPnlPosition[]): number | null {
  if (!positions.length || positions.some(position => position.direction !== positions[0]!.direction)) return null;
  const atReferencePrice = groupNetPnL(positions, 1);
  const slope = atReferencePrice.priceSensitivity;
  if (!Number.isFinite(slope) || slope === 0) return null;
  const result = 1 - atReferencePrice.netPnL / slope;
  return Number.isFinite(result) ? result : null;
}

export type PositionValuation = {
  entryNotional: number; currentNotional: number; priceChangeMoney: number; grossPnL: number;
  entryFee: number; exitFee: number; netPnL: number; netPct: number;
  breakEvenPrice: number | null; executableBreakEvenPrice: number | null;
};

export function calculatePnlPercent(netPnL: number, entryNotional: number): number | null {
  assertFinite('netPnL', netPnL); assertFinite('entryNotional', entryNotional);
  if (entryNotional <= 0) return null;
  const result = netPnL / entryNotional * 100;
  assertFinite('net PnL percentage', result);
  return result;
}

/** Общий финансовый калькулятор. PnL% всегда делится на номинал входа. */
export function evaluatePositionValuation(input: {
  lots: number; entryPrice: number; currentPrice: number; direction: Direction; pointValue: number; entryPointValue?: number;
  entryFee: number; fee: FeeConfig; tickSize: number; realizedPnL?: number;
}): PositionValuation {
  const { lots, entryPrice, currentPrice, direction, pointValue: pv, entryPointValue = pv, entryFee, fee, tickSize } = input;
  for (const [name, value] of Object.entries({ lots, entryPrice, currentPrice, pointValue: pv, entryPointValue, entryFee, tickSize })) assertFinite(name, value);
  if (!Number.isSafeInteger(lots) || lots <= 0 || entryPrice <= 0 || currentPrice <= 0 || pv <= 0 || entryPointValue <= 0 || entryFee < 0 || tickSize <= 0
    || (direction !== 'long' && direction !== 'short')) throw new RangeError('Invalid position valuation inputs');
  validateFee(fee);
  const entryNotional = calculateNotional(lots, entryPrice, entryPointValue), currentNotional = calculateNotional(lots, currentPrice, pv);
  const exitFee = sideFee(lots, currentPrice, fee, pv);
  const realized = input.realizedPnL ?? 0;
  if (!Number.isFinite(realized)) throw new RangeError('realizedPnL must be finite');
  const pnlPosition = { lots, entryPrice, direction, pointValue: pv, entryFee, exitFeeConfig: fee, realizedPnL: realized };
  const pnl = groupNetPnL([pnlPosition], currentPrice);
  const netPnL = pnl.netPnL;
  const priceChangeMoney = pnl.grossPnL;
  const be = solveGroupBreakEvenPrice([pnlPosition]);
  for (const [name, value] of Object.entries({ entryNotional, currentNotional, priceChangeMoney, exitFee, netPnL })) assertFinite(name, value);
  return { entryNotional, currentNotional, priceChangeMoney, grossPnL: pnl.grossPnL, entryFee, exitFee, netPnL,
    netPct: calculatePnlPercent(netPnL, entryNotional) ?? 0,
    breakEvenPrice: be, executableBreakEvenPrice: be === null || be <= 0 ? null : roundExecutableBreakEvenPrice(be, tickSize, direction) };
}

/** Long округляется вверх, short вниз, чтобы шаг цены не ухудшал безубыточность. */
export function roundExecutableBreakEvenPrice(price: number, tickSize: number, direction: Direction): number | null {
  assertFinite('price', price); assertFinite('tickSize', tickSize);
  if (price <= 0 || tickSize <= 0) throw new RangeError('price and tickSize must be positive');
  const result = (direction === 'long' ? Math.ceil(price / tickSize - EPSILON) : Math.floor(price / tickSize + EPSILON)) * tickSize;
  return result > 0 ? result : null;
}

export type PositionGroupInput = {
  id: string; direction: Direction; lots: number; entryPrice: number; entryFee: number; realizedPnL: number;
  pointValue: number; entryPointValue?: number; tickSize: number; fee: FeeConfig;
};
export type PositionGroupSummary = {
  direction: Direction; totalLots: number; averageEntryPrice: number; entryNotional: number;
  currentNotional: number; grossPnL: number; netPnL: number; netPct: number; exitFees: number;
  breakEvenPrice: number | null; executableBreakEvenPrice: number | null; totalPointValueWeight: number;
};

/** Агрегирует отдельные сделки; средняя входа взвешена по lots × pointValue, realized включает закрытые части. */
export function calculatePositionGroupSummary(positions: readonly PositionGroupInput[], currentPrice: number): PositionGroupSummary | null {
  if (!positions.length) return null;
  if (!Number.isFinite(currentPrice) || currentPrice <= 0) throw new RangeError('currentPrice must be positive and finite');
  const direction = positions[0]!.direction;
  if (positions.some(position => position.direction !== direction)) throw new RangeError('Position group must have one direction');
  for (const position of positions) {
    if (!position.id || !Number.isSafeInteger(position.lots) || position.lots < 0 || !Number.isFinite(position.entryPrice) || position.entryPrice <= 0
      || !Number.isFinite(position.entryFee) || position.entryFee < 0 || !Number.isFinite(position.realizedPnL)
      || !Number.isFinite(position.pointValue) || position.pointValue <= 0
      || (position.entryPointValue !== undefined && (!Number.isFinite(position.entryPointValue) || position.entryPointValue <= 0))
      || !Number.isFinite(position.tickSize) || position.tickSize <= 0) {
      throw new RangeError('Position group contains invalid financial data');
    }
    validateFee(position.fee);
  }
  const open = positions.filter(position => position.lots > 0);
  if (!open.length) return null;
  const totalLots = open.reduce((sum, position) => sum + position.lots, 0);
  const totalPointValueWeight = open.reduce((sum, position) => sum + position.lots * (position.entryPointValue ?? position.pointValue), 0);
  if (!(totalPointValueWeight > 0)) throw new RangeError('Position group point-value weight must be positive');
  const averageEntryPrice = open.reduce((sum, position) => sum + position.entryPrice * position.lots * (position.entryPointValue ?? position.pointValue), 0) / totalPointValueWeight;
  const pnlPositions: GroupNetPnlPosition[] = positions.map(position => ({ lots: position.lots, entryPrice: position.entryPrice,
    direction, pointValue: position.pointValue, entryFee: position.entryFee, exitFeeConfig: position.fee,
    realizedPnL: position.realizedPnL }));
  let entryNotional = 0, currentNotional = 0, grossPnL = 0, exitFees = 0;
  for (const position of open) {
    const evaluation = evaluatePositionValuation({ lots: position.lots, entryPrice: position.entryPrice, currentPrice,
      direction, pointValue: position.pointValue, entryPointValue: position.entryPointValue ?? position.pointValue,
      entryFee: position.entryFee, fee: position.fee, tickSize: position.tickSize,
      });
    entryNotional += evaluation.entryNotional;
    currentNotional += evaluation.currentNotional;
    grossPnL += evaluation.grossPnL;
    exitFees += evaluation.exitFee;
  }
  const netPnL = groupNetPnL(pnlPositions, currentPrice).netPnL;
  const breakEvenPrice = solveGroupBreakEvenPrice(pnlPositions);
  // При разных шагах у группы нет единой исполнимой цены безубыточности.
  const commonTick = open.every(position => position.tickSize === open[0]!.tickSize) ? open[0]!.tickSize : undefined;
  return { direction, totalLots, averageEntryPrice, entryNotional, currentNotional, grossPnL, netPnL,
    netPct: calculatePnlPercent(netPnL, entryNotional) ?? 0, exitFees, breakEvenPrice,
    executableBreakEvenPrice: breakEvenPrice === null || breakEvenPrice <= 0 || commonTick === undefined ? null
      : roundExecutableBreakEvenPrice(breakEvenPrice, commonTick, direction), totalPointValueWeight };
}

function withSnapshot(position: PositionRecord, spec: InstrumentSpec): InstrumentSpec {
  return position.instrumentSnapshot ? { ticker: position.ticker, ...position.instrumentSnapshot } : spec;
}

function breakEvenPrice(lots: number, entry: number, direction: Direction, pv: number, fee: FeeConfig,
  entryFees: number, realizedPnL = 0): number | null {
  if (lots <= 0) return null;
  return solveGroupBreakEvenPrice([{ lots, entryPrice: entry, direction, pointValue: pv,
    entryFee: entryFees, exitFeeConfig: fee, realizedPnL }]);
}

export function calculateEntryPlan(input: EntryPlanInput): EntryPlan {
  const { deposit, riskValue, entryPrice, stopLoss, spec } = input;
  [deposit, riskValue, entryPrice, stopLoss].forEach((n, i) => assertFinite(['deposit', 'riskValue', 'entryPrice', 'stopLoss'][i]!, n));
  if (deposit <= 0 || riskValue < 0 || entryPrice <= 0 || stopLoss <= 0
    || (input.riskMode !== 'percent' && input.riskMode !== 'amount')
    || (input.takeProfit !== undefined && (!Number.isFinite(input.takeProfit) || input.takeProfit <= 0))) throw new RangeError('Invalid deposit, risk, mode or price');
  if (input.direction === 'long' ? stopLoss >= entryPrice : stopLoss <= entryPrice) throw new RangeError('Stop loss must be beyond entry in the loss direction');
  if (input.takeProfit !== undefined && (input.direction === 'long' ? input.takeProfit <= entryPrice : input.takeProfit >= entryPrice)) throw new RangeError('Take profit must be beyond entry in the profit direction');
  const pv = pointValue(spec);
  validateFee(spec.fee);
  const riskBudget = input.riskMode === 'percent' ? deposit * riskValue / 100 : riskValue;
  if (input.manualLots !== undefined && (!Number.isSafeInteger(input.manualLots) || input.manualLots < 0)) throw new RangeError('manualLots must be a non-negative integer');
  const oneLotPriceRisk = Math.abs(entryPrice - stopLoss) * pv;
  const entryUnitFee = sideFeeBreakdown(1, entryPrice, spec.fee, pv);
  const stopUnitFee = sideFeeBreakdown(1, stopLoss, spec.fee, pv);
  const oneLotFees = entryUnitFee.total + stopUnitFee.total;
  const perLotRisk = oneLotPriceRisk + (input.includeCommissionInRisk ? oneLotFees : 0);
  const margin = calculateMarginRequirement(0, spec, deposit);
  const { marginUnknown, maxLotsByMargin } = margin;
  const recommendedLots = input.manualLots ?? (perLotRisk > 0 ? Math.floor(riskBudget / perLotRisk) : 0);
  const notional = calculateNotional(recommendedLots, entryPrice, pv);
  const entryBreakdown = resolveSideFeeBreakdown(recommendedLots, entryPrice, spec.fee, pv, input.actualEntryFees);
  const entryFee = entryBreakdown.total;
  const brokerEntryFee = entryBreakdown.brokerFee;
  const exchangeEntryFee = entryBreakdown.exchangeFee;
  const brokerRoundFee = entryBreakdown.brokerFee
    + sideFeeBreakdown(recommendedLots, stopLoss, spec.fee, pv).brokerFee;
  const exchangeRoundFee = entryBreakdown.exchangeFee
    + sideFeeBreakdown(recommendedLots, stopLoss, spec.fee, pv).exchangeFee;
  const estimatedRoundFee = brokerRoundFee + exchangeRoundFee;
  const riskRub = recommendedLots * oneLotPriceRisk + (input.includeCommissionInRisk ? estimatedRoundFee : 0);
  [recommendedLots, notional, entryFee, estimatedRoundFee, riskRub].forEach((value, index) => assertFinite(['recommendedLots', 'notional', 'entryFee', 'estimatedRoundFee', 'riskRub'][index]!, value));
  const plan: EntryPlan = {
    recommendedLots, notional, entryFee, brokerEntryFee, exchangeEntryFee, entryFeeSources: entryBreakdown.sources, estimatedRoundFee, brokerRoundFee, exchangeRoundFee, riskRub,
    riskPct: riskRub / deposit * 100,
    requiredMargin: calculateMarginRequirement(recommendedLots, spec, deposit).requiredMargin, maxLotsByMargin, marginUnknown,
    breakEvenPrice: breakEvenPrice(recommendedLots, entryPrice, input.direction, pv, spec.fee, entryFee),
    executableBreakEvenPrice: recommendedLots && (breakEvenPrice(recommendedLots, entryPrice, input.direction, pv, spec.fee, entryFee) ?? 0) > 0
      ? roundExecutableBreakEvenPrice(breakEvenPrice(recommendedLots, entryPrice, input.direction, pv, spec.fee, entryFee)!, spec.tickSize, input.direction) : null,
  };
  if (input.takeProfit !== undefined) {
    const grossReward = (input.takeProfit - entryPrice) * dirSign(input.direction) * pv * recommendedLots;
    const netReward = grossReward - entryFee - sideFee(recommendedLots, input.takeProfit, spec.fee, pv);
    plan.rewardRub = netReward;
    plan.rrNet = riskRub > 0 ? netReward / riskRub : undefined;
  }
  return plan;
}

/** Комиссия и номинал ручного входа; не требует SL/TP, депозита или риск-настроек. */
export function calculateManualEntry(input: { lots: number; entryPrice: number; spec: InstrumentSpec; actualEntryFees?: { brokerFee?: number; exchangeFee?: number } }): Pick<EntryPlan, 'recommendedLots' | 'notional' | 'entryFee' | 'brokerEntryFee' | 'exchangeEntryFee' | 'entryFeeSources' | 'requiredMargin' | 'marginUnknown'> {
  if (!Number.isSafeInteger(input.lots) || input.lots <= 0 || !Number.isFinite(input.entryPrice) || input.entryPrice <= 0)
    throw new RangeError('Invalid manual entry values');
  const pv = pointValue(input.spec); validateFee(input.spec.fee);
  const fees = resolveSideFeeBreakdown(input.lots, input.entryPrice, input.spec.fee, pv, input.actualEntryFees);
  return { recommendedLots: input.lots, notional: calculateNotional(input.lots, input.entryPrice, pv),
    entryFee: fees.total, brokerEntryFee: fees.brokerFee, exchangeEntryFee: fees.exchangeFee,
    entryFeeSources: fees.sources, requiredMargin: calculateMarginRequirement(input.lots, input.spec, 0).requiredMargin,
    marginUnknown: input.spec.goPerUnit === undefined };
}

export type MarginRequirement = { requiredMargin: number | null; maxLotsByMargin: number | null; marginUnknown: boolean };
/** Оценивает ГО независимо от номинала; отсутствующее значение остаётся явно неизвестным. */
export function calculateMarginRequirement(lots: number, spec: InstrumentSpec, availableFunds: number): MarginRequirement {
  if (!Number.isSafeInteger(lots) || lots < 0 || !Number.isFinite(availableFunds)) throw new RangeError('Invalid margin inputs');
  pointValue(spec);
  if (spec.goPerUnit === undefined) return { requiredMargin: null, maxLotsByMargin: null, marginUnknown: true };
  if (!Number.isFinite(spec.goPerUnit) || spec.goPerUnit <= 0) throw new RangeError('goPerUnit must be positive when provided');
  const requiredMargin = lots * spec.goPerUnit;
  const maxLotsByMargin = Math.floor(Math.max(0, availableFunds) / spec.goPerUnit);
  if (!Number.isFinite(requiredMargin) || !Number.isSafeInteger(maxLotsByMargin)) throw new RangeError('Margin values are outside safe numeric range');
  return { requiredMargin, maxLotsByMargin, marginUnknown: false };
}

export function applyPartialClose(position: PositionRecord, closeLots: number, exitPrice: number, spec: InstrumentSpec, closedAtTime: number, closedSliceId: string): PartialCloseResult {
  if (position.status === 'closed' || !Number.isInteger(position.openLots) || position.openLots <= 0 || !Number.isInteger(closeLots) || closeLots <= 0 || closeLots > position.openLots) throw new RangeError('closeLots must be an integer in (0, openLots]');
  if (!Number.isFinite(exitPrice) || exitPrice <= 0 || !Number.isFinite(closedAtTime) || !closedSliceId) throw new RangeError('exitPrice, closedAtTime and closedSliceId are required');
  if (!Number.isFinite(position.avgEntryPrice) || position.avgEntryPrice <= 0 || !Number.isFinite(position.remainingEntryFee)
    || position.remainingEntryFee < 0 || !Number.isFinite(position.realizedPnL) || !Number.isFinite(position.realizedFees)) throw new RangeError('Position record contains invalid financial values');
  if (position.ticker !== spec.ticker) throw new RangeError('Instrument ticker does not match position');
  const executionSpec = spec;
  const pv = pointValue(executionSpec);
  const alpha = closeLots / position.openLots;
  const entryFeeSlice = position.remainingEntryFee * alpha;
  const brokerEntryFeeSlice = position.remainingBrokerEntryFee === undefined ? undefined : position.remainingBrokerEntryFee * alpha;
  const exchangeEntryFeeSlice = position.remainingExchangeEntryFee === undefined ? undefined : position.remainingExchangeEntryFee * alpha;
  const exitBreakdown = sideFeeBreakdown(closeLots, exitPrice, executionSpec.fee, pv);
  const exitFee = exitBreakdown.total;
  const grossPnL = (exitPrice - position.avgEntryPrice) * dirSign(position.direction) * pv * closeLots;
  const netPnL = grossPnL - entryFeeSlice - exitFee;
  [entryFeeSlice, exitFee, grossPnL, netPnL].forEach((value, index) => assertFinite(['entryFeeSlice', 'exitFee', 'grossPnL', 'netPnL'][index]!, value));
  const openLots = position.openLots - closeLots;
  const updated: PositionRecord = {
    ...position, openLots,
    remainingEntryFee: openLots === 0 ? 0 : position.remainingEntryFee - entryFeeSlice,
    remainingBrokerEntryFee: brokerEntryFeeSlice === undefined || openLots === 0 ? (openLots === 0 ? 0 : undefined) : position.remainingBrokerEntryFee! - brokerEntryFeeSlice,
    remainingExchangeEntryFee: exchangeEntryFeeSlice === undefined || openLots === 0 ? (openLots === 0 ? 0 : undefined) : position.remainingExchangeEntryFee! - exchangeEntryFeeSlice,
    realizedPnL: position.realizedPnL + netPnL,
    realizedFees: position.realizedFees + entryFeeSlice + exitFee,
    status: openLots === 0 ? 'closed' : 'open',
  };
  return { position: updated, closedSlice: {
    id: closedSliceId, positionId: position.id, ticker: position.ticker, direction: position.direction,
    entryPrice: position.avgEntryPrice, positionInitialLots: position.initialLots,
    positionOpenedAtTime: position.openedAtTime,
    positionInitialEntryFee: position.initialEntryFee ?? position.remainingEntryFee,
    positionInitialBrokerEntryFee: position.initialBrokerEntryFee, positionInitialExchangeEntryFee: position.initialExchangeEntryFee,
    closeLots, exitPrice, closedAtTime, entryFeeSlice, exitFee, grossPnL, netPnL,
    brokerEntryFeeSlice, exchangeEntryFeeSlice, brokerExitFee: exitBreakdown.brokerFee, exchangeExitFee: exitBreakdown.exchangeFee,
    entryFeeSources: position.entryFeeSources, exitFeeSources: { broker: 'estimated', exchange: 'estimated' },
    instrumentSnapshot: position.instrumentSnapshot ?? { kind: executionSpec.kind, lotSize: executionSpec.lotSize, tickSize: executionSpec.tickSize, tickValue: executionSpec.tickValue, fee: executionSpec.fee },
    closingInstrumentSnapshot: { kind: executionSpec.kind, lotSize: executionSpec.lotSize, tickSize: executionSpec.tickSize,
      tickValue: executionSpec.tickValue, fee: { ...executionSpec.fee } },
  } };
}

export type OpenPositionEvaluation = {
  entryNotional: number;
  currentNotional: number;
  priceChangeMoney: number;
  grossUnrealizedPnL: number;
  estExitFee: number;
  netUnrealizedPnL: number;
  netUnrealizedPct: number;
  positionBreakEvenPrice: number | null;
  executableBreakEvenPrice: number | null;
  portfolioBreakEvenPrice: number | null;
};

export function evaluateOpenPosition(position: PositionRecord, currentPrice: number, spec: InstrumentSpec): OpenPositionEvaluation {
  if (position.status === 'closed' || !Number.isInteger(position.openLots) || position.openLots <= 0
    || !Number.isFinite(position.avgEntryPrice) || position.avgEntryPrice <= 0
    || !Number.isFinite(position.remainingEntryFee) || position.remainingEntryFee < 0) throw new RangeError('Position is not valid and open');
  if (!Number.isFinite(currentPrice) || currentPrice <= 0 || position.ticker !== spec.ticker) throw new RangeError('Invalid current price or mismatched ticker');
  const valuationSpec = spec;
  const pv = pointValue(valuationSpec);
  const entryPv = position.instrumentSnapshot ? pointValue({ ticker: position.ticker, ...position.instrumentSnapshot }) : pv;
  const fee = valuationSpec.fee;
  const valuation = evaluatePositionValuation({ lots: position.openLots, entryPrice: position.avgEntryPrice, currentPrice,
    direction: position.direction, pointValue: pv, entryFee: position.remainingEntryFee, fee,
    entryPointValue: entryPv, tickSize: valuationSpec.tickSize });
  const portfolioValuation = evaluatePositionValuation({ lots: position.openLots, entryPrice: position.avgEntryPrice, currentPrice,
    direction: position.direction, pointValue: pv, entryFee: position.remainingEntryFee, fee,
    entryPointValue: entryPv, tickSize: valuationSpec.tickSize, realizedPnL: position.realizedPnL });
  return {
    entryNotional: valuation.entryNotional, currentNotional: valuation.currentNotional,
    priceChangeMoney: valuation.priceChangeMoney, grossUnrealizedPnL: valuation.grossPnL, estExitFee: valuation.exitFee,
    netUnrealizedPnL: valuation.netPnL, netUnrealizedPct: valuation.netPct,
    positionBreakEvenPrice: valuation.breakEvenPrice,
    executableBreakEvenPrice: valuation.executableBreakEvenPrice,
    portfolioBreakEvenPrice: portfolioValuation.breakEvenPrice,
  };
}

export type WeightedPositionSummary = {
  ticker: string;
  direction: Direction | null;
  totalLots: number;
  weightedEntryPrice: number;
  totalNotional: number;
  totalGrossUnrealizedPnL: number;
  totalNetUnrealizedPnL: number;
  totalRealizedPnL: number;
  totalRemainingEntryFee: number;
  totalEstExitFee: number;
  averageBreakEvenPrice: number | null;
  executableAverageBreakEvenPrice: number | null;
  entryNotional: number;
  netUnrealizedPct: number;
  totalPriceValueUnits: number;
};

export function calculateWeightedAveragePosition(positions: PositionRecord[], spec: InstrumentSpec, currentPrice: number, groupByDirection: true): WeightedPositionSummary[];
export function calculateWeightedAveragePosition(positions: PositionRecord[], spec: InstrumentSpec, currentPrice: number, groupByDirection?: false): WeightedPositionSummary | null;
export function calculateWeightedAveragePosition(positions: PositionRecord[], spec: InstrumentSpec, currentPrice: number, groupByDirection = false): WeightedPositionSummary | WeightedPositionSummary[] | null {
  if (!Number.isFinite(currentPrice) || currentPrice < 0) throw new RangeError('currentPrice must be finite and non-negative');
  const active = positions.filter(p => p.status !== 'closed' && p.openLots > 0);
  if (!active.length) return null;
  const ticker = active[0]!.ticker;
  if (ticker !== spec.ticker || active.some(p => p.ticker !== ticker)) throw new RangeError('Positions must match the supplied instrument ticker');
  const directions = new Set(active.map(p => p.direction));
  if (groupByDirection) {
    return (['long', 'short'] as const).flatMap(direction => {
      const group = active.filter(p => p.direction === direction);
      return group.length ? [calculateWeightedAveragePosition(group, spec, currentPrice, false)!] : [];
    });
  }
  const totalLots = active.reduce((sum, p) => sum + p.openLots, 0);
  if (totalLots <= 0) return null;
  const specs = active.map(() => spec);
  const pvs = specs.map(pointValue);
  const entryPvs = active.map((position, index) => position.instrumentSnapshot
    ? pointValue({ ticker: position.ticker, ...position.instrumentSnapshot }) : pvs[index]!);
  const totalPriceValueUnits = active.reduce((sum, p, i) => sum + p.openLots * entryPvs[i]!, 0);
  const weightedEntryPrice = active.reduce((sum, p, i) => sum + p.avgEntryPrice * p.openLots * entryPvs[i]!, 0) / totalPriceValueUnits;
  const evaluations = active.map(p => evaluateOpenPosition(p, currentPrice, spec));
  const totalRemainingEntryFee = active.reduce((sum, p) => sum + p.remainingEntryFee, 0);
  const totalRealizedPnL = active.reduce((sum, p) => sum + p.realizedPnL, 0);
  const pnlPositions: GroupNetPnlPosition[] = active.map((position, index) => ({ lots: position.openLots,
    entryPrice: position.avgEntryPrice, direction: position.direction, pointValue: pvs[index]!,
    entryFee: position.remainingEntryFee, exitFeeConfig: specs[index]!.fee,
    realizedPnL: position.realizedPnL }));
  const averageBreakEvenPrice = directions.size === 1 ? solveGroupBreakEvenPrice(pnlPositions) : null;
  const commonTickSize = specs.every(s => s.tickSize === specs[0]!.tickSize) ? specs[0]!.tickSize : undefined;
  const executableAverageBreakEvenPrice = averageBreakEvenPrice === null || averageBreakEvenPrice <= 0 || commonTickSize === undefined ? null
    : roundExecutableBreakEvenPrice(averageBreakEvenPrice, commonTickSize, active[0]!.direction);
  const entryNotional = active.reduce((sum, p, i) => sum + p.openLots * p.avgEntryPrice * entryPvs[i]!, 0);
  const netUnrealized = evaluations.reduce((sum, evaluation) => sum + evaluation.netUnrealizedPnL, 0);
  return {
    ticker, direction: directions.size === 1 ? active[0]!.direction : null, totalLots, weightedEntryPrice,
    totalNotional: evaluations.reduce((sum, e) => sum + e.currentNotional, 0),
    totalGrossUnrealizedPnL: evaluations.reduce((sum, e) => sum + e.grossUnrealizedPnL, 0),
    totalNetUnrealizedPnL: evaluations.reduce((sum, e) => sum + e.netUnrealizedPnL, 0),
    totalRealizedPnL, totalRemainingEntryFee,
    totalEstExitFee: evaluations.reduce((sum, e) => sum + e.estExitFee, 0), averageBreakEvenPrice, executableAverageBreakEvenPrice,
    entryNotional, netUnrealizedPct: entryNotional ? netUnrealized / entryNotional * 100 : 0, totalPriceValueUnits,
  };
}

export type AccountSummary = { initialDeposit: number; cashBalance: number; closedSlicesNetPnL: number; openUnrealizedPnL: number; equity: number };

export type PositionQuote = { price: number; time: number };
export type PortfolioPositionValuation = {
  positionId: string; quote?: PositionQuote; valuation?: OpenPositionEvaluation;
  margin: MarginRequirement; riskRub: number | null;
};
export type PositionPortfolioSummary = {
  account: AccountSummary | null; positions: PortfolioPositionValuation[]; marginUsed: number | null;
  freeFunds: number | null; totalNotional: number; openNetPnL: number; riskRub: number | null;
  quotesComplete: boolean; marginUnknown: boolean;
};

/** Единая агрегация счёта; неполная котировка или неизвестное ГО явно сохраняются в статусах. */
export function calculatePositionPortfolio(input: {
  initialDeposit: number; closedSlices: ClosedSliceRecord[]; positions: PositionRecord[];
  quotes: Readonly<Record<string, PositionQuote>>; specs: Readonly<Record<string, InstrumentSpec>>;
  includeCommissionInRisk: boolean; defaultFeeConfig?: FeeConfig;
}): PositionPortfolioSummary {
  if (!Number.isFinite(input.initialDeposit) || input.initialDeposit < 0 || typeof input.includeCommissionInRisk !== 'boolean') {
    throw new RangeError('Initial deposit and risk commission setting are invalid');
  }
  const open = input.positions.filter(position => position.status !== 'closed' && position.openLots > 0);
  const provisional = open.map(position => {
    const storedSpec = input.specs[position.ticker] ?? (position.instrumentSnapshot ? { ticker: position.ticker, ...position.instrumentSnapshot } : undefined);
    const spec = storedSpec && input.defaultFeeConfig ? { ...storedSpec, fee: input.defaultFeeConfig } : storedSpec;
    if (!spec) throw new RangeError(`Нет спецификации для ${position.ticker}`);
    const quote = input.quotes[position.ticker];
    const valuation = quote ? evaluateOpenPosition(position, quote.price, spec) : undefined;
    const margin = calculateMarginRequirement(position.openLots, spec, input.initialDeposit);
    return { positionId: position.id, quote, valuation, margin, riskRub: null };
  });
  const quotesComplete = provisional.every(item => item.valuation !== undefined);
  const openNetPnL = provisional.reduce((sum, item) => sum + (item.valuation?.netUnrealizedPnL ?? 0), 0);
  const totalNotional = provisional.reduce((sum, item) => sum + (item.valuation?.currentNotional ?? 0), 0);
  const marginUnknown = provisional.some(item => item.margin.marginUnknown);
  const marginUsed = marginUnknown ? null : provisional.reduce((sum, item) => sum + (item.margin.requiredMargin ?? 0), 0);
  const account = input.initialDeposit > 0 ? calculateAccountSummary(input.initialDeposit, input.closedSlices, openNetPnL) : null;
  const cashBalance = account?.cashBalance ?? null;
  const freeFunds = cashBalance === null || marginUsed === null ? null : cashBalance - marginUsed;
  const riskRub = provisional.some(item => item.riskRub === null) ? null : provisional.reduce((sum, item) => sum + item.riskRub!, 0);
  return { account, positions: provisional, marginUsed, freeFunds, totalNotional, openNetPnL, riskRub,
    quotesComplete, marginUnknown };
}

export function calculateAccountSummary(initialDeposit: number, closedSlices: ClosedSliceRecord[], openUnrealizedPnL = 0): AccountSummary {
  if (![initialDeposit, openUnrealizedPnL].every(Number.isFinite) || initialDeposit <= 0) throw new RangeError('Initial deposit must be positive and account values finite');
  if (closedSlices.some(slice => !Number.isFinite(slice.netPnL))) throw new RangeError('Closed slice net PnL must be finite');
  const closedSlicesNetPnL = closedSlices.reduce((sum, slice) => sum + slice.netPnL, 0);
  // Комиссия входа хранится в remainingEntryFee и списывается из cashBalance только пропорционально при закрытии.
  const cashBalance = initialDeposit + closedSlicesNetPnL;
  return { initialDeposit, cashBalance, closedSlicesNetPnL, openUnrealizedPnL, equity: cashBalance + openUnrealizedPnL };
}

export type ClosedSliceUpdate = Pick<ClosedSliceRecord, 'closeLots' | 'exitPrice'> & { position: Pick<PositionRecord, 'avgEntryPrice' | 'direction'>; entryFeeSlice: number; brokerEntryFeeSlice?: number; exchangeEntryFeeSlice?: number; spec: InstrumentSpec };
export type ClosedSliceRecalculation = { grossPnL: number; exitFee: number; brokerExitFee: number; exchangeExitFee: number; netPnL: number; deltaNetPnL: number; entryFeeSlice: number; brokerEntryFeeSlice?: number; exchangeEntryFeeSlice?: number; instrumentSnapshot: InstrumentSnapshot; closingInstrumentSnapshot: InstrumentSnapshot };

export function recalculateClosedSlice(oldSlice: ClosedSliceRecord, update: ClosedSliceUpdate): ClosedSliceRecalculation {
  if (!Number.isInteger(update.closeLots) || update.closeLots <= 0 || !Number.isFinite(update.exitPrice) || update.exitPrice <= 0
    || !Number.isFinite(update.entryFeeSlice) || update.entryFeeSlice < 0 || !Number.isFinite(oldSlice.netPnL)
    || !Number.isFinite(update.position.avgEntryPrice) || update.position.avgEntryPrice <= 0) throw new RangeError('Invalid close slice parameters');
  const executionSpec: InstrumentSpec = oldSlice.closingInstrumentSnapshot
    ? { ticker: oldSlice.ticker, ...oldSlice.closingInstrumentSnapshot } : update.spec;
  const pv = pointValue(executionSpec);
  const grossPnL = (update.exitPrice - update.position.avgEntryPrice) * dirSign(update.position.direction) * pv * update.closeLots;
  const exitBreakdown = sideFeeBreakdown(update.closeLots, update.exitPrice, executionSpec.fee, pv);
  const exitFee = exitBreakdown.total;
  const netPnL = grossPnL - update.entryFeeSlice - exitFee;
  return { grossPnL, exitFee, brokerExitFee: exitBreakdown.brokerFee, exchangeExitFee: exitBreakdown.exchangeFee,
    netPnL, deltaNetPnL: netPnL - oldSlice.netPnL, entryFeeSlice: update.entryFeeSlice,
    brokerEntryFeeSlice: update.brokerEntryFeeSlice, exchangeEntryFeeSlice: update.exchangeEntryFeeSlice,
    instrumentSnapshot: oldSlice.instrumentSnapshot ?? { kind: update.spec.kind, lotSize: update.spec.lotSize,
      tickSize: update.spec.tickSize, tickValue: update.spec.tickValue, fee: update.spec.fee },
    closingInstrumentSnapshot: oldSlice.closingInstrumentSnapshot ?? { kind: update.spec.kind, lotSize: update.spec.lotSize,
      tickSize: update.spec.tickSize, tickValue: update.spec.tickValue, fee: update.spec.fee } };
}

export function revertClosedSlicesFromBalance(cashBalance: number, removedSlices: ClosedSliceRecord[]): number {
  if (!Number.isFinite(cashBalance)) throw new RangeError('cashBalance must be finite');
  if (removedSlices.some(slice => !Number.isFinite(slice.netPnL))) throw new RangeError('Removed slice net PnL must be finite');
  return cashBalance - removedSlices.reduce((sum, slice) => sum + slice.netPnL, 0);
}

export function adjustCashBalance(cashBalance: number, deltaNetPnL: number): number {
  if (!Number.isFinite(cashBalance) || !Number.isFinite(deltaNetPnL)) throw new RangeError('Balance adjustment must be finite');
  return cashBalance + deltaNetPnL;
}
