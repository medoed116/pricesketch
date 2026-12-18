import { instruments, findInstrument } from '../data/instruments';
import type { InstrumentSpec } from '../position-engine/index';
import { instrumentSpecFromPointValue, pointValue, resolveSideFeeBreakdown, DEFAULT_FEE_CONFIG } from '../position-engine/index';
import type { Direction, FeeConfig, FeeSources } from '../position-engine/index';

export interface LocalPortfolioImportFile {
  schema: 'pricesketch.local-portfolio';
  version: 1;
  deposit?: number;
  defaults?: { autoFollow?: boolean; followOffsetBars?: number };
  trades: Array<{
    id: string; ticker: string; direction: Direction; quantity: number; entryPrice: number;
    entryTime: string | 'unknown'; fee?: Partial<FeeConfig>; actualEntryFees?: { brokerRub?: number; exchangeRub?: number }; goPerUnit?: number;
    pointValue?: number; tickSize?: number; lotSize?: number;
  }>;
}
export interface PlannedImportTrade {
  id: string; ticker: string; direction: Direction; quantity: number; entryPrice: number;
  openedAtTime: number; openedAtUnknown: boolean; spec: InstrumentSpec; autoFollow: boolean; followOffsetBars: number;
  entryFee: number; brokerEntryFee: number; exchangeEntryFee: number; entryFeeSources: FeeSources;
}
export interface LocalPortfolioImportPlan {
  trades: PlannedImportTrade[]; deposit?: number; errors: string[]; warnings: string[];
}

const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const knownIsoTime = (value: string): number | undefined => {
  const localMatch = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/.exec(value);
  if (localMatch) {
    const year = Number(localMatch[1]), month = Number(localMatch[2]), day = Number(localMatch[3]), hour = Number(localMatch[4]);
    const minute = Number(localMatch[5]), second = Number(localMatch[6] ?? 0), ms = Number((localMatch[7] ?? '').padEnd(3, '0') || 0);
    const date = new Date(0); date.setUTCFullYear(year, month - 1, day); date.setUTCHours(hour - 3, minute, second, ms);
    const check = new Date(0); check.setUTCFullYear(year, month - 1, day); check.setUTCHours(hour, minute, second, ms);
    if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day || hour > 23 || minute > 59 || second > 59) return undefined;
    return Math.floor(date.getTime() / 1000);
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|([+-])(\d{2}):(\d{2}))$/.exec(value);
  if (!match) return undefined;
  const yearText = match[1]!, monthText = match[2]!, dayText = match[3]!, hourText = match[4]!;
  const minuteText = match[5]!, secondText = match[6]!, msText = match[7] ?? '';
  const year = Number(yearText), month = Number(monthText), day = Number(dayText), hour = Number(hourText);
  const minute = Number(minuteText), second = Number(secondText), milliseconds = Number(msText.padEnd(3, '0') || '0');
  const zoneHour = Number(match[10] ?? 0), zoneMinute = Number(match[11] ?? 0);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59
    || zoneMinute > 59 || zoneHour > 14 || (zoneHour === 14 && zoneMinute !== 0)) return undefined;
  const local = new Date(0);
  local.setUTCFullYear(year, month - 1, day);
  local.setUTCHours(hour, minute, second, milliseconds);
  if (local.getUTCFullYear() !== year || local.getUTCMonth() !== month - 1 || local.getUTCDate() !== day
    || local.getUTCHours() !== hour || local.getUTCMinutes() !== minute || local.getUTCSeconds() !== second) return undefined;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? Math.floor(parsed / 1000) : undefined;
};

