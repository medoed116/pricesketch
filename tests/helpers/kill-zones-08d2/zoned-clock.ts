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
function civilUnix(p: CivilTime): number {
    const d = new Date(0);
    d.setUTCFullYear(p.year, p.month - 1, p.day);
    d.setUTCHours(p.hour, p.minute, p.second, 0);
    return d.getTime() / 1000;
}
export function parseCivilDate(day: string): CivilTime {
    if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day))
        throw new RangeError('Invalid local date');
    const [year, month, date] = day.split('-').map(Number), p = { year, month, day: date, hour: 0, minute: 0, second: 0 }, d = new Date(civilUnix(p) * 1000);
    if (year < 2 || year > 9998 || d.getUTCFullYear() !== year || d.getUTCMonth() + 1 !== month || d.getUTCDate() !== date)
        throw new RangeError('Invalid supported local date');
    return p;
}
export function dateText(p: Pick<CivilTime, 'year' | 'month' | 'day'>): string { return `${String(p.year).padStart(4, '0')}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`; }
export function shiftCivilDate(day: string, n: number): string {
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
    parts(unix: number): CivilTime {
        if (!Number.isFinite(unix) || !Number.isFinite(new Date(unix * 1000).getTime()))
            throw new RangeError('Invalid instant');
        const entries = this.formatter.formatToParts(new Date(unix * 1000)), out: any = {};
        for (const e of entries)
            if (['year', 'month', 'day', 'hour', 'minute', 'second'].includes(e.type))
                out[e.type] = Number(e.value);
        return out;
    }
    day(unix: number): string { const out = dateText(this.parts(unix)); parseCivilDate(out); return out; }
    resolve(day: string, clock: string, ambiguous: AmbiguousTimePolicy = 'reject', missing: MissingTimePolicy = 'reject'): number | undefined {
        if (!['reject', 'earlier', 'later'].includes(ambiguous) || !['reject', 'skip'].includes(missing))
            throw new RangeError('Invalid DST policy');
        const p = parseCivilDate(day), minute = clockMinutes(clock), wanted = { ...p, hour: Math.floor(minute / 60), minute: minute % 60 }, naive = civilUnix(wanted), offsets = new Set<number>();
        // Собираем обе стороны гражданского перехода; каждый кандидат проверяется точно.
        for (let h = -48; h <= 48; h += 6) {
            const t = naive + h * 3600;
            offsets.add(civilUnix(this.parts(t)) - t);
        }
        const candidates = [...offsets].map(offset => naive - offset).filter(t => { const actual = this.parts(t); return (Object.keys(wanted) as (keyof CivilTime)[]).every(k => actual[k] === wanted[k]); }).sort((a, b) => a - b);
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
