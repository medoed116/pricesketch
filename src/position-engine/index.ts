/** Чистое расчётное ядро позиций. Все цены, суммы и комиссии указаны в рублях. */

export type Direction = 'long' | 'short';
export type InstrumentKind = 'stock' | 'futures';
export type FeeConfig = { brokerPct: number; exchangeRubPerUnit: number };
export type InstrumentSpec = {
  ticker: string;
  kind: InstrumentKind;
  lotSize: number;
  tickSize: number;
  tickValue: number;
  goPerUnit?: number;
  fee: FeeConfig;
};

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
};

export type EntryPlan = {
  recommendedLots: number;
  notional: number;
  entryFee: number;
  estimatedRoundFee: number;
  riskRub: number;
  riskPct: number;
  requiredMargin: number;
  breakEvenPrice: number | null;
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
  status?: PositionStatus;
};

export type ClosedSliceRecord = {
  id: string;
  positionId: string;
  ticker: string;
  direction: Direction;
  closeLots: number;
  exitPrice: number;
  closedAtTime: number;
  entryFeeSlice: number;
  exitFee: number;
  grossPnL: number;
  netPnL: number;
};

export type PartialCloseResult = { position: PositionRecord; closedSlice: ClosedSliceRecord };

const EPSILON = 1e-10;
const dirSign = (direction: Direction): 1 | -1 => direction === 'long' ? 1 : -1;
const assertFinite = (name: string, value: number): void => {
  if (!Number.isFinite(value)) throw new RangeError(`${name} must be finite`);
};

function validateFee(fee: FeeConfig): void {
  assertFinite('brokerPct', fee.brokerPct);
  assertFinite('exchangeRubPerUnit', fee.exchangeRubPerUnit);
  if (fee.brokerPct < 0 || fee.brokerPct >= 100 || fee.exchangeRubPerUnit < 0) {
    throw new RangeError('Fee rates must be non-negative and brokerPct must be below 100');
  }
}

export function pointValue(spec: InstrumentSpec): number {
  if (!(spec.lotSize > 0) || !(spec.tickSize > 0) || !(spec.tickValue > 0)) {
    throw new RangeError('Instrument lotSize, tickSize and tickValue must be positive');
  }
  if (spec.kind === 'stock') return spec.lotSize;
  // Для фьючерса qty уже задаётся контрактами; справочный lotSize повторно не применяется.
  return spec.tickValue / spec.tickSize;
}

/** Комиссия одной стороны: брокерская с номинала исполнения плюс биржевая за единицу. */
export function sideFee(qty: number, price: number, fee: FeeConfig, valuePerPoint = 1): number {
  assertFinite('qty', qty);
  assertFinite('price', price);
  if (qty < 0 || price < 0 || !(valuePerPoint > 0)) throw new RangeError('qty, price and point value must be non-negative/positive');
  validateFee(fee);
  return qty * price * valuePerPoint * fee.brokerPct / 100 + qty * fee.exchangeRubPerUnit;
}

function breakEvenPrice(lots: number, entry: number, direction: Direction, pv: number, fee: FeeConfig, entryFees: number, realizedPnL = 0): number | null {
  if (lots <= 0) return null;
  const signedRate = direction === 'long' ? 1 - fee.brokerPct / 100 : 1 + fee.brokerPct / 100;
  const denominator = lots * pv * signedRate;
  if (denominator <= 0) return null;
  const numerator = lots * entry * pv + dirSign(direction) * (entryFees + lots * fee.exchangeRubPerUnit - realizedPnL);
  return numerator / denominator;
}

