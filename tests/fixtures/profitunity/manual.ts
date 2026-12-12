import type { SmcInput } from '../../../src/trading-intelligence/smc/contracts';
export type Row = [
    number,
    number,
    number,
    number
];
export function fixture(rows: readonly Row[]): SmcInput {
    return { symbol: 'WILLIAMS-MANUAL', timeframe: '1', tickSize: .1, version: '1', asOf: rows.length * 60 + 10000, bars: rows.map(([open, high, low, close], i) => ({ open, high, low, close, time: i * 60, closeTime: (i + 1) * 60, availableAt: (i + 1) * 60, closed: true, volume: i === 40 ? 100 : 10 })) };
}
// 40 плоских баров задают полностью известное начальное состояние Gator=100, AO=AC=0.
// Числа выбраны вручную для I40 → AO green41/42/43 → fractal45 confirmed47 → break48.
export const wiseRows: Row[] = [...Array.from({ length: 40 }, () => [100, 101, 99, 100] as Row),
    [95, 96, 90, 95], [120, 121, 119, 120], [121, 122, 120, 121], [122, 123, 121, 122], [123, 124, 122, 123],
    [125, 130, 120, 125], [124, 125, 123, 124], [123, 124, 122, 123], [124, 131, 123, 128]];
export const wise = fixture(wiseRows);
export function mirror(input: SmcInput): SmcInput { return { ...input, bars: input.bars.map(b => ({ ...b, open: -b.open, high: -b.low, low: -b.high, close: -b.close })) }; }
export const expectedWise = [{ kind: 'wise-1', index: 40, sourceIndex: 40 }, { kind: 'wise-2', index: 43, sourceIndex: 41 }, { kind: 'wise-3', index: 48, sourceIndex: 45 }];
// Независимые рациональные AO: медианы40..43=93,120,121,122.
export const expectedAo = [{ index: 40, value: -203 / 170 }, { index: 41, value: 377 / 170 }, { index: 42, value: 986 / 170 }, { index: 43, value: 1624 / 170 }];
// Независимая конструкция OHLC по целевому AO: решено линейное уравнение SMA5−SMA34.
// Она не вызывает production-функции и не служит эталоном подтверждения событий.
export function fromAoTargets(targets: number[], flat = 34): SmcInput {
    const medians = Array<number>(flat).fill(100);
    for (const target of targets) {
        const last4 = medians.slice(-4).reduce((s, x) => s + x, 0), last33 = medians.slice(-33).reduce((s, x) => s + x, 0);
        medians.push((target - last4 / 5 + last33 / 34) / (1 / 5 - 1 / 34));
    }
    return fixture(medians.map(m => [m, m + 1, m - 1, m]));
}
export function fromAcTargets(targets: number[]): SmcInput {
    const aos = Array<number>(38).fill(0), generated: number[] = [];
    for (const target of targets) {
        const next = (target + aos.slice(-4).reduce((s, x) => s + x, 0) / 5) / (1 - 1 / 5);
        aos.push(next);
        generated.push(next);
    }
    return fromAoTargets(generated, 38);
}
