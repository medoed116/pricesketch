import type { Adapter } from './adapters';
import { adapterLimits, checkPayload } from './adapters';
import type { WorkerCommand } from './protocol';
import type { SmcShape } from '../smc/chart-projection';
export type { SmcShape };
export type ChartCommand<A extends Adapter = Adapter> = WorkerCommand<A>;
export interface ChartRequest<A extends Adapter = Adapter> {
    protocol: 'smc-chart-v1';
    adapter: A;
    engineId: string;
    epoch: number;
    requestId: number;
    command: ChartCommand<A>;
}
export interface ChartMetrics {
    calculationMs: number;
    projectionMs: number;
    shapes: number;
    utf8JsonBytes: number;
    messageUtf8JsonBytes: number;
    counts?: Record<string, number>;
}
export interface ChartPayload {
    kind: 'projection';
    context: unknown;
    processedBars: number;
    asOf: number;
    shapes: SmcShape[];
    metrics: ChartMetrics;
}
export type ChartResponse = Omit<ChartRequest, 'command'> & ({
    ok: true;
    payload: ChartPayload | null;
} | {
    ok: false;
    error: {
        code: 'LIMIT' | 'PROTOCOL' | 'ENGINE';
        message: string;
    };
});
const required = ['time', 'low', 'high', 'text', 'active'], optional = ['end', 'level'];
/** Только плоская геометрия. Никаких произвольных nested values/registry из Worker. */
export function validateShapes(adapter: Adapter, value: unknown): asserts value is SmcShape[] {
    if (!Array.isArray(value) || value.length > adapterLimits[adapter].payloadItems)
        throw new Error('LIMIT: chart shapes');
    checkPayload(adapter, value);
    for (let i = 0; i < value.length; i++) {
        const s = value[i];
        if (!Object.hasOwn(value, i) || !s || typeof s !== 'object' || Array.isArray(s) || required.some(k => !Object.hasOwn(s, k)) || Object.keys(s).some(k => !required.includes(k) && !optional.includes(k)) || ![s.time, s.low, s.high].every(Number.isFinite) || s.low > s.high || typeof s.text !== 'string' || typeof s.active !== 'boolean' || s.end !== undefined && !Number.isFinite(s.end) || s.level !== undefined && typeof s.level !== 'boolean')
            throw new Error('PROTOCOL: chart shape');
    }
}
/** Размер JSON-эквивалента только плоской геометрии; транспорт остаётся structured clone. */
export function shapeUtf8Bytes(shapes: readonly SmcShape[]): number {
    const encoder = new TextEncoder();
    let bytes = 2;
    for (let i = 0; i < shapes.length; i++)
        bytes += (i ? 1 : 0) + encoder.encode(JSON.stringify(shapes[i])).byteLength;
    return bytes;
}
/** JSON-эквивалент envelope+context+форм, без монолитной строки; не физический размер structured clone. */
export function chartMessageUtf8Bytes(value: unknown): number {
    const encoder = new TextEncoder(), stack = new Set<object>();
    const scalar = (v: unknown) => encoder.encode(JSON.stringify(v) ?? 'null').byteLength;
    const size = (v: any): number => {
        if (!v || typeof v !== 'object')
            return scalar(v);
        if (stack.has(v))
            throw new Error('PROTOCOL: cyclic chart message');
        stack.add(v);
        let n = 2;
        if (Array.isArray(v)) {
            for (let i = 0; i < v.length; i++)
                n += (i ? 1 : 0) + size(v[i]);
        }
        else {
            let first = true;
            for (const k of Object.keys(v)) {
                if (v[k] === undefined)
                    continue;
                n += (first ? 0 : 1) + scalar(k) + 1 + size(v[k]);
                first = false;
            }
        }
        stack.delete(v);
        return n;
    };
    return size(value);
}
