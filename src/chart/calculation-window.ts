import { formatDisplayTime,displayTimezoneTag } from './display-time';
import type { MoexCandle } from '../data/moex';
export const defaultCalculationDepth = 500;
export const maximumCalculationDepth = 6000;
export function validateCalculationDepth(value: number): number {
    if (!Number.isSafeInteger(value) || value < 1 || value > maximumCalculationDepth)
        throw new RangeError('Глубина: целое число от1 до' + maximumCalculationDepth);
    return value;
}
export function calculationWindow(data: readonly MoexCandle[], requested: number, limit: number) {
    validateCalculationDepth(requested);
    if (!Number.isSafeInteger(limit) || limit < 1)
        throw new RangeError('Invalid calculation limit');
    const totalClosed = Math.max(0, data.length - 1), effective = Math.min(requested, limit, totalClosed), offset = totalClosed - effective;
    return { bars: data.slice(offset), offset, totalClosed, closedBars: effective, requested, limit, from: data[offset]?.time, to: effective ? data[totalClosed - 1]?.time : undefined, capped: requested > limit };
}
export type CalculationWindow = ReturnType<typeof calculationWindow>;
export function calculationRangeText(w: Omit<CalculationWindow, 'bars'>): string {
    const range = w.closedBars ? `${formatDisplayTime(w.from!)} — ${formatDisplayTime(w.to!)} ${displayTimezoneTag()}` : 'нет закрытых свечей';
    return `Анализ ${w.closedBars} из ${w.totalClosed} закрытых · ${range} · запрос ${w.requested}, лимит ${w.limit}${w.capped ? ' (глубина ограничена лимитом)' : ''}. Прогрев внутри окна; до его начала история не анализируется.`;
}
export function calculationFailure(error: unknown): string { return String(error).replace(/уменьшите (загруженную )?историю/gi, 'снизьте глубину расчёта') + ' · Снизьте глубину расчёта, история графика сохранится.'; }
