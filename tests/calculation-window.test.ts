import { expect, test } from 'bun:test';
import { calculationWindow, calculationRangeText, defaultCalculationDepth, maximumCalculationDepth, validateCalculationDepth } from '../src/chart/calculation-window';
import { smcChartInput, smcShapes } from '../src/chart/smc-view';
import { adapterLimits } from '../src/trading-intelligence/workers/adapters';
import { fairValueGaps } from '../src/trading-intelligence/smc/fvg';
import { referenceFvg } from './helpers/fvg-reference';
import { priceAction } from '../src/trading-intelligence/price-action/patterns';
import { profitunity } from '../src/trading-intelligence/profitunity/engine';
import { validateDiagnosticSelection } from '../src/trading-intelligence/diagnostics/selection';
import { runMobileDiagnostics } from '../src/trading-intelligence/diagnostics/runner';
const bars = (n: number) => Array.from({ length: n }, (_, i) => { const close = 100 + Math.sin(i * .21) * 3; return { time: 1700000000 + i * 60, open: close - .1, high: close + .2, low: close - .2, close, volume: 100 }; });
for (const n of [1017, 3264, 6000])
    test(`${n}: chart retained; exactly500 closed candles + open boundary; FVG reference, PA/PF batch equality`, () => {
        const source = bars(n), saved = structuredClone(source), w = calculationWindow(source, defaultCalculationDepth, 1000);
        expect(w.bars.length).toBe(501);
        expect(w.closedBars).toBe(500);
        expect(w.offset).toBe(n - 501);
        expect(w.from).toBe(source[n - 501].time);
        expect(w.to).toBe(source[n - 2].time);
        expect(w.bars.at(-1)).toBe(source.at(-1));
        expect(source).toEqual(saved);
        const input = smcChartInput(w.bars, 'S', '1m', .01, 1, 2e9), independent = smcChartInput(source.slice(n - 501), 'S', '1m', .01, 1, 2e9);
        expect(input.bars.length).toBe(500);
        expect(input.bars[0].time).toBe(source[n - 501].time);
        expect(input.bars.at(-1)!.closeTime).toBe(source[n - 1].time);
        const gaps = fairValueGaps(input);
        expect(gaps).toEqual(referenceFvg(independent));
        const shapes = smcShapes('fvg', gaps, w.bars);
        expect(shapes.every(s => s.time >= w.from! && s.time <= w.bars.at(-1)!.time)).toBe(true);
        expect(priceAction(input, { patterns: ['inside'] })).toEqual(priceAction(independent, { patterns: ['inside'] }));
        expect(profitunity(input, { profile: 'ntd1998', features: ['ao'] })).toEqual(profitunity(independent, { profile: 'ntd1998', features: ['ao'] }));
        expect(calculationRangeText(w)).toContain(`500 из ${n - 1}`);
        expect(calculationRangeText(w)).toContain('Прогрев внутри окна');
    });
test('Requested increase stays within all unchanged adapter caps, including open exclusion and sparse history', () => {
    const source = bars(6001);
    for (const [adapter, limit] of Object.entries(adapterLimits)) {
        const w = calculationWindow(source, 6000, limit.history);
        expect(w.closedBars).toBe(limit.history);
        expect(w.bars.length).toBe(limit.history + 1);
        expect(calculationRangeText(w)).toContain(`лимит ${limit.history}`);
        if (limit.history < 6000) {
            expect(w.capped).toBe(true);
            expect(calculationRangeText(w)).toContain('ограничена лимитом');
        }
    }
    expect(maximumCalculationDepth).toBe(Math.max(...Object.values(adapterLimits).map(l => l.history)));
    expect(calculationWindow(source, 6000, 5000).closedBars).toBe(5000);
    expect(calculationWindow(bars(10), 500, 1000).closedBars).toBe(9);
    expect(calculationWindow([], 500, 1000).bars).toEqual([]);
    expect(calculationWindow(bars(1), 500, 1000).closedBars).toBe(0);
    for (const v of [0, -1, 1.5, 6001, NaN, Infinity])
        expect(() => validateCalculationDepth(v)).toThrow();
});
test('Diagnostics require one adapter and consent above500; over-limit refusal constructs no Worker', async () => {
    for (const n of [1000, 1017, 3264, 6000]) {
        expect(() => validateDiagnosticSelection('fvg', n)).toThrow();
        expect(() => validateDiagnosticSelection('all', n, true)).toThrow();
        expect(() => validateDiagnosticSelection('fvg', n, true)).not.toThrow();
    }
    const original = globalThis.Worker;
    let calls = 0;
    globalThis.Worker = function () { calls++; throw new Error('Unexpected Worker'); } as any;
    try {
        for (const [adapter, n] of [['liquidity', 1017], ['order-block', 5000], ['bpr', 6000], ['price-action', 6000], ['profitunity', 6000]] as const) {
            const out: any[] = [];
            await runMobileDiagnostics(adapter, n, new AbortController().signal, r => out.push(r), true);
            expect(out[0].status).toBe('refusal');
        }
        expect(calls).toBe(0);
    }
    finally {
        globalThis.Worker = original;
    }
});
test('Changing the open candle cannot create a closed-window signal', () => {
    const source = bars(1017), a = calculationWindow(source, 500, 6000), changed = source.map((b, i) => i === source.length - 1 ? { ...b, high: 1e6, low: -1e6, close: 999 } : b), b = calculationWindow(changed, 500, 6000);
    expect(smcChartInput(a.bars, 'S', '1m', .01, 1, 2e9)).toEqual(smcChartInput(b.bars, 'S', '1m', .01, 1, 2e9));
});
