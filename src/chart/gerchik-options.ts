/** Прозрачные проектные эвристики; не константы авторского курса. */
export const gerchikDefaults = { minTouches: 3, toleranceFraction: .02, stopFraction: .1, minRR: 3, maxPassedPercent: 50, baseWidthFraction: .25, bodyFraction: .6, falseBreakTicks: 1, buyColor: '#36c8a5', sellColor: '#ef7083', levelColor: '#dba85b' };
export type GerchikOptions = typeof gerchikDefaults;
export function gerchikParameters(input: Partial<GerchikOptions> = {}): GerchikOptions {
    const p = { ...gerchikDefaults, ...input };
    for (const k of ['toleranceFraction', 'stopFraction', 'minRR', 'maxPassedPercent', 'baseWidthFraction', 'bodyFraction', 'falseBreakTicks'] as const)
        if (!Number.isFinite(p[k]) || p[k] < 0)
            throw new RangeError('Invalid Gerchik ' + k);
    if (!Number.isSafeInteger(p.minTouches) || p.minTouches < 2 || p.stopFraction <= 0 || p.minRR <= 0 || p.bodyFraction > 1 || p.maxPassedPercent > 100)
        throw new RangeError('Invalid Gerchik options');
    for (const k of ['buyColor', 'sellColor', 'levelColor'] as const)
        if (!/^#[\da-f]{6}$/i.test(p[k]))
            throw new RangeError('Invalid color');
    return p;
}