export function calculateEntryPlan(input: EntryPlanInput): EntryPlan {
  const { deposit, riskValue, entryPrice, stopLoss, spec } = input;
  [deposit, riskValue, entryPrice, stopLoss].forEach((n, i) => assertFinite(['deposit', 'riskValue', 'entryPrice', 'stopLoss'][i]!, n));
  if (deposit <= 0 || riskValue < 0 || entryPrice <= 0 || stopLoss < 0) throw new RangeError('Invalid deposit, risk or price');
  if (input.direction === 'long' ? stopLoss >= entryPrice : stopLoss <= entryPrice) throw new RangeError('Stop loss must be beyond entry in the loss direction');
  if (input.takeProfit !== undefined && (input.direction === 'long' ? input.takeProfit <= entryPrice : input.takeProfit >= entryPrice)) throw new RangeError('Take profit must be beyond entry in the profit direction');
  const pv = pointValue(spec);
  validateFee(spec.fee);
  const riskBudget = input.riskMode === 'percent' ? deposit * riskValue / 100 : riskValue;
  if (input.manualLots !== undefined && (!Number.isInteger(input.manualLots) || input.manualLots < 0)) throw new RangeError('manualLots must be a non-negative integer');
  const oneLotPriceRisk = Math.abs(entryPrice - stopLoss) * pv;
  const oneLotFees = sideFee(1, entryPrice, spec.fee, pv) + sideFee(1, stopLoss, spec.fee, pv);
  const perLotRisk = oneLotPriceRisk + (input.includeCommissionInRisk ? oneLotFees : 0);
  const recommendedLots = input.manualLots ?? (perLotRisk > 0 ? Math.floor(riskBudget / perLotRisk) : 0);
  const notional = recommendedLots * entryPrice * pv;
  const entryFee = sideFee(recommendedLots, entryPrice, spec.fee, pv);
  const estimatedRoundFee = entryFee + sideFee(recommendedLots, stopLoss, spec.fee, pv);
  const riskRub = recommendedLots * oneLotPriceRisk + (input.includeCommissionInRisk ? estimatedRoundFee : 0);
  const plan: EntryPlan = {
    recommendedLots, notional, entryFee, estimatedRoundFee, riskRub,
    riskPct: riskRub / deposit * 100,
    requiredMargin: recommendedLots * (spec.goPerUnit ?? (recommendedLots ? notional / recommendedLots : 0)),
    breakEvenPrice: breakEvenPrice(recommendedLots, entryPrice, input.direction, pv, spec.fee, entryFee),
  };
  if (input.takeProfit !== undefined) {
    const grossReward = (input.takeProfit - entryPrice) * dirSign(input.direction) * pv * recommendedLots;
    const netReward = grossReward - entryFee - sideFee(recommendedLots, input.takeProfit, spec.fee, pv);
    plan.rewardRub = netReward;
    plan.rrNet = riskRub > 0 ? netReward / riskRub : undefined;
  }
  return plan;
}

export function applyPartialClose(position: PositionRecord, closeLots: number, exitPrice: number, spec: InstrumentSpec, closedAtTime = Date.now(), closedSliceId = `${position.id}:${closedAtTime}`): PartialCloseResult {
  if (position.status === 'closed' || !Number.isInteger(closeLots) || closeLots <= 0 || closeLots > position.openLots) throw new RangeError('closeLots must be an integer in (0, openLots]');
  if (!Number.isFinite(exitPrice) || exitPrice < 0) throw new RangeError('exitPrice must be finite and non-negative');
  if (position.ticker !== spec.ticker) throw new RangeError('Instrument ticker does not match position');
  const alpha = closeLots / position.openLots;
  const entryFeeSlice = position.remainingEntryFee * alpha;
  const exitFee = sideFee(closeLots, exitPrice, spec.fee, pointValue(spec));
  const grossPnL = (exitPrice - position.avgEntryPrice) * dirSign(position.direction) * pointValue(spec) * closeLots;
  const netPnL = grossPnL - entryFeeSlice - exitFee;
  const openLots = position.openLots - closeLots;
  const updated: PositionRecord = {
    ...position, openLots,
    remainingEntryFee: openLots === 0 ? 0 : position.remainingEntryFee - entryFeeSlice,
    realizedPnL: position.realizedPnL + netPnL,
    realizedFees: position.realizedFees + entryFeeSlice + exitFee,
    status: openLots === 0 ? 'closed' : 'open',
  };
  return { position: updated, closedSlice: {
    id: closedSliceId, positionId: position.id, ticker: position.ticker, direction: position.direction,
    closeLots, exitPrice, closedAtTime, entryFeeSlice, exitFee, grossPnL, netPnL,
  } };
}

export type OpenPositionEvaluation = {
  currentNotional: number;
  priceChangeMoney: number;
  grossUnrealizedPnL: number;
  estExitFee: number;
  netUnrealizedPnL: number;
  netUnrealizedPct: number;
  positionBreakEvenPrice: number | null;
  portfolioBreakEvenPrice: number | null;
};

