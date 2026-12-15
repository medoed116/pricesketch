import type { SmcInput } from '../smc/contracts';
import type { KillZoneProfile } from './kill-zone-profiles';
import { preflightKillZoneProjection, killZoneProjectionContext, validateKillZoneProjection } from './kill-zone-projection';
import type { KillZoneProjection } from './kill-zone-projection';
export interface KillZoneRequest {
    protocol: 'kill-zone-chart-v1';
    requestId: number;
    input: SmcInput;
    profile: KillZoneProfile;
}
export type KillZoneResponse = {
    protocol: 'kill-zone-chart-v1';
    requestId: number;
    ok: true;
    payload: KillZoneProjection;
    calculationMs: number;
} | {
    protocol: 'kill-zone-chart-v1';
    requestId: number;
    ok: false;
    error: string;
};
export interface KillZonePort {
    postMessage(value: KillZoneRequest): void;
    terminate(): void;
    addEventListener(type: string, listener: EventListener): void;
    removeEventListener(type: string, listener: EventListener): void;
}
export class KillZoneWorkerClient {
    private seq = 0;
    private dead = false;
    private pending?: {
        id: number;
        context: string;
        count: number;
        asOf: number;
        timer: ReturnType<typeof setTimeout>;
        resolve: (value: KillZoneProjection) => void;
        reject: (error: Error) => void;
    };
    calculationMs = 0;
    applyMs = 0;
    constructor(private port: KillZonePort, private timeoutMs = 15000) {
        if (!Number.isFinite(timeoutMs) || timeoutMs <= 0)
            throw new Error('Invalid timeout');
        port.addEventListener('message', this.message);
        port.addEventListener('error', this.error);
        port.addEventListener('messageerror', this.error);
    }
    get diagnostics() { return { pending: !!this.pending, timer: !!this.pending, disposed: this.dead }; }
    private error: EventListener = () => this.stop('Kill Zones Worker transport error');
    private message: EventListener = event => {
        if (this.dead)
            return;
        const p = this.pending, r = (event as MessageEvent).data;
        try {
            if (!p || !r || typeof r !== 'object' || r.protocol !== 'kill-zone-chart-v1' || r.requestId !== p.id || typeof r.ok !== 'boolean')
                throw new Error('Invalid/stale Kill Zones response');
            if (!r.ok) {
                if (Object.keys(r).length !== 4 || typeof r.error !== 'string' || r.error.length > 1024 || Object.hasOwn(r, 'payload'))
                    throw new Error('Invalid Worker error');
                throw new Error(r.error);
            }
            if (Object.keys(r).length !== 5 || Object.hasOwn(r, 'error') || !Number.isFinite(r.calculationMs) || r.calculationMs < 0)
                throw new Error('Invalid Worker payload');
            const start = performance.now();
            validateKillZoneProjection(r.payload, p.context, p.asOf, p.count);
            this.applyMs = performance.now() - start;
            this.calculationMs = r.calculationMs;
            clearTimeout(p.timer);
            this.pending = undefined;
            // Владение detached payload переходит renderer; клиент не хранит вторую копию.
            p.resolve(r.payload);
        }
        catch (e) {
            this.stop(String(e));
        }
    };
    async request(input: SmcInput, profile: KillZoneProfile): Promise<KillZoneProjection> {
        if (this.dead)
            throw new Error('Kill Zones Worker disposed');
        if (this.pending)
            throw new Error('Kill Zones Worker backpressure');
        // Отказ параметров не меняет sequence/pending и не отправляет сообщение.
        const normalized = preflightKillZoneProjection(input, profile), context = killZoneProjectionContext(input, normalized), id = this.seq + 1;
        return new Promise((resolve, reject) => {
            this.seq = id;
            this.pending = { id, context, count: input.bars.length, asOf: input.asOf, resolve, reject, timer: setTimeout(() => this.stop('Kill Zones Worker timeout'), this.timeoutMs) };
            try {
                this.port.postMessage({ protocol: 'kill-zone-chart-v1', requestId: id, input, profile: normalized });
            }
            catch (e) {
                this.stop(String(e));
            }
        });
    }
    private stop(reason: string) {
        if (this.dead)
            return;
        this.dead = true;
        const p = this.pending;
        this.pending = undefined;
        if (p) {
            clearTimeout(p.timer);
            p.reject(new Error(reason));
        }
        this.port.removeEventListener('message', this.message);
        this.port.removeEventListener('error', this.error);
        this.port.removeEventListener('messageerror', this.error);
        this.port.terminate();
    }
    terminate() { this.stop('Kill Zones Worker cancelled'); }
}
export function createKillZoneWorker() { return new KillZoneWorkerClient(new Worker(new URL('./kill-zone.worker.ts', import.meta.url), { type: 'module' })); }
/** Latest-wins без очереди; выключение/смена контекста инвалидируют даже уже доставленный Promise. */
export class KillZoneTask {
    private generation = 0;
    private worker?: KillZoneWorkerClient;
    constructor(private create = createKillZoneWorker) { }
    cancel() { this.generation++; this.worker?.terminate(); this.worker = undefined; }
    async run(input: SmcInput, profile: KillZoneProfile, publish: (result: KillZoneProjection) => void, fail: (error: unknown) => void) {
        this.cancel();
        const generation = this.generation;
        let worker: KillZoneWorkerClient | undefined;
        try {
            worker = this.worker = this.create();
            const result = await worker.request(input, profile);
            if (generation === this.generation)
                publish(result);
        }
        catch (e) {
            if (generation === this.generation)
                fail(e);
        }
        finally {
            worker?.terminate();
            if (this.worker === worker)
                this.worker = undefined;
        }
    }
}
