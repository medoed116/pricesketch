import type { SmcInput } from '../../../src/trading-intelligence/smc/contracts';
import type { KillZoneProfile } from '../../../src/trading-intelligence/time/kill-zone-profiles';
export const utc = (s: string) => Date.parse(s) / 1000;
/** UTC-векторы заданы вручную, не вычисляются production timezone adapter. */
export const clocks = [
    ['America/New_York', '2026-01-15', '08:30', '2026-01-15T13:30:00Z'],
    ['America/New_York', '2026-07-15', '08:30', '2026-07-15T12:30:00Z'],
    ['America/New_York', '2026-03-08', '01:59', '2026-03-08T06:59:00Z'],
    ['America/New_York', '2026-03-08', '03:00', '2026-03-08T07:00:00Z'],
    ['America/New_York', '2026-03-20', '08:30', '2026-03-20T12:30:00Z'],
    ['Europe/London', '2026-03-20', '08:30', '2026-03-20T08:30:00Z'],
    ['Europe/London', '2026-04-01', '08:30', '2026-04-01T07:30:00Z'],
    ['America/New_York', '2026-10-28', '08:30', '2026-10-28T12:30:00Z'],
    ['Europe/London', '2026-10-28', '08:30', '2026-10-28T08:30:00Z'],
    ['America/New_York', '2026-11-01', '02:00', '2026-11-01T07:00:00Z'],
    ['Asia/Kolkata', '2026-01-15', '08:30', '2026-01-15T03:00:00Z'],
    ['Australia/Lord_Howe', '2026-07-15', '08:30', '2026-07-14T22:00:00Z'],
    ['Australia/Lord_Howe', '2026-01-15', '08:30', '2026-01-14T21:30:00Z'],
    ['Europe/Moscow', '2026-07-15', '15:30', '2026-07-15T12:30:00Z'],
] as const;
export const custom = (windows: KillZoneProfile['windows'] = [{ id: 'am', label: 'Custom AM', start: '08:30', end: '09:30' }]): KillZoneProfile => ({ id: 'custom-test', version: '1', provenance: 'custom', timeZone: 'America/New_York', windows });
export function input(rows: readonly (readonly [
    string,
    string
])[]): SmcInput { return { symbol: 'TEST', timeframe: 'explicit', version: 'v1', tickSize: .1, asOf: utc('2026-12-31T23:59:59Z'), bars: rows.map(([time, closeTime]) => ({ time: utc(time), closeTime: utc(closeTime), availableAt: utc(closeTime), closed: true, open: 10, high: 12, low: 9, close: 11, volume: 1 })) }; }
export const boundaryBars = [
    ['2026-01-15T13:00:00Z', '2026-01-15T13:30:00Z'], // конец ровно на старте: вне
    ['2026-01-15T13:30:00Z', '2026-01-15T14:00:00Z'], // целиком внутри
    ['2026-01-15T14:00:00Z', '2026-01-15T15:00:00Z'], // crossing, не точные OHLC окна
    ['2026-01-15T15:00:00Z', '2026-01-15T16:00:00Z'], // вне
] as const;