export function evaluateOpenPosition(position: PositionRecord, currentPrice: number, spec: InstrumentSpec): OpenPositionEvaluation {
  if (position.status === 'closed' || position.openLots <= 0) throw new RangeError('Position is not open');
  if (!Number.isFinite(currentPrice) || currentPrice < 0 || position.ticker !== spec.ticker) throw new RangeError('Invalid current price or mismatched ticker');
  const pv = pointValue(spec), sign = dirSign(position.direction);
  const currentNotional = position.openLots * currentPrice * pv;
  const priceChangeMoney = (currentPrice - position.avgEntryPrice) * sign * pv * position.openLots;
  const estExitFee = sideFee(position.openLots, currentPrice, spec.fee, pv);
  const netUnrealizedPnL = priceChangeMoney - position.remainingEntryFee - estExitFee;
  return {
    currentNotional, priceChangeMoney, grossUnrealizedPnL: priceChangeMoney, estExitFee,
    netUnrealizedPnL, netUnrealizedPct: currentNotional ? netUnrealizedPnL / currentNotional * 100 : 0,
    positionBreakEvenPrice: breakEvenPrice(position.openLots, position.avgEntryPrice, position.direction, pv, spec.fee, position.remainingEntryFee),
    portfolioBreakEvenPrice: breakEvenPrice(position.openLots, position.avgEntryPrice, position.direction, pv, spec.fee, position.remainingEntryFee, position.realizedPnL),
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
  const weightedEntryPrice = active.reduce((sum, p) => sum + p.avgEntryPrice * p.openLots, 0) / totalLots;
  const evaluations = active.map(p => evaluateOpenPosition(p, currentPrice, spec));
  const totalRemainingEntryFee = active.reduce((sum, p) => sum + p.remainingEntryFee, 0);
  const totalRealizedPnL = active.reduce((sum, p) => sum + p.realizedPnL, 0);
  const averageBreakEvenPrice = directions.size === 1
    ? breakEvenPrice(totalLots, weightedEntryPrice, active[0]!.direction, pointValue(spec), spec.fee, totalRemainingEntryFee)
    : null;
  return {
    ticker, direction: directions.size === 1 ? active[0]!.direction : null, totalLots, weightedEntryPrice,
    totalNotional: evaluations.reduce((sum, e) => sum + e.currentNotional, 0),
    totalGrossUnrealizedPnL: evaluations.reduce((sum, e) => sum + e.grossUnrealizedPnL, 0),
    totalNetUnrealizedPnL: evaluations.reduce((sum, e) => sum + e.netUnrealizedPnL, 0),
    totalRealizedPnL, totalRemainingEntryFee,
    totalEstExitFee: evaluations.reduce((sum, e) => sum + e.estExitFee, 0), averageBreakEvenPrice,
  };
}

export type AccountSummary = { initialDeposit: number; cashBalance: number; closedSlicesNetPnL: number; openUnrealizedPnL: number; equity: number };

export function calculateAccountSummary(initialDeposit: number, closedSlices: ClosedSliceRecord[], openUnrealizedPnL = 0): AccountSummary {
  if (![initialDeposit, openUnrealizedPnL].every(Number.isFinite)) throw new RangeError('Account values must be finite');
  const closedSlicesNetPnL = closedSlices.reduce((sum, slice) => sum + slice.netPnL, 0);
  // Комиссия входа хранится в remainingEntryFee и списывается из cashBalance только пропорционально при закрытии.
  const cashBalance = initialDeposit + closedSlicesNetPnL;
  return { initialDeposit, cashBalance, closedSlicesNetPnL, openUnrealizedPnL, equity: cashBalance + openUnrealizedPnL };
}

export type ClosedSliceUpdate = Pick<ClosedSliceRecord, 'closeLots' | 'exitPrice'> & { position: Pick<PositionRecord, 'avgEntryPrice' | 'direction'>; entryFeeSlice: number; spec: InstrumentSpec };
export type ClosedSliceRecalculation = { grossPnL: number; exitFee: number; netPnL: number; deltaNetPnL: number };

export function recalculateClosedSlice(oldSlice: ClosedSliceRecord, update: ClosedSliceUpdate): ClosedSliceRecalculation {
  if (!Number.isInteger(update.closeLots) || update.closeLots <= 0 || !Number.isFinite(update.exitPrice) || update.exitPrice < 0 || update.entryFeeSlice < 0) throw new RangeError('Invalid close slice parameters');
  const pv = pointValue(update.spec);
  const grossPnL = (update.exitPrice - update.position.avgEntryPrice) * dirSign(update.position.direction) * pv * update.closeLots;
  const exitFee = sideFee(update.closeLots, update.exitPrice, update.spec.fee, pv);
  const netPnL = grossPnL - update.entryFeeSlice - exitFee;
  return { grossPnL, exitFee, netPnL, deltaNetPnL: netPnL - oldSlice.netPnL };
}

export function revertClosedSlicesFromBalance(cashBalance: number, removedSlices: ClosedSliceRecord[]): number {
  if (!Number.isFinite(cashBalance)) throw new RangeError('cashBalance must be finite');
  return cashBalance - removedSlices.reduce((sum, slice) => sum + slice.netPnL, 0);
}
