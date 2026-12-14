import type { DiagnosticHeavyAdapter } from '../workers/capacity';
export const diagnosticScenarios = ['ordinary', 'formations', 'contacts'] as const;
export type DiagnosticScenario = typeof diagnosticScenarios[number];
/** Только OHLC. События ядра не подставляются и не обрезаются. */
export function stressRows(adapter: DiagnosticHeavyAdapter, count: number, scenario: Exclude<DiagnosticScenario, 'ordinary'>) {
    let options: any, rows: number[][] = [];
    const pivot = { left: 1, right: 1, scale: 'swing', equalPolicy: 'reject' };
    if (adapter === 'order-block') {
        const setup = [[10, 10, 10, 10], [12, 12, 12, 12], [8, 8, 8, 8], [14, 14, 14, 14], [10, 10, 10, 10], [13.2, 13.2, 12.8, 13], [13, 14.1, 13, 14.1]];
        const lifecycle = [...setup, [13.3, 13.4, 13.2, 13.3], [13.3, 13.4, 13, 13.3], [13.3, 13.4, 13.1, 13.3], [13.3, 13.4, 12.8, 13.3], [13.5, 13.6, 13.4, 13.5], [13.5, 13.6, 13.2, 13.5], [13, 13.2, 12.6, 12.6], [12.7, 12.8, 12.5, 12.6], [12.6, 13, 12.5, 12.7], [12.7, 13.4, 12.7, 13.4]];
        const cycle = scenario === 'formations' ? setup : lifecycle;
        rows = Array.from({ length: count }, (_, i) => cycle[i % cycle.length].map(v => v + (scenario === 'formations' ? Math.floor(i / cycle.length) * 6 : 0)));
        options = { structures: [{ pivot }], displacement: { period: 1, bodyRatio: .5, atrMultiple: .3 }, allowChoch: true, breaker: { enabled: true, requireStructure: false, waitBars: 10 } };
    }
    else if (adapter === 'bpr') {
        const cycle = [[9, 10, 8, 9], [12, 13, 11, 12], [14, 17, 14, 16], [16, 18, 16, 17], [17, 18, 17, 17], [12, 12, 11.5, 12], [12, 13, 11, 13], [13, 15, 13, 15], [11, 11, 10, 11], [13, 15, 11, 13], [16, 17, 16, 17]];
        rows = Array.from({ length: count }, (_, i) => cycle[i % cycle.length].map(v => v + (scenario === 'formations' ? Math.floor(i / cycle.length) * 20 : 0)));
        options = { maxFormationDistanceBars: 16, maxAgeBars: 64 };
    }
    else if (adapter === 'liquidity') {
        const prices = [10, 12, 8, 14, 10, 13, 14.1, 9.9, 14.2, 9, 15, 8, 16, 10, 17, 9];
        rows = Array.from({ length: count }, (_, i) => { const p = scenario === 'formations' ? 100 + 3 * Math.floor(i / 2) + (i % 2 ? 4 : 0) : 100 + prices[i % prices.length]; return [p, p + .2, p - .2, p]; });
        options = { pivots: [pivot], maxAgeBars: 64, maxGroupAgeBars: 64, maxDistanceBars: 16 };
    }
    else {
        rows = Array.from({ length: count }, (_, i) => { const p = 100 + (i % 2 ? 10 : -10) + (scenario === 'formations' ? Math.floor(i / 2) * .1 : Math.sin(i * .13)); return [p, p + .1, p - .1, p]; });
        options = { left: 1, right: 1 };
    }
    return { rows, options };
}
export function verifiedDiagnosticLoad(adapter: DiagnosticHeavyAdapter, count: number, scenario: DiagnosticScenario, counts?: Record<string, number>) {
    const minimum = Math.max(1, Math.floor(count / 64));
    const formations = counts?.[adapter === 'order-block' ? 'blocks' : adapter === 'dealing-range' ? 'ranges' : 'zones'];
    return { formations: formations ?? null, minimum: scenario === 'ordinary' ? null : minimum, loadVerified: scenario === 'ordinary' ? null : formations !== undefined && formations >= minimum };
}
