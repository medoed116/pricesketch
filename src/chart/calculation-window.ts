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
const date = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
export function calculationRangeText(w: CalculationWindow): string {
    const range = w.closedBars ? `${date.format(new Date(w.from! * 1000))} — ${date.format(new Date(w.to! * 1000))} МСК` : 'нет закрытых свечей';
    return `Анализ ${w.closedBars} из ${w.totalClosed} закрытых · ${range} · запрос ${w.requested}, лимит ${w.limit}${w.capped ? ' (глубина ограничена лимитом)' : ''}. Прогрев внутри окна; до его начала история не анализируется.`;
}
export function calculationFailure(error: unknown): string { return String(error).replace(/уменьшите (загруженную )?историю/gi, 'снизьте глубину расчёта') + ' · Снизьте глубину расчёта, история графика сохранится.'; }
