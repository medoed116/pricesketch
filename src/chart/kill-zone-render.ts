import type { KillZoneProjection } from '../trading-intelligence/time/kill-zone-projection';
import type { KillZoneSettings } from './kill-zone-settings';
/** Интерполяция времени в логические позиции реального ряда; без изменения данных графика. */
export function sessionLogicalTime(bars: readonly {
    time: number;
}[], time: number): number | null {
    if (bars.length < 2 || !Number.isFinite(time))
        return null;
    let lo = 0, hi = bars.length;
    while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (bars[mid].time < time)
            lo = mid + 1;
        else
            hi = mid;
    }
    if (lo < bars.length && bars[lo].time === time)
        return lo;
    const right = Math.max(1, Math.min(bars.length - 1, lo)), left = right - 1;
    const width = bars[right].time - bars[left].time;
    return width > 0 ? left + (time - bars[left].time) / width : null;
}
/** Опираемся на реальные chart coordinates, даже если другие series расширили timeline. */
export function sessionTimeCoordinate(bars: readonly {
    time: number;
}[], time: number, coordinate: (time: number) => number | null): number | null {
    const logical = sessionLogicalTime(bars, time);
    if (logical === null)
        return null;
    const left = Math.max(0, Math.min(bars.length - 2, Math.floor(logical))), right = left + 1;
    const a = coordinate(bars[left].time), b = coordinate(bars[right].time);
    return a === null || b === null ? null : a + (b - a) * (logical - left);
}
export function drawKillZones(g: CanvasRenderingContext2D, width: number, height: number, result: KillZoneProjection, config: KillZoneSettings, x: (time: number) => number | null, y: (price: number) => number | null) {
    const labels = new Set<string>();
    g.save();
    g.beginPath();
    g.rect(0, 0, width, height);
    g.clip();
    for (const b of result.boxes) {
        if (b.high === null || b.low === null || b.status === 'current' && !config.current)
            continue;
        const start = x(b.start), end = x(b.end), top = y(b.high), bottom = y(b.low);
        const lineEnd = config.lines === 'extend' ? x(b.end + config.extensionMinutes * 60) : end;
        if (start === null || end === null || top === null || bottom === null || Math.max(end, lineEnd ?? end) < 0 || start > width || Math.max(top, bottom) < 0 || Math.min(top, bottom) > height)
            continue;
        const left = Math.max(0, start), right = Math.min(width, end), high = Math.min(top, bottom), low = Math.max(top, bottom), color = config.colors[b.windowId] ?? '#a89aba';
        g.save();
        g.strokeStyle = color;
        g.fillStyle = color;
        g.lineWidth = config.lineWidth;
        if (config.boxes && end >= 0) {
            g.globalAlpha = config.opacity;
            g.fillRect(left, high, Math.max(0, right - left), Math.max(1, low - high));
            g.globalAlpha = Math.min(.4, config.opacity * 2);
            g.strokeRect(left, high, Math.max(0, right - left), Math.max(1, low - high));
        }
        if (config.lines !== 'hidden') {
            const extension = lineEnd;
            g.globalAlpha = .65;
            g.setLineDash(config.dashed ? [4, 4] : []);
            g.beginPath();
            g.moveTo(left, high);
            g.lineTo(Math.min(width, extension ?? end), high);
            g.moveTo(left, low);
            g.lineTo(Math.min(width, extension ?? end), low);
            g.stroke();
        }
        if (config.labels && end >= 0) {
            g.font = `${config.labelSize}px system-ui`;
            const text = b.label + (b.range === 'partial' ? ' ≈' : '') + (b.status === 'current' ? ' …' : ''), textWidth = Math.min(width - 4, g.measureText(text).width), tx = Math.max(2, Math.min(left + 3, width - textWidth - 2)), ty = Math.max(config.labelSize + 2, high - 4);
            const cells: string[] = [];
            for (let row = Math.floor((ty - config.labelSize - 2) / 16); row <= Math.floor((ty + 2) / 16); row++)
                for (let column = Math.floor(tx / 32); column <= Math.floor((tx + textWidth) / 32); column++)
                    cells.push(`${row}/${column}`);
            if (!cells.some(cell => labels.has(cell))) {
                cells.forEach(cell => labels.add(cell));
                g.globalAlpha = .85;
                g.fillText(text, tx, ty, Math.max(1, width - tx - 2));
            }
        }
        g.restore();
    }
    g.restore();
}
