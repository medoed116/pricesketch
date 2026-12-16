import type { SmcBar } from './contracts';
export interface SmcShape {
    time: number;
    end?: number;
    level?: boolean;
    low: number;
    high: number;
    text: string;
    active: boolean;
}
export function projectSmcShapes(adapter: string, result: any, bars: readonly Pick<SmcBar, 'time' | 'close'>[], tailOffset = 2): SmcShape[] {
    const time = (index: number) => bars[index]?.time;
    const point = (index: number, price: number, text: string, active = true): SmcShape => ({ time: time(index), low: price, high: price, text, active });
    const latest = new Map<string, string>();
    for (const e of (adapter === 'pivots' ? result : adapter === 'structure' ? result.events : []))
        if (e.status !== 'preliminary')
            latest.set(e.kind, e.id);
    if (adapter === 'pivots')
        return Array.from(result as Iterable<any>, (p: any) => ({ time: p.time, low: p.price, high: p.price, text: (p.kind === 'high' ? 'SH' : 'SL') + (p.status === 'preliminary' ? ' ?' : ''), active: p.status === 'preliminary' || p.id === latest.get(p.kind) }));
    if (adapter === 'structure')
        return result.events.map((e: any) => point(e.index, e.price, e.kind, e.id === latest.get(e.kind)));
    if (adapter === 'displacement')
        return [...(result.atr.length ? [point(bars.length - tailOffset, bars.at(-tailOffset)!.close, 'ATR ' + result.atr.at(-1).value.toFixed(2))] : []), ...result.impulses.map((e: any) => point(e.index, bars[e.index]?.close, `${e.direction === 'bullish' ? '↑' : '↓'} Displacement · ATR ${e.baselineAtr.toFixed(2)}`, e.index === bars.length - tailOffset))];
    if (adapter === 'liquidity')
        return [...result.zones.flatMap((z: any) => z.geometries.map((g: any, i: number) => { const e = z.history.at(-1), active = i === z.geometries.length - 1 && !['broken', 'invalidated', 'expired'].includes(e.state); return { level: true, time: time(g.index), end: z.geometries[i + 1] ? time(z.geometries[i + 1].index) : active ? undefined : time(e.index), low: g.low, high: g.high, text: `${z.side} · ${g.classification}`, active }; })), ...result.events.filter((e: any) => e.kind === 'sweep').map((e: any) => { const z = result.zones.find((z: any) => z.id === e.zoneId), g = z.geometries.find((g: any) => g.id === e.geometryId); return point(e.index, e.side === 'BSL' ? g.high : g.low, `${e.side} sweep`, false); })];
    const zones = adapter === 'fvg' ? result : adapter === 'dealing-range' ? result.ranges : result.zones;
    return zones.map((z: any) => {
        const h = (z.transitions ?? z.history).at(-1), index = z.index ?? z.createdIndex ?? z.confirmationIndex;
        const shape = { end: !['filled', 'invalidated', 'expired', 'superseded', 'broken', 'broken-up', 'broken-down'].includes(h.state ?? h.kind) ? undefined : time(h.index), time: adapter === 'fvg' ? z.createdAt : adapter === 'order-block' && z.kind === 'order-block' ? time(z.source.index) : time(index), low: z.low, high: z.high, text: (adapter === 'order-block' ? (z.kind === 'breaker' ? 'Breaker' : 'OB') : adapter.toUpperCase()) + (z.direction === 'bullish' ? ' ↑' : z.direction === 'bearish' ? ' ↓' : ''), active: !['filled', 'invalidated', 'expired', 'superseded', 'broken', 'broken-up', 'broken-down'].includes(h.state ?? h.kind) };
        return shape;
    }).flatMap((s: SmcShape, i: number) => adapter === 'dealing-range' ? [{ ...s, high: zones[i].eq, text: 'Discount' }, { ...s, low: zones[i].eq, text: 'Premium' }, { ...s, low: zones[i].eq, high: zones[i].eq, level: true, text: 'EQ' }, { ...s, low: zones[i].ote.low, high: zones[i].ote.high, text: 'OTE' }] : [s]);
}
