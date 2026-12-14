import { ZonedClock, clockMinutes } from './zoned-clock';
import type { AmbiguousTimePolicy, MissingTimePolicy } from './zoned-clock';
export interface KillZoneWindow {
    id: string;
    label: string;
    start: string;
    end: string;
    weekdays?: readonly number[];
}
export interface KillZoneProfile {
    id: string;
    version: string;
    provenance: 'custom' | 'project-experimental';
    timeZone: string;
    timeRulesVersion?: string;
    ambiguous?: AmbiguousTimePolicy;
    nonexistent?: MissingTimePolicy;
    windows: readonly KillZoneWindow[];
}
export interface NormalizedKillZoneProfile extends Omit<KillZoneProfile, 'windows' | 'ambiguous' | 'nonexistent' | 'timeRulesVersion'> {
    timeRulesVersion: string;
    ambiguous: AmbiguousTimePolicy;
    nonexistent: MissingTimePolicy;
    windows: (Omit<KillZoneWindow, 'weekdays'> & {
        weekdays: number[];
    })[];
}
const dense = (a: unknown): a is any[] => {
    if (!Array.isArray(a))
        return false;
    for (let i = 0; i < a.length; i++)
        if (!Object.hasOwn(a, i))
            return false;
    return true;
};
const text = (s: unknown, max: number) => {
    if (typeof s !== 'string' || !s.trim() || s.length > max)
        throw new RangeError('Invalid profile text');
    return s;
};
export function normalizeKillZoneProfile(p: KillZoneProfile): NormalizedKillZoneProfile {
    if (!p || typeof p !== 'object' || Array.isArray(p) || !['custom', 'project-experimental'].includes(p.provenance) || !Array.isArray(p.windows) || !p.windows.length || p.windows.length > 64 || !dense(p.windows))
        throw new RangeError('Invalid Kill Zones profile');
    if (Object.keys(p).some(k => !['id', 'version', 'provenance', 'timeZone', 'timeRulesVersion', 'ambiguous', 'nonexistent', 'windows'].includes(k)))
        throw new RangeError('Unknown profile option');
    const ambiguous = p.ambiguous ?? 'reject', nonexistent = p.nonexistent ?? 'reject';
    if (!['reject', 'earlier', 'later'].includes(ambiguous) || !['reject', 'skip'].includes(nonexistent))
        throw new RangeError('Invalid DST policies');
    const ids = new Set<string>();
    const windows = p.windows.map(w => {
        if (!w || typeof w !== 'object' || Array.isArray(w))
            throw new RangeError('Invalid window');
        if (Object.keys(w).some(k => !['id', 'label', 'start', 'end', 'weekdays'].includes(k)))
            throw new RangeError('Unknown window option');
        const id = text(w.id, 80);
        if (ids.has(id))
            throw new RangeError('Duplicate window ID');
        ids.add(id);
        if (clockMinutes(w.start) === clockMinutes(w.end))
            throw new RangeError('Zero/full-day window is not supported');
        const days = w.weekdays ?? [0, 1, 2, 3, 4, 5, 6];
        if (!Array.isArray(days) || !days.length || days.length > 7 || !dense(days) || days.some(d => !Number.isInteger(d) || d < 0 || d > 6) || new Set(days).size !== days.length)
            throw new RangeError('Invalid weekdays');
        return { id, label: text(w.label, 120), start: w.start, end: w.end, weekdays: [...days].sort((a, b) => a - b) };
    });
    return { id: text(p.id, 80), version: text(p.version, 80), provenance: p.provenance, timeZone: new ZonedClock(p.timeZone).timeZone, timeRulesVersion: text(p.timeRulesVersion ?? 'runtime-iana-unpinned', 160), ambiguous, nonexistent, windows };
}
/** Не копия ICT/LuxAlgo: NY wall-clock вариация чисел LuxAlgo2023 с иной DST-семантикой. */
export function researchNewYorkProfile(): KillZoneProfile { return { id: 'pricesketch-ny-clock-research', version: '1', provenance: 'project-experimental', timeZone: 'America/New_York', nonexistent: 'skip', windows: [{ id: 'asian', label: 'Asian research', start: '20:00', end: '00:00' }, { id: 'london-open', label: 'London research', start: '02:00', end: '05:00' }, { id: 'new-york-am', label: 'New York AM research', start: '07:00', end: '09:00' }, { id: 'london-close', label: 'London Close research', start: '10:00', end: '12:00' }] }; }
/** Канонический JSON, отдельно от существующей SMC identity(). */
export function canonicalTimeContext(value: unknown): string {
    const stack = new Set<object>();
    const encode = (v: any): string => {
        if (v === null || typeof v === 'string' || typeof v === 'boolean' || typeof v === 'number' && Number.isFinite(v))
            return JSON.stringify(v);
        if (!v || typeof v !== 'object' || ![Object.prototype, null, Array.prototype].includes(Object.getPrototypeOf(v)) || stack.has(v))
            throw new RangeError('Invalid canonical time context');
        stack.add(v);
        let out: string;
        if (Array.isArray(v)) {
            if (!dense(v))
                throw new RangeError('Sparse context');
            out = '[' + v.map(encode).join(',') + ']';
        }
        else
            out = '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + encode(v[k])).join(',') + '}';
        stack.delete(v);
        return out;
    };
    return encode(value);
}
