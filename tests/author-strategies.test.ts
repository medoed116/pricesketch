import { expect, test } from 'bun:test';
import { forceIndex, elderImpulse, elderSignal, elderHistory } from '../src/chart/elder-signals';
import { project, detect,advance } from '../src/harmonic/patterns';
import { wolfeGeometry, wolfeLine, findWolfeWaves, wolfeDefaults, multiLevelPivots } from '../src/chart/wolfe-waves';
import { FalseBreakoutStrategy } from '../src/chart/breakout-strategy';
import { LevelEngine } from '../src/chart/level-engine';
import { smcChartInput } from '../src/chart/smc-view';
import type { MoexCandle } from '../src/data/moex';
const bar = (time: number, close: number): MoexCandle => ({ time, open: close, high: close, low: close, close, volume: 10 });
test('FI ручной эталон: raw20,-30,40; EMA2 seed=-5; next25; period13 warmup', () => {
    const b = [100, 102, 99, 103].map((c, i) => bar(i, c));
    expect(forceIndex(b, 2)).toEqual([{ time: 2, value: -5 }, { time: 3, value: 25 }]);
    expect(forceIndex(b, 13)).toEqual([]);
    expect(() => forceIndex(b, 0)).toThrow();
    expect(forceIndex(b.map(b => ({ ...b, close: -b.close })), 2).map(p => p.value)).toEqual([5, -25]);
});
test('Impulse: flat blue; rising/falling accelerating series symmetric; every prefix', () => {
    const b = Array.from({ length: 70 }, (_, i) => bar(i, 100 + i * i));
    expect(elderImpulse(b).at(-1)?.impulse).toBe('green');
    expect(elderImpulse(b.map(b => ({ ...b, close: -b.close }))).at(-1)?.impulse).toBe('red');
    expect(elderImpulse(b.map(b => ({ ...b, close: 100 }))).every(p => p.impulse === 'blue')).toBe(true);
    for (let n = 1; n <= b.length; n++)
        expect(elderImpulse(b.slice(0, n))).toEqual(elderImpulse(b).filter(p => p.time < n));
});
test('Elder real HTF: absent/open/delayed/future state cannot replace known past; packet and prefix', () => {
    const l = Array.from({ length: 261 }, (_, i) => ({ ...bar(i * 60, 100 + i * .1), high: 101 + i * .1, low: 99 + i * .1 }));
    const h = Array.from({ length: 54 }, (_, i) => bar(i * 300, 100 + i * i * .1));
    const now = 1e6, ltf = smcChartInput(l, 'S', '1m', .1, 0, now), htf = smcChartInput(h, 'S', '5m', .1, 0, now);
    expect(elderHistory(l, 'force', 30, false).ready).toBe(false);
    expect(elderHistory(l, 'force', 30, false, { ltf, htf }).ready).toBe(true);
    const delayed = { ...htf, bars: htf.bars.map(b => ({ ...b, availableAt: now + 1 })) };
    expect(elderHistory(l, 'force', 30, false, { ltf, htf: delayed }).ready).toBe(false);
    const future = { ...htf, bars: htf.bars.map(b => ({ ...b, time: b.time + 1e5, closeTime: b.closeTime + 1e5 })) };
    expect(elderHistory(l, 'force', 30, false, { ltf, htf: future }).ready).toBe(false);
    const full = elderHistory(l, 'force', 1000, false, { ltf, htf });
    for (let n = 36; n <= l.length; n++) {
        const candles = l.slice(0, n);
        const low = smcChartInput(candles, 'S', '1m', .1, 0, now);
        const result = elderHistory(candles, 'force', 1000, false, { ltf: low, htf });
        expect(result.events.map(e => ({ time: e.candleTime, status: e.status }))).toEqual(full.events.filter(e => e.index < n - 1).map(e => ({ time: e.candleTime, status: e.status })));
    }
    const mutated = l.map(b => ({ ...b }));
    mutated.at(-1)!.close = 1e5;
    expect(elderSignal(mutated, 'force', false, { ltf, htf })).toEqual(elderSignal(l, 'force', false, { ltf, htf }));
});
const points = (prices: number[], sign = 1) => prices.map((p, i) => ({ price: sign * p, time: i * 10, confirmedAt: i * 10 + 3, high: (i % 2 === 1) === (sign === 1) }));
test('Harmonic independent numeric PRZ: Cypher XC, AB=CD and Shark separate OX anchor', () => {
    for (const sign of [1, -1]) {
        const c = project(points([0, 100, 50, 130], sign), 'Cypher', .01, 2, 0)!;
        expect(c).toBeDefined();
        expect(c.d).toBeCloseTo(sign * 27.82, 9);
        const a = project(points([0, 100, 50, 80], sign), 'AB=CD', .01, 2, 0)!;
        expect(a.d).toBe(sign * 30);
        expect(a.tp1).toBe(sign * 49.1);
        expect(a.tp2).toBe(sign * 60.9);
        const s = project(points([0, 100, 50, 110], sign), 'Shark', .01, 2, 0)!;
        expect(s.d).toBeCloseTo(sign * 11.4, 9);
        const extended = project(points([0, 100, 50, 110], sign), 'Shark', .01, 2, 0, 1, 'CD', 1.13)!;
        expect(extended.d).toBe(sign * -13);
        expect(s.high - s.low).toBeLessThan(.011);
    }
});
test('Deep Crab requires third AB=CD confluence; invalid inputs never emit', () => {
    // XA100, AB88.6, BC=.5AB; D=-61.8. CD117.5 ≈1.27AB within explicit .06 tolerance.
    expect(project(points([0, 100, 11.4, 55.7]), 'Deep Crab', .01, 2, .06)).toBeDefined();
    expect(project(points([0, 100, 11.4, 30]), 'Deep Crab', .01, 2, 0)).toBeUndefined();
    expect(project(points([0, 100, 50, 130]), 'Cypher', Infinity, 2)).toBeUndefined();
    expect(project(points([0, 100, 50, 130]), 'Cypher', .01, 2, -1)).toBeUndefined();
});
test('Harmonic: no entry before C confirmation; mutable last bar excluded', () => {
    const anchors = [140, 100, 200, 138.2, 178.37];
    const b = Array.from({ length: 41 }, (_, i) => { const leg = Math.min(3, Math.floor(i / 10)); return bar(i, anchors[leg] + (anchors[leg + 1] - anchors[leg]) * (i - leg * 10) / 10); });
    const cfg = { minDepth: 2, maxDepth: 2, step: 1, tolerance: .04, bufferTicks: 1, basis: 'CD' as const };
    const hidden = [...b, bar(41, 121.4), bar(42, 150), bar(43, 160), bar(44, 160)];
    expect(detect(hidden, .01, cfg, p => p.name === 'Gartley')).toEqual([]);
    const ordinary = [...b, bar(41, 160), bar(42, 150), bar(43, 130), bar(44, 121.4), bar(45, 170), bar(46, 180)];
    const full = detect(ordinary, .01, cfg, p => p.name === 'Gartley');
    expect(full[0]?.touch).toBe(44);
    for (let n = 1; n <= ordinary.length; n++) {
        for (const p of detect(ordinary.slice(0, n), .01, cfg, p => p.name === 'Gartley')) {
            expect(p.availableAt).toBeLessThanOrEqual(ordinary[n - 1].time);
            if (p.touch !== undefined)
                expect(p.touch).toBeGreaterThanOrEqual(p.availableAt);
        }
    }
    const changed = ordinary.map(b => ({ ...b }));
    changed.at(-1)!.low = -1e6;
    changed.at(-1)!.high = 1e6;
    expect(detect(changed, .01, cfg)).toEqual(detect(ordinary, .01, cfg));
});
test('Wolfe manual geometry and mirrors: Sweet Zone [65,90], EPA at11=116.6667; no open pivot', () => {
    const p = [100, 140, 95, 110, 85].map((price, i) => ({ price, index: 1 + i * 2, time: 1 + i * 2, high: i % 2 === 1 })) as Parameters<typeof wolfeGeometry>[0];
    const g = wolfeGeometry(p, 11)!;
    expect(g.low).toBe(65);
    expect(g.high).toBe(90);
    expect(g.inSweetZone).toBe(true);
    expect(g.epa).toBeCloseTo(116.66666667, 7);
    const mirror = p.map(v => ({ ...v, price: -v.price, high: !v.high })) as typeof p;
    expect(wolfeGeometry(mirror, 11)!.epa).toBeCloseTo(-g.epa, 10);
    expect(wolfeLine(p[0], p[3], 11)).toBeCloseTo(g.epa, 10);
    const b = [110, 100, 120, 140, 120, 95, 100, 110, 100, 85, 90, 95, 100].map((p, i) => bar(i, p)), opts = { ...wolfeDefaults, length: 1, minimumRR: .1 };
    const full = findWolfeWaves(b, opts, .01);
    expect(full.length).toBeGreaterThan(0);
    for (let n = 1; n <= b.length; n++)
        for (const f of findWolfeWaves(b.slice(0, n), opts, .01)) {
            expect(f.confirmationIndex).toBe(10);
            expect(f.availableAt).toBe(11);
            if (n === 12)
                expect(f.status).toBe('Forming');
        }
    const changed = b.map(b => ({ ...b }));
    changed.at(-1)!.low = -1e5;
    changed.at(-1)!.high = 1e5;
    expect(findWolfeWaves(changed, opts, .01)).toEqual(full);
    expect(multiLevelPivots(b.slice(0, 11), opts).flat().some(p => p.index === 9)).toBe(false);
});
test('Gerchik false breakout independent BSL/SSL mirror, confirmation and gap boundaries', () => {
    const level = (price: number, side: 'support' | 'resistance') => ({ id: side, price, side, type: side, strengthScore: 1, originDate: 0, confirmedAt: 0, touchesCount: 3, isBroken: false });
    const day = { levels: [level(10, 'resistance'), level(6, 'support')], atr5: 5, atrD1: 5, passedAtrPercent: 10, remainingAtrPoints: 4, atrExhausted: false };
    const b = [bar(1, 9.5), { ...bar(2, 9.9), open: 9.6, high: 10.1, low: 9.4 }, bar(3, 9.8)];
    const s = FalseBreakoutStrategy(b, 1, day, .1)[0];
    expect(s.direction).toBe('SHORT');
    expect(s.entryPrice).toBe(9.9);
    expect(s.stopLoss).toBeCloseTo(10.2);
    expect(s.takeProfit).toBe(6);
    expect(s.valid).toBe(true);
    expect(FalseBreakoutStrategy(b, 1, day, .2)).toEqual([]);
    expect(FalseBreakoutStrategy(b, 2, day, .1)).toEqual([]);
    expect(FalseBreakoutStrategy(b.map((v, i) => i === 1 ? { ...v, open: 10.2 } : v), 1, day, .1)).toEqual([]);
    expect(FalseBreakoutStrategy(b, 1, { ...day, levels: day.levels.map(l => ({ ...l, confirmedAt: 2 })) }, .1)).toEqual([]);
    const mirror = b.map(v => ({ ...v, open: -v.open, high: -v.low, low: -v.high, close: -v.close }));
    const m = FalseBreakoutStrategy(mirror, 1, { ...day, levels: day.levels.map(l => ({ ...l, price: -l.price, side: l.side === 'support' ? 'resistance' as const : 'support' as const })) }, .1)[0];
    expect(m.direction).toBe('LONG');
    expect(m.entryPrice).toBe(-s.entryPrice);
    expect(m.stopLoss).toBeCloseTo(-s.stopLoss);
});
test('Level snapshots are detached; future daily candles never change past levels', () => {
    const b = Array.from({ length: 20 }, (_, i) => ({ ...bar(i * 86400, 10), high: 11, low: 9 }));
    const e = new LevelEngine(b, .1), early = e.snapshot(17 * 86400, 10), same = new LevelEngine(b.slice(0, 18), .1).snapshot(17 * 86400, 10);
    expect(early).toEqual(same);
    early.levels[0].price = 1000;
    expect(e.snapshot(17 * 86400, 10)).toEqual(same);
});
test('Старые четыре модели: независимые точечные D и SL за X; Butterfly не заполняет промежуток проекций', () => {
    const examples = [['Gartley', [100, 200, 138.2, 178.37], 121.4], ['Bat', [0, 100, 54, 89.88], 11.4], ['Butterfly', [0, 100, 21.4, 85.852], -27.2], ['Crab', [0, 100, 40, 91], -61.8], ['Deep Crab', [0, 100, 11.4, 50.722], -61.8]] as const;
    for (const [name, prices, d] of examples)
        for (const sign of [1, -1]) {
            const p = project(points([...prices], sign), name, .0001, 2, 0)!;
            expect(p).toBeDefined();
            expect(p.d).toBeCloseTo(sign * d, 8);
        }
    const p = project(points([100, 200, 138.2, 178.37]), 'Gartley', .01, 2, 0, 1, 'AD', .886, 'origin')!;
    expect(p.sl).toBe(99.99);
    expect(p.tp1).toBeCloseTo(151.43, 2);
});
test('Force Index13: ручной SMA seed130, recurrence150; period1 без прогрева',()=>{
 const data=Array.from({length:15},(_,i)=>bar(i,100+i*i));
 expect(forceIndex(data,13)).toEqual([{time:13,value:130},{time:14,value:150}]);
 expect(forceIndex(data.slice(0,2),1)).toEqual([{time:1,value:10}]);
});

test('Подтверждённое касание PRZ не исчезает при последующем нарушении C',()=>{
 const p=project(points([0,100,50,68]),'AB=CD',.01,2,.04,1,'AD')!;
 advance(p,bar(40,p.d));expect(p.status).toBe('in_prz');
 const wide={...bar(41,67.5),low:50,high:68.2};
 expect(advance(p,wide)).toBe(true);expect(p.status).toBe('invalidated');
 expect(p.touch).toBe(40);expect(p.endedAt).toBe(41);
});
