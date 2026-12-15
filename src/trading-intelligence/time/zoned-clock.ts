import { killZoneResourceLimits } from './kill-zone-limits';
/** Гражданские даты не являются биржевыми периодами. Все публичные timestamps — UTC seconds. */
export type AmbiguousTimePolicy = 'reject' | 'earlier' | 'later';
export type MissingTimePolicy = 'reject' | 'skip';
export interface CivilTime {
    year: number;
    month: number;
    day: number;
    hour: number;
    minute: number;
    second: number;
}
export function civilUnix(p: CivilTime): number {
    const d = new Date(0);
    d.setUTCFullYear(p.year, p.month - 1, p.day);
    d.setUTCHours(p.hour, p.minute, p.second, 0);
    return d.getTime() / 1000;
}
function parseCalendarDate(day: string, min = 2, max = 9998): CivilTime {
    if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day))
        throw new RangeError('Invalid local date');
    const [year, month, date] = day.split('-').map(Number), p = { year, month, day: date, hour: 0, minute: 0, second: 0 }, d = new Date(civilUnix(p) * 1000);
    if (year < min || year > max || d.getUTCFullYear() !== year || d.getUTCMonth() + 1 !== month || d.getUTCDate() !== date)
        throw new RangeError('Invalid supported local date');
    return p;
}
export function parseCivilDate(day: string): CivilTime { return parseCalendarDate(day); }
export function dateText(p: Pick<CivilTime, 'year' | 'month' | 'day'>): string { return `${String(p.year).padStart(4, '0')}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`; }
export function shiftCivilDate(day: string, n: number): string {
    if (!Number.isSafeInteger(n))
        throw new RangeError('Civil shift must be an integer');
    const p = parseCivilDate(day), d = new Date(civilUnix(p) * 1000);
    d.setUTCDate(d.getUTCDate() + n);
    const out = dateText({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() });
    parseCivilDate(out);
    return out;
}
export function civilWeekday(day: string): number { return new Date(civilUnix(parseCivilDate(day)) * 1000).getUTCDay(); }
export function clockMinutes(value: string): number {
    if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value))
        throw new RangeError('Expected HH:mm');
    const [h, m] = value.split(':').map(Number);
    return h * 60 + m;
}
export class ZonedClock {
    readonly timeZone: string;
    private formatter: Intl.DateTimeFormat;
    constructor(zone: string) {
        if (typeof zone !== 'string' || !(zone === 'UTC' || /^[A-Za-z_]+\/[A-Za-z0-9_+./-]+$/.test(zone)))
            throw new RangeError('Expected IANA timezone');
        this.formatter = new Intl.DateTimeFormat('en-GB-u-ca-gregory-nu-latn', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
        this.timeZone = this.formatter.resolvedOptions().timeZone;
    }
    private partsCache = new Map<number, Readonly<CivilTime>>();
    private boundaryCache = new Map<string, {
        valid: readonly number[];
        projected: readonly number[];
    }>();
    private rawParts(unix: number): Readonly<CivilTime> {
        const scaled = unix * 1000, rounded = Math.round(scaled), ms = Number.isSafeInteger(rounded) && rounded / 1000 === unix ? rounded : new Date(scaled).getTime();
        if (!Number.isFinite(ms))
            throw new RangeError('Invalid instant');
        const key = Math.floor(ms / 1000), cached = this.partsCache.get(key);
        if (cached)
            return cached;
        const out: any = {};
        for (const e of this.formatter.formatToParts(new Date(key * 1000)))
            switch (e.type) {
                case 'year':
                case 'month':
                case 'day':
                case 'hour':
                case 'minute':
                case 'second': out[e.type] = Number(e.value);
            }
        if (this.partsCache.size >= killZoneResourceLimits.partsCache)
            this.partsCache.delete(this.partsCache.keys().next().value!);
        const frozen = Object.freeze(out);
        this.partsCache.set(key, frozen);
        return frozen;
    }
    parts(unix: number): CivilTime { return { ...this.rawParts(unix) }; }
    day(unix: number): string { const out = dateText(this.rawParts(unix)); parseCivilDate(out); return out; }
    inspectBoundary(day: string, clock: string): {
        valid: readonly number[];
        projected: readonly number[];
    } {
        const key = day + '/' + clock, cached = this.boundaryCache.get(key);
        if (cached)
            return cached;
        const p = parseCalendarDate(day, 1, 9999), minute = clockMinutes(clock), wanted = { ...p, hour: Math.floor(minute / 60), minute: minute % 60 }, naive = civilUnix(wanted), offsets = new Set<number>();
        // Тот же набор17 точных probes, что в08d2; переиспользуем только проверенные instants.
        for (let h = -48; h <= 48; h += 6) {
            const t = naive + h * 3600, offset = civilUnix(this.rawParts(t) as CivilTime) - t;
            if (Math.abs(offset) > 86400)
                throw new RangeError('Unsupported IANA offset magnitude');
            offsets.add(offset);
        }
        const projected = [...offsets].map(offset => naive - offset).sort((a, b) => a - b);
        const valid = projected.filter(t => { const actual = this.rawParts(t); return actual.year === wanted.year && actual.month === wanted.month && actual.day === wanted.day && actual.hour === wanted.hour && actual.minute === wanted.minute && actual.second === wanted.second; });
        const result = Object.freeze({ valid: Object.freeze(valid), projected: Object.freeze(projected) });
        if (this.boundaryCache.size >= killZoneResourceLimits.boundaryCache)
            this.boundaryCache.delete(this.boundaryCache.keys().next().value!);
        this.boundaryCache.set(key, result);
        return result;
    }
    resolve(day: string, clock: string, ambiguous: AmbiguousTimePolicy = 'reject', missing: MissingTimePolicy = 'reject'): number | undefined {
        if (!['reject', 'earlier', 'later'].includes(ambiguous) || !['reject', 'skip'].includes(missing))
            throw new RangeError('Invalid DST policy');
        parseCivilDate(day);
        const candidates = this.inspectBoundary(day, clock).valid;
        if (!candidates.length) {
            if (missing === 'skip')
                return undefined;
            throw new RangeError(`Nonexistent local time: ${day} ${clock} ${this.timeZone}`);
        }
        if (candidates.length > 1 && ambiguous === 'reject')
            throw new RangeError(`Ambiguous local time: ${day} ${clock} ${this.timeZone}`);
        return ambiguous === 'later' ? candidates.at(-1)! : candidates[0];
    }
}
