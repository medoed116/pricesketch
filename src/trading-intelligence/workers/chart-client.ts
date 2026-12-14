import { adapters, contextFor, sameContext, checkPayload } from './adapters';
import type { Adapter } from './adapters';
import type { ChartCommand, ChartMetrics, SmcShape } from './chart-protocol';
import { validateShapes } from './chart-protocol';
import {preflightChartInputLimits,chartHistoryCapacity} from './chart-capacity';
import { type WorkerCapacityProfile } from './capacity';
import { validateInput } from '../smc/contracts';
export interface ChartPort {
    postMessage(value: unknown): void;
    terminate(): void;
    addEventListener(type: string, listener: EventListener): void;
    removeEventListener(type: string, listener: EventListener): void;
}
type State = 'uninitialized' | 'ready' | 'in-flight' | 'faulted' | 'disposed';
/** Один визуальный набор, один pending request. Нет скрытого batch fallback или очереди. */
export class SmcChartWorkerClient<A extends Adapter> {
    private status: State = 'uninitialized';
    private epoch = 0;
    private seq = 0;
    private readonly id = crypto.randomUUID();
    private context: any;
    private result?: SmcShape[];
    private count = 0;
    private asOf = -Infinity;
    private dead = false;
    private pending?: {
        requestId: number;
        epoch: number;
        context: any;
        count: number;
        asOf: number;
        dispose: boolean;
        resolve: () => void;
        reject: (e: Error) => void;
        timer: ReturnType<typeof setTimeout>;
    };
    lastApplyMs = 0;
    lastTransferJsonBytes = 0;
    lastMetrics?: ChartMetrics;
    constructor(private port: ChartPort, readonly adapter: A, private timeoutMs = 15000, private profile: WorkerCapacityProfile = 'production') {
        if (!Object.hasOwn(adapters, adapter) || !Number.isFinite(timeoutMs) || timeoutMs <= 0)
            throw new Error('Invalid chart client options');
        chartHistoryCapacity(adapter, profile);
        for (const type of ['message', 'error', 'messageerror'])
            port.addEventListener(type, type === 'message' ? this.message : this.error);
    }
    get state() { return this.status; }
    get diagnostics() { return { pending: !!this.pending, timer: !!this.pending, consumer: !!this.result, staging: false, sessionMetadata: this.context ? 1 : 0 }; }
    get lastSync() { return { shapes: this.lastMetrics?.shapes ?? 0, utf8JsonBytes: this.lastMetrics?.utf8JsonBytes ?? 0, transferJsonBytes: this.lastTransferJsonBytes }; }
    shapes(): SmcShape[] {
        if (this.status !== 'ready' || !this.result)
            throw new Error('Chart projection not ready');
        return this.result.map(s => ({ ...s }));
    }
    private cleanup() {
        for (const type of ['message', 'error', 'messageerror'])
            this.port.removeEventListener(type, type === 'message' ? this.message : this.error);
        this.port.terminate();
        this.dead = true;
    }
    terminate() {
        if (this.dead)
            return;
        const p = this.pending;
        this.pending = undefined;
        if (p) {
            clearTimeout(p.timer);
            p.reject(new Error('Chart Worker terminated'));
        }
        this.result = undefined;
        this.context = undefined;
        this.lastMetrics = undefined;
        this.status = 'disposed';
        this.cleanup();
    }
    private fail(message: string) {
        const p = this.pending;
        this.pending = undefined;
        if (p) {
            clearTimeout(p.timer);
            p.reject(new Error(message));
        }
        this.result = undefined;
        this.context = undefined;
        this.lastMetrics = undefined;
        this.status = 'faulted';
        if (!this.dead)
            this.cleanup();
    }
    private error: EventListener = () => this.fail('Chart Worker transport error');
    private message: EventListener = (event: Event) => {
        if (this.dead)
            return;
        const r = (event as MessageEvent).data, p = this.pending;
        if (r?.engineId === this.id && Number.isSafeInteger(r.epoch) && r.epoch < this.epoch)
            return;
        if (!p) {
            this.fail('PROTOCOL: unsolicited chart response');
            return;
        }
        try {
            if (!r || typeof r !== 'object' || Array.isArray(r) || Object.keys(r).some(k => !['protocol', 'adapter', 'engineId', 'epoch', 'requestId', 'ok', 'payload', 'error'].includes(k)) || r.protocol !== 'smc-chart-v1' || r.adapter !== this.adapter || r.engineId !== this.id || r.epoch !== p.epoch || r.requestId !== p.requestId || typeof r.ok !== 'boolean')
                throw new Error('PROTOCOL: chart envelope');
            if (!r.ok) {
                if (!r.error || !['LIMIT', 'PROTOCOL', 'ENGINE'].includes(r.error.code) || typeof r.error.message !== 'string' || Object.hasOwn(r, 'payload'))
                    throw new Error('PROTOCOL: chart error');
                throw new Error(r.error.message);
            }
            if (Object.hasOwn(r, 'error') || !Object.hasOwn(r, 'payload'))
                throw new Error('PROTOCOL: chart payload');
            const start = performance.now(), v = r.payload;
            if (p.dispose) {
                if (v !== null)
                    throw new Error('PROTOCOL: chart dispose');
            }
            else {
                checkPayload(this.adapter, v);
                if (!v || Object.keys(v).some(k => !['kind', 'context', 'processedBars', 'asOf', 'shapes', 'metrics'].includes(k)) || v.kind !== 'projection' || !sameContext(this.adapter, p.context, v.context) || !Number.isSafeInteger(v.processedBars) || v.processedBars < 0 || v.processedBars > p.count || v.asOf !== p.asOf)
                    throw new Error('PROTOCOL: chart context/clock');
                validateShapes(this.adapter, v.shapes);
                const m = v.metrics;
                if (!m || Object.keys(m).some(k => !['calculationMs', 'projectionMs', 'utf8JsonBytes', 'messageUtf8JsonBytes', 'shapes', 'counts'].includes(k)) || ![m.calculationMs, m.projectionMs, m.utf8JsonBytes, m.messageUtf8JsonBytes].every(n => Number.isFinite(n) && n >= 0) || m.shapes !== v.shapes.length || !Number.isSafeInteger(m.utf8JsonBytes) || !Number.isSafeInteger(m.messageUtf8JsonBytes) || m.messageUtf8JsonBytes < m.utf8JsonBytes || m.counts !== undefined && (!m.counts || typeof m.counts !== 'object' || Array.isArray(m.counts) || Object.keys(m.counts).length > 8 || Object.values(m.counts).some(n => !Number.isSafeInteger(n) || Number(n) < 0)))
                    throw new Error('PROTOCOL: chart metrics');
            }
            const transferJsonBytes = p.dispose ? 0 : v.metrics.messageUtf8JsonBytes;
            // Публикуем только после полного preflight; payload приходит detached через structured clone.
            this.pending = undefined;
            clearTimeout(p.timer);
            this.lastApplyMs = performance.now() - start;
            this.lastTransferJsonBytes = transferJsonBytes;
            if (p.dispose) {
                this.result = undefined;
                this.context = undefined;
                this.lastMetrics = undefined;
                this.status = 'disposed';
                this.cleanup();
            }
            else {
                this.result = v.shapes;
                this.context = p.context;
                this.count = p.count;
                this.asOf = p.asOf;
                this.lastMetrics = v.metrics;
                this.status = 'ready';
            }
            p.resolve();
        }
        catch (e) {
            this.fail(String(e));
        }
    };
    async request(command: ChartCommand<A>): Promise<void> {
        if (this.dead || this.status === 'faulted' || this.status === 'disposed')
            throw new Error('Chart Worker disposed/faulted; create a new client');
        if (this.pending)
            throw new Error('Chart Worker backpressure');
        if (!command || !['init', 'reset', 'append', 'advance', 'updateOpen', 'updateSnapshot', 'resync', 'dispose'].includes(command.kind))
            throw new Error('Invalid chart command');
        const fresh = command.kind === 'init' || command.kind === 'reset';
        if (!fresh && this.status !== 'ready')
            throw new Error('Chart Worker not initialized');
        // Локальный отказ не изменяет epoch/sequence/state и не отправляется в Worker.
        preflightChartInputLimits(this.adapter, command, this.profile);
        let context = this.context, count = this.count, asOf = this.asOf;
        if (fresh) {
            validateInput(command.input);
            context = contextFor(this.adapter, command.input, command);
            count = command.input.bars.length;
            asOf = command.input.asOf;
        }
        else if (command.kind === 'append') {
            count += command.bars.length;
            asOf = command.asOf;
            if (count > chartHistoryCapacity(this.adapter, this.profile))
                throw new Error('LIMIT: chart history');
        }
        else if (command.kind === 'advance' || command.kind === 'updateOpen')
            asOf = command.asOf;
        else if (command.kind === 'updateSnapshot') {
            validateInput(command.input);
            if (['symbol', 'timeframe', 'version', 'tickSize'].some(k => command.input[k as keyof typeof command.input] !== context[k]))
                throw new Error('Context revision requires reset');
            count = command.input.bars.length;
            asOf = command.input.asOf;
        }
        if (!fresh && asOf < this.asOf)
            throw new Error('Monotonic asOf required');
        context = structuredClone(context);
        const detached = structuredClone(command), epoch = this.epoch + (fresh ? 1 : 0), requestId = this.seq + 1;
        this.epoch = epoch;
        this.seq = requestId;
        this.status = 'in-flight';
        return new Promise<void>((resolve, reject) => {
            const timer = setTimeout(() => this.fail('Chart Worker timeout'), this.timeoutMs);
            this.pending = { requestId, epoch, context, count, asOf, dispose: command.kind === 'dispose', resolve, reject, timer };
            try {
                this.port.postMessage({ protocol: 'smc-chart-v1', adapter: this.adapter, engineId: this.id, epoch, requestId, command: detached });
            }
            catch (e) {
                this.fail(String(e));
            }
        });
    }
}
export function createSmcChartWorkerClient<A extends Adapter>(adapter: A, timeoutMs = 15000) { return new SmcChartWorkerClient(new Worker(new URL('./chart.worker.ts', import.meta.url), { type: 'module' }), adapter, timeoutMs); }
