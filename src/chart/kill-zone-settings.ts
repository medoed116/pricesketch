import { normalizeKillZoneProfile, researchNewYorkProfile } from '../trading-intelligence/time/kill-zone-profiles';
import type { KillZoneProfile } from '../trading-intelligence/time/kill-zone-profiles';
import { killZoneProjectionLimits } from '../trading-intelligence/time/kill-zone-projection';
export const killZoneSettingsKey = 'pricesketch.smc.kill-zones';
export interface KillZoneSettings {
    version: 1;
    enabled: boolean;
    profile: KillZoneProfile;
    disabledWindows: string[];
    colors: Record<string, string>;
    boxes: boolean;
    labels: boolean;
    current: boolean;
    opacity: number;
    lines: 'hidden' | 'inside' | 'extend';
    extensionMinutes: number;
    lineWidth: number;
    dashed: boolean;
    labelSize: number;
    historyDepth: number;
}
export function defaultKillZoneSettings(): KillZoneSettings {
    return { version: 1, enabled: false, profile: researchNewYorkProfile(), disabledWindows: [], colors: { asian: '#a89aba', 'london-open': '#b0a7b8', 'new-york-am': '#93a9ba', 'london-close': '#9d9eb0' }, boxes: true, labels: true, current: true, opacity: .10, lines: 'inside', extensionMinutes: 30, lineWidth: 1, dashed: true, labelSize: 10, historyDepth: 500 };
}
export function normalizeKillZoneSettings(value: KillZoneSettings): KillZoneSettings {
    if (!value || value.version !== 1)
        throw new Error('Invalid Kill Zones settings version');
    const profile = normalizeKillZoneProfile(value.profile);
    const range = (n: number, lo: number, hi: number, integer = false) => { if (!Number.isFinite(n) || n < lo || n > hi || integer && !Number.isInteger(n))
        throw new Error(`Значение должно быть от ${lo} до ${hi}`); return n; };
    for (const k of ['enabled', 'boxes', 'labels', 'current', 'dashed'] as const)
        if (typeof value[k] !== 'boolean')
            throw new Error('Invalid display flag');
    if (!['hidden', 'inside', 'extend'].includes(value.lines))
        throw new Error('Invalid lines');
    if (!Array.isArray(value.disabledWindows) || value.disabledWindows.length > profile.windows.length || value.disabledWindows.some(id => typeof id !== 'string' || !profile.windows.some(w => w.id === id)) || new Set(value.disabledWindows).size !== value.disabledWindows.length)
        throw new Error('Invalid enabled windows');
    if (!value.colors || typeof value.colors !== 'object' || Array.isArray(value.colors))
        throw new Error('Invalid colors');
    const colors: Record<string, string> = Object.create(null);
    for (const w of profile.windows) {
        const c = value.colors[w.id] ?? '#a89aba';
        if (!/^#[0-9a-f]{6}$/i.test(c))
            throw new Error('Invalid color');
        colors[w.id] = c;
    }
    return { version: 1, enabled: value.enabled, profile, disabledWindows: [...value.disabledWindows], colors, boxes: value.boxes, labels: value.labels, current: value.current,
        opacity: range(value.opacity, 0, 1), lines: value.lines, extensionMinutes: range(value.extensionMinutes, 0, 1440, true), lineWidth: range(value.lineWidth, .5, 3), dashed: value.dashed,
        labelSize: range(value.labelSize, 8, 16, true), historyDepth: range(value.historyDepth, 1, killZoneProjectionLimits.productionBars, true) };
}
export function readKillZoneSettings(storage: Pick<Storage, 'getItem'> = localStorage) {
    try {
        const value = storage.getItem(killZoneSettingsKey);
        if (value)
            return normalizeKillZoneSettings(JSON.parse(value));
    }
    catch { /* Повреждённые настройки не включают индикатор молча. */ }
    return defaultKillZoneSettings();
}
