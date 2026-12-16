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
export const reasons = ['sweep','run','liquidity-expired','liquidity-invalidated','CHoCH','replaced','protection','max-age'] as const;
export interface IdmLevel {
  id: string;
  state: 'primary' | 'taken' | 'inactive';
  structuralEnd: number | null;
  structuralReasons: string;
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
  const ids = new Set<string>();
  let hasPrimary = false;
  for (const level of levels) {
    if (!level || Object.keys(level).length !== 12 ||
        typeof level.id !== 'string' || !level.id || level.id.length > 4096 || ids.has(level.id) ||
        !['bullish','bearish'].includes(level.direction) || !['primary','inactive','taken'].includes(level.state) ||
        ![level.price,level.pivotTime,level.bosTime,level.confirmedAt,level.availableAt].every(Number.isFinite) ||
        !(level.pivotTime < level.bosTime && level.bosTime < level.confirmedAt && level.confirmedAt <= level.availableAt))
      throw new Error('Некорректная проекция IDM');
    ids.add(level.id);
    const { state, structuralEnd, structuralReasons, endTime, endReasons } = level;
    if (state === 'primary') {
      if (hasPrimary || structuralEnd !== null || structuralReasons !== '') throw new Error('Некорректный основной IDM');
      hasPrimary = true;
    } else if (structuralEnd === null || !Number.isFinite(structuralEnd) || structuralEnd <= level.bosTime ||
        typeof structuralReasons !== 'string' || structuralReasons.length > 80 ||
        !structuralReasons.split('+').every(r => reasons.some(reason => reason === r))) {
      throw new Error('Некорректное завершение структуры IDM');
    }
    if (state === 'taken') {
      if (endTime === null || !Number.isFinite(endTime) || endTime < structuralEnd! || !['sweep','run'].includes(endReasons))
        throw new Error('Некорректное снятие IDM');
    } else if (endTime !== null || endReasons !== '') throw new Error('Некорректный неснятый IDM');
  }
}
