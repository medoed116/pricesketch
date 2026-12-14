import { adapters, checkPayload, contextFor } from './adapters';
import type { Adapter } from './adapters';
import { validateInput } from '../smc/contracts';
import {preflightChartInputLimits,chartHistoryCapacity} from './chart-capacity';
import { type WorkerCapacityProfile } from './capacity';
import { validateShapes, shapeUtf8Bytes, chartMessageUtf8Bytes } from './chart-protocol';
import type { ChartRequest, ChartResponse } from './chart-protocol';
/** Отдельный визуальный транспорт; прежний bounded dispatcher не изменяется. */
export function createChartDispatcher(profile: WorkerCapacityProfile = 'production') {
    let engine: any, adapter: Adapter | undefined, id = '', epoch = 0, last = 0, count = 0, asOf = 0, context: unknown, disposed = false;
    const clear = () => { engine = undefined; context = undefined; adapter = undefined; id = ''; };
    return { close() { clear(); disposed = true; }, dispatch(r: ChartRequest): ChartResponse {
            const header = { protocol: 'smc-chart-v1' as const, adapter: r?.adapter ?? 'fvg', engineId: r?.engineId ?? '', epoch: r?.epoch ?? 0, requestId: r?.requestId ?? 0 };
            try {
                if (!r || typeof r !== 'object' || Array.isArray(r) || disposed || r.protocol !== 'smc-chart-v1' || !Object.hasOwn(adapters, r.adapter) || typeof r.engineId !== 'string' || !r.engineId.trim() || !Number.isSafeInteger(r.requestId) || r.requestId <= last || !Number.isSafeInteger(r.epoch) || r.epoch < 1)
                    throw new Error('PROTOCOL: chart request');
                const c = r.command;
                if (!c || typeof c !== 'object' || Array.isArray(c) || !['init', 'reset', 'append', 'advance', 'updateOpen', 'updateSnapshot', 'resync', 'dispose'].includes(c.kind))
                    throw new Error('PROTOCOL: chart command');
                const fresh = c.kind === 'init' || c.kind === 'reset';
                if (adapter && adapter !== r.adapter || (fresh ? r.epoch <= epoch || id && id !== r.engineId : r.epoch !== epoch || id !== r.engineId || !engine))
                    throw new Error('PROTOCOL: chart identity');
                preflightChartInputLimits(r.adapter, c, profile);
                const start = performance.now();
                if (fresh) {
                    validateInput(c.input);
                    const nextContext = contextFor(r.adapter, c.input, c);
                    const next = adapters[r.adapter].create(c.input, c);
                    engine = next;
                    context = nextContext;
                    adapter = r.adapter;
                    id = r.engineId;
                    epoch = r.epoch;
                    count = c.input.bars.length;
                    asOf = c.input.asOf;
                }
                else if (c.kind === 'dispose') {
                    last = r.requestId;
                    clear();
                    disposed = true;
                    return { ...header, ok: true, payload: null };
                }
                else if (c.kind === 'append') {
                    if (count + c.bars.length > chartHistoryCapacity(r.adapter, profile))
                        throw new Error('LIMIT: chart history');
                    engine.append(c.bars, c.asOf);
                    count += c.bars.length;
                    asOf = c.asOf;
                }
                else if (c.kind === 'advance') {
                    engine.advance(c.asOf);
                    asOf = c.asOf;
                }
                else if (c.kind === 'updateOpen') {
                    engine.updateOpen(c.index, c.bar, c.asOf);
                    asOf = c.asOf;
                }
                else if (c.kind === 'updateSnapshot') {
                    engine.updateSnapshot(c.input);
                    count = c.input.bars.length;
                    asOf = c.input.asOf;
                }
                last = r.requestId;
                const calculationMs = performance.now() - start, projectionStart = performance.now(), shapes = engine.chartShapes();
                validateShapes(r.adapter, shapes);
                const utf8JsonBytes = shapeUtf8Bytes(shapes), counts = engine.diagnosticCounts;
                const metrics = { messageUtf8JsonBytes: 0, calculationMs, projectionMs: performance.now() - projectionStart, shapes: shapes.length, utf8JsonBytes, ...(counts ? { counts } : {}) };
                const payload = { kind: 'projection' as const, context, processedBars: engine.processedBars, asOf, shapes, metrics };
                checkPayload(r.adapter, payload);
                const response = { ...header, ok: true as const, payload };
                // Один проход по плоскому payload; длина самого счётчика решается арифметически.
                const previousDurationLength = JSON.stringify(metrics.projectionMs).length;
                let baseBytes = chartMessageUtf8Bytes(response) - 1;
                metrics.projectionMs = performance.now() - projectionStart;
                baseBytes += JSON.stringify(metrics.projectionMs).length - previousDurationLength;
                let bytes = baseBytes + 1;
                while (bytes !== baseBytes + String(bytes).length)
                    bytes = baseBytes + String(bytes).length;
                metrics.messageUtf8JsonBytes = bytes;
                return response;
            }
            catch (e) {
                const message = String(e);
                return { ...header, ok: false, error: { code: /limit|budget/i.test(message) ? 'LIMIT' : /protocol/i.test(message) ? 'PROTOCOL' : 'ENGINE', message } };
            }
        } };
}
