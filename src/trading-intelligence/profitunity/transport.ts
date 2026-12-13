import { profitunity, profitunityFamilies, profitunityParameters } from './engine';
import type { ProfitunityFamily, ProfitunityOptions, ProfitunityObservation, ProfitunitySignal } from './engine';
import { validateInput } from '../smc/contracts';
import type { SmcInput } from '../smc/contracts';
export const profitunityLimits = { bars: 5000, signals: 12000, estimatedBytes: 4 * 1024 * 1024, timeoutMs: 15000 } as const;
export interface ProfitunityJob {
    family: ProfitunityFamily;
    options: ProfitunityOptions;
    observations: boolean;
}
export interface ProfitunityRequest {
    requestId: number;
    input: SmcInput;
    jobs: ProfitunityJob[];
}
export interface ProfitunityEntry {
    family: ProfitunityFamily;
    signals: ProfitunitySignal[];
    observations: ProfitunityObservation[];
    processedBars: number;
}
export type ProfitunityResponse = {
    requestId: number;
    ok: true;
    entries: ProfitunityEntry[];
} | {
    requestId: number;
    ok: false;
    error: string;
};
export function preflightProfitunity(input: SmcInput, jobs: ProfitunityJob[]) {
    if (!input || !Array.isArray(input.bars) || input.bars.length > profitunityLimits.bars)
        throw new RangeError(`Profitunity: лимит ${profitunityLimits.bars} свечей; уменьшите историю`);
    validateInput(input);
    if (!Array.isArray(jobs) || jobs.length > profitunityFamilies.length || new Set(jobs.map(j => j?.family)).size !== jobs.length)
        throw new RangeError('Invalid Profitunity jobs');
    if ([input.symbol, input.timeframe, input.version].some(v => v.length > 4096))
        throw new RangeError('Profitunity metadata too long');
    for (const j of jobs) {
        if (!j || !profitunityFamilies.includes(j.family) || typeof j.observations !== 'boolean')
            throw new RangeError('Invalid Profitunity job');
        profitunityParameters({ ...j.options, features: [j.family] }, input.tickSize);
    }
}
function checkResultBudget(root: unknown) {
    const seen = new WeakSet<object>();
    let bytes = 0;
    const walk = (value: unknown): void => {
        if (bytes > profitunityLimits.estimatedBytes)
            throw new RangeError('Profitunity: превышен бюджет результата; уменьшите историю или число семейств');
        if (typeof value === 'string')
            bytes += value.length * 3 + 16;
        else if (value && typeof value === 'object' && !seen.has(value)) {
            seen.add(value);
            bytes += 32;
            for (const key of Object.keys(value)) {
                bytes += 16 + key.length * 3;
                walk((value as Record<string, unknown>)[key]);
            }
        }
        else
            bytes += 8;
    };
    walk(root);
    if (bytes > profitunityLimits.estimatedBytes)
        throw new RangeError('Profitunity: превышен бюджет результата');
}
export function calculateProfitunity(request: ProfitunityRequest): ProfitunityResponse {
    const requestId = Number.isSafeInteger(request?.requestId) ? request.requestId : -1;
    try {
        if (requestId < 0)
            throw new RangeError('Invalid Profitunity envelope');
        preflightProfitunity(request.input, request.jobs);
        const entries: ProfitunityEntry[] = [];
        let signals = 0;
        for (const job of request.jobs) {
            const r = profitunity(request.input, { ...job.options, features: [job.family] });
            signals += r.signals.length;
            if (signals > profitunityLimits.signals)
                throw new RangeError('Profitunity: превышен лимит сигналов');
            entries.push({ family: job.family, signals: r.signals, observations: job.observations ? r.observations : [], processedBars: r.processedBars });
            checkResultBudget(entries);
        }
        return { requestId, ok: true, entries };
    }
    catch (error) {
        return { requestId, ok: false, error: String(error) };
    }
}