/** Валидирует файл и рассчитывает комиссию только общим финансовым ядром. */
export function planLocalPortfolioImport(value: unknown): LocalPortfolioImportPlan {
  const errors: string[] = [], warnings: string[] = [], trades: PlannedImportTrade[] = [];
  if (!object(value) || value.schema !== 'pricesketch.local-portfolio' || value.version !== 1 || !Array.isArray(value.trades)) {
    return { trades, errors: ['Неподдерживаемая версия или структура файла.'], warnings };
  }
  if (value.trades.length === 0 || value.trades.length > 500) errors.push('В файле должно быть от 1 до 500 сделок.');
  const allowedRoot = new Set(['schema', 'version', 'deposit', 'defaults', 'trades']);
  for (const key of Object.keys(value)) if (!allowedRoot.has(key)) errors.push(`Неизвестное поле верхнего уровня: ${key}.`);
  const deposit = value.deposit;
  if (deposit !== undefined && (!finite(deposit) || deposit < 0)) errors.push('Депозит должен быть конечным числом не меньше нуля.');
  if (value.defaults !== undefined && !object(value.defaults)) errors.push('defaults должен быть объектом.');
  const defaults = object(value.defaults) ? value.defaults : {};
  for (const key of Object.keys(defaults)) if (!['autoFollow', 'followOffsetBars'].includes(key)) errors.push(`Неизвестное поле defaults: ${key}.`);
  const autoFollow = defaults.autoFollow ?? false, followOffsetBars = defaults.followOffsetBars ?? 0;
  if (typeof autoFollow !== 'boolean') errors.push('defaults.autoFollow должен быть логическим значением.');
  if (!Number.isSafeInteger(followOffsetBars) || Number(followOffsetBars) < 0) errors.push('defaults.followOffsetBars должен быть целым числом от нуля.');
  const ids = new Set<string>();
  for (const [index, raw] of value.trades.entries()) {
    const label = `Сделка ${index + 1}`;
    if (!object(raw)) { errors.push(`${label}: ожидается объект.`); continue; }
    const allowedTrade = new Set(['id','ticker','direction','quantity','entryPrice','entryTime','fee','actualEntryFees','goPerUnit','pointValue','tickSize','lotSize']);
    for (const key of Object.keys(raw)) if (!allowedTrade.has(key)) errors.push(`${label}: неизвестное поле ${key}.`);
    const id = raw.id, ticker = raw.ticker, direction = raw.direction, quantity = raw.quantity, entryPrice = raw.entryPrice;
    if (typeof id !== 'string' || !id.trim() || id.length > 128) { errors.push(`${label}: некорректный id.`); continue; }
    if (ids.has(id)) errors.push(`${label}: повторяется id ${id}.`);
    ids.add(id);
    if (typeof ticker !== 'string' || !findInstrument(ticker)) { errors.push(`${label}: тикер отсутствует в реестре PR140.`); continue; }
    if (direction !== 'long' && direction !== 'short') errors.push(`${label}: направление должно быть long или short.`);
    if (!Number.isSafeInteger(quantity) || Number(quantity) <= 0) errors.push(`${label}: quantity должен быть положительным целым числом.`);
    if (!finite(entryPrice) || entryPrice <= 0) errors.push(`${label}: entryPrice должен быть положительным числом.`);
    if (raw.fee !== undefined && !object(raw.fee)) { errors.push(`${label}: fee должен быть объектом.`); continue; }
    const rates = object(raw.fee) ? raw.fee : {};
    for (const key of Object.keys(rates)) if (!['brokerPct', 'exchangeRubPerUnit'].includes(key)) errors.push(`${label}: неизвестное поле fee.${key}.`);
    if ((rates.brokerPct !== undefined && (!finite(rates.brokerPct) || rates.brokerPct < 0 || rates.brokerPct >= 100))
      || (rates.exchangeRubPerUnit !== undefined && (!finite(rates.exchangeRubPerUnit) || rates.exchangeRubPerUnit < 0))) {
      errors.push(`${label}: fee задаёт некорректный тариф.`); continue;
    }
    const actual = object(raw.actualEntryFees) ? raw.actualEntryFees : {};
    if (raw.actualEntryFees !== undefined && !object(raw.actualEntryFees)) { errors.push(`${label}: actualEntryFees должен быть объектом.`); continue; }
    for (const key of Object.keys(actual)) if (!['brokerRub','exchangeRub'].includes(key)) errors.push(`${label}: неизвестное поле actualEntryFees.${key}.`);
    if ((actual.brokerRub !== undefined && (!finite(actual.brokerRub) || actual.brokerRub < 0))
      || (actual.exchangeRub !== undefined && (!finite(actual.exchangeRub) || actual.exchangeRub < 0))) { errors.push(`${label}: фактические комиссии должны быть неотрицательными числами.`); continue; }
    const instrument = findInstrument(ticker)!;
    const openedAtUnknown = raw.entryTime === 'unknown';
    const openedAtTime = openedAtUnknown ? 0 : typeof raw.entryTime === 'string' ? knownIsoTime(raw.entryTime) : undefined;
    if (openedAtTime === undefined) errors.push(`${label}: entryTime должен быть ISO-8601 с часовым поясом или "unknown".`);
    if (openedAtUnknown) warnings.push(`${label}: дата/время входа требуют уточнения.`);
    const lotSize = instrument.lotSize ?? raw.lotSize;
    const tickSize = instrument.tickSize ?? raw.tickSize;
    if (instrument.lotSize !== null && raw.lotSize !== undefined && raw.lotSize !== instrument.lotSize) errors.push(`${label}: lotSize не совпадает с проверенным реестром.`);
    if (instrument.tickSize !== null && raw.tickSize !== undefined && raw.tickSize !== instrument.tickSize) errors.push(`${label}: tickSize не совпадает с проверенным реестром.`);
    if (instrument.tickValue !== null && raw.pointValue !== undefined && (!finite(raw.pointValue)
      || Math.abs(raw.pointValue - instrument.tickValue / instrument.tickSize!) > 1e-8)) errors.push(`${label}: pointValue не совпадает с проверенным реестром.`);
    if (raw.goPerUnit !== undefined && (!finite(raw.goPerUnit) || raw.goPerUnit <= 0)) errors.push(`${label}: goPerUnit должен быть конечным числом больше нуля.`);
    const tickValue = instrument.tickValue ?? (finite(raw.pointValue) && finite(tickSize) ? raw.pointValue * tickSize : undefined);
    if (!finite(lotSize) || lotSize <= 0 || !finite(tickSize) || tickSize <= 0 || !finite(tickValue) || tickValue <= 0) {
      errors.push(`${label}: для динамической спецификации укажите pointValue, tickSize и lotSize.`); continue;
    }
    const spec = instrumentSpecFromPointValue({ ticker, kind: instrument.type === 'share' ? 'stock' : 'futures',
      pointValue: instrument.type === 'share' ? lotSize : tickValue / tickSize, tickSize, lotSize,
      fee: { brokerPct: finite(rates.brokerPct) ? rates.brokerPct : DEFAULT_FEE_CONFIG.brokerPct,
        exchangeRubPerUnit: finite(rates.exchangeRubPerUnit) ? rates.exchangeRubPerUnit : DEFAULT_FEE_CONFIG.exchangeRubPerUnit }, ...(finite(raw.goPerUnit) ? { goPerUnit: raw.goPerUnit } : {}) });
    try {
      const fees = resolveSideFeeBreakdown(Number(quantity), Number(entryPrice), spec.fee, pointValue(spec), {
        ...(finite(actual.brokerRub) ? { brokerFee: actual.brokerRub } : {}), ...(finite(actual.exchangeRub) ? { exchangeFee: actual.exchangeRub } : {}) });
      if (openedAtTime !== undefined && (direction === 'long' || direction === 'short')
        && Number.isSafeInteger(quantity) && Number(quantity) > 0 && finite(entryPrice) && entryPrice > 0) {
        trades.push({ id, ticker, direction, quantity: Number(quantity), entryPrice, openedAtTime, openedAtUnknown,
          spec, autoFollow: autoFollow === true, followOffsetBars: Number.isSafeInteger(followOffsetBars) ? Number(followOffsetBars) : 0,
          entryFee: fees.total, brokerEntryFee: fees.brokerFee, exchangeEntryFee: fees.exchangeFee, entryFeeSources: fees.sources });
      }
    } catch (error) { errors.push(`${label}: ${error instanceof Error ? error.message : 'расчёт ошибки'}.`); }
  }
  return { trades, ...(finite(deposit) ? { deposit } : {}), errors, warnings };
}

export const localPortfolioImportTemplate: LocalPortfolioImportFile = {
  schema: 'pricesketch.local-portfolio', version: 1,
  defaults: { autoFollow: true, followOffsetBars: 20 },
  trades: [{ id: 'demo-trade-001', ticker: 'GLDRUBF', direction: 'long', quantity: 2,
    entryPrice: 1000, entryTime: '2026-01-15T10:30:00+03:00', fee: { brokerPct: 0.1, exchangeRubPerUnit: 2 } }],
};
