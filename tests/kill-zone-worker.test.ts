import { test, expect } from 'bun:test';
import { KillZoneWorkerClient, KillZoneTask } from '../src/trading-intelligence/time/kill-zone-worker';
import type { KillZoneRequest } from '../src/trading-intelligence/time/kill-zone-worker';
import { dispatchKillZoneRequest } from '../src/trading-intelligence/time/kill-zone-dispatcher';
import { projectKillZones } from '../src/trading-intelligence/time/kill-zone-projection';
import { input, custom, boundaryBars } from './fixtures/kill-zones/manual';
class Port extends EventTarget {
    count = 0;
    dead = false;
    listeners = 0;
    automatic = true;
    request?: KillZoneRequest;
    mutate = (v: any) => v;
    override addEventListener(t: string, l: EventListener) { super.addEventListener(t, l); this.listeners++; }
    override removeEventListener(t: string, l: EventListener) { super.removeEventListener(t, l); this.listeners--; }
    postMessage(v: KillZoneRequest) { this.count++; this.request = structuredClone(v); if (this.automatic)
        queueMicrotask(() => this.reply()); }
    reply() { if (this.dead)
        return; this.dispatchEvent(new MessageEvent('message', { data: this.mutate(structuredClone(dispatchKillZoneRequest(this.request!))) })); }
    terminate() { this.dead = true; this.request = undefined; }
}
test('Worker actual structured clone: prefixes equal projection, own payload and cleanup', async () => {
    const i = input(boundaryBars), p = custom(), port = new Port(), client = new KillZoneWorkerClient(port);
    for (let n = 0; n <= i.bars.length; n++) {
        const next = { ...i, bars: i.bars.slice(0, n) };
        const r = await client.request(next, p);
        expect(r).toEqual(projectKillZones(next, p));
        if (r.boxes.length)
            r.boxes[0].label = 'external';
    }
    client.terminate();
    expect(port.listeners).toBe(0);
    expect(client.diagnostics).toEqual({ pending: false, timer: false, disposed: true });
});
test('atomic invalid local preflight, recovery, backpressure and cancel', async () => {
    const i = input(boundaryBars), p = custom(), port = new Port(), client = new KillZoneWorkerClient(port);
    await client.request(i, p);
    await expect(client.request(i, { ...p, timeZone: 'Invalid/Zone' })).rejects.toThrow();
    expect(port.count).toBe(1);
    expect(await client.request(i, p)).toEqual(projectKillZones(i, p));
    port.automatic = false;
    const pending = client.request(i, p);
    await expect(client.request(i, p)).rejects.toThrow('backpressure');
    client.terminate();
    await expect(pending).rejects.toThrow('cancelled');
    expect(port.listeners).toBe(0);
});
test('malformed/stale/error responses refuse atomically and release timer/listeners', async () => {
    const i = input(boundaryBars), p = custom();
    for (const mutate of [(r: any) => ({ ...r, requestId: 999 }), (r: any) => ({ ...r, protocol: 'smc-chart-v1' }), (r: any) => ({ ...r, payload: undefined }), (r: any) => ({ ...r, error: 'unexpected' }), (r: any) => ({ ...r, payload: { ...r.payload, contextId: 'stale' } }), (r: any) => ({ ...r, payload: { ...r.payload, boxes: [{ ...r.payload.boxes[0], high: NaN }] } })]) {
        const port = new Port();
        port.mutate = mutate;
        const client = new KillZoneWorkerClient(port);
        await expect(client.request(i, p)).rejects.toThrow();
        expect(port.listeners).toBe(0);
        expect(client.diagnostics.pending).toBe(false);
    }
    expect(dispatchKillZoneRequest(null as any).ok).toBe(false);
});
test('timeout and latest-generation suppress stale completion, disable does not publish', async () => {
    const i = input(boundaryBars), p = custom(), port = new Port();
    port.automatic = false;
    const client = new KillZoneWorkerClient(port, 5);
    await expect(client.request(i, p)).rejects.toThrow('timeout');
    expect(port.listeners).toBe(0);
    const ports: Port[] = [], task = new KillZoneTask(() => { const port = new Port(); port.automatic = false; ports.push(port); return new KillZoneWorkerClient(port); });
    const results: any[] = [], errors: any[] = [];
    const a = task.run({ ...i, symbol: 'OLD' }, p, v => results.push(v), e => errors.push(e)), b = task.run({ ...i, symbol: 'NEW' }, p, v => results.push(v), e => errors.push(e));
    ports[1].reply();
    await Promise.all([a, b]);
    expect(results).toHaveLength(1);
    expect(results[0].contextId).toContain('NEW');
    expect(errors).toHaveLength(0);
    const c = task.run(i, p, v => results.push(v), e => errors.push(e));
    task.cancel();
    ports[2].reply();
    await c;
    expect(results).toHaveLength(1);
    expect(ports.every(p => p.dead && p.listeners === 0)).toBe(true);
});
