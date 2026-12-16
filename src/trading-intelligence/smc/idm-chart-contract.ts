import { nonnegative, positiveInteger, validateInput } from './contracts';
import type { SmcInput } from './contracts';
import { liquidityParameters } from './liquidity-options';

export const idmChartCap = 500;
const thresholds = liquidityParameters();
export const idmDefaults = {
  swingLeft: 2, swingRight: 4, internalLeft: 1, internalRight: 1,
  penetrationTicks: thresholds.penetrationTicks, sweepReturnTicks: thresholds.sweepReturnTicks,
  runTicks: thresholds.runTicks, maxAgeBars: null as number | null,
};
export type IdmParameters = typeof idmDefaults;
export function checkIdmParameters(p: IdmParameters) {
  if (!p || Object.keys(p).length !== Object.keys(idmDefaults).length ||
      Object.keys(p).some(k => !Object.hasOwn(idmDefaults, k))) throw new Error('Некорректные параметры IDM');
  for (const value of [p.swingLeft, p.swingRight, p.internalLeft, p.internalRight]) {
    positiveInteger(value);
    if (value > idmChartCap) throw new RangeError('Окно pivot больше лимита IDM');
  }
  for (const value of [p.penetrationTicks, p.sweepReturnTicks, p.runTicks]) nonnegative(value);
  if (p.maxAgeBars !== null) positiveInteger(p.maxAgeBars);
}
export function preflightIdm(input: SmcInput, p: IdmParameters) {
  checkIdmParameters(p);
  if (!Array.isArray(input.bars) || input.bars.length > idmChartCap || Object.keys(input.bars).length !== input.bars.length ||
      Object.keys(input).some(k => !['symbol','timeframe','version','tickSize','asOf','bars'].includes(k)) ||
      [input.symbol,input.timeframe,input.version].some(s => typeof s !== 'string' || s.length > 256))
    throw new RangeError('Недопустимый вход IDM');
  for (const bar of input.bars)
    if (!bar || Object.keys(bar).some(k => !['open','high','low','close','volume','time','closed','closeTime','availableAt'].includes(k)))
      throw new Error('Некорректная свеча IDM');
  validateInput(input);
}
export const reasons = ['sweep','run','liquidity-expired','liquidity-invalidated','CHoCH','BOS','max-age'] as const;
export interface IdmLevel {
  direction: 'bullish' | 'bearish';
  price: number;
  pivotTime: number;
  bosTime: number;
  confirmedAt: number;
  availableAt: number;
  endTime: number | null;
  endReasons: string;
}
export function checkIdmLevels(levels: IdmLevel[], count: number) {
  if (!Array.isArray(levels) || levels.length > count || Object.keys(levels).length !== levels.length) throw new Error('Размер проекции IDM');
  for (const l of levels) {
    if (!l || Object.keys(l).length !== 8 || !['bullish','bearish'].includes(l.direction) ||
        ![l.price,l.pivotTime,l.bosTime,l.confirmedAt,l.availableAt].every(Number.isFinite) ||
        !(l.pivotTime < l.bosTime && l.bosTime < l.confirmedAt && l.confirmedAt <= l.availableAt) ||
        typeof l.endReasons !== 'string' || l.endReasons.length > 80 ||
        (l.endTime === null ? l.endReasons !== '' : !Number.isFinite(l.endTime) || l.endTime <= l.bosTime ||
          !l.endReasons.split('+').every(r => reasons.some(reason => reason === r))))
      throw new Error('Некорректная проекция IDM');
  }
}
