import type { EventTime } from '../../../src/trading-intelligence/smc/contracts';
import type { NormalizedKillZoneProfile } from './kill-zone-profiles';
export interface ScheduledKillZone {
    id: string;
    windowId: string;
    anchorDate: string;
    start: number;
    end: number;
    profileId: string;
    profileVersion: string;
    timeZone: string;
}
export interface KillZoneInstance extends ScheduledKillZone {
    firstObserved: EventTime;
}
export interface KillZoneMatch {
    instanceId: string;
    relation: 'contained' | 'crossing';
    overlapStart: number;
    overlapEnd: number;
    ohlcEligible: boolean;
}
export interface KillZoneObservation extends EventTime {
    time: number;
    closeTime: number;
    matches: KillZoneMatch[];
}
export interface KillZoneSkippedWindow {
    windowId: string;
    anchorDate: string;
    reason: 'nonexistent-local-boundary';
}
export interface KillZonesResult {
    schema: 'kill-zones-v1';
    contextId: string;
    profile: NormalizedKillZoneProfile;
    processedBars: number;
    asOf: number;
    exchangeSession: false;
    dataCompleteness: 'unknown';
    instances: KillZoneInstance[];
    observations: KillZoneObservation[];
    skippedWindows: KillZoneSkippedWindow[];
}
