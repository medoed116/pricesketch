import { expect, test } from 'bun:test';
import { createRequestPool } from '../src/data/request-pool';
import { createPaneMarketController, createPaneMarketSource } from '../src/data/pane-market';
import type { PaneMarket, PaneMarketState, PaneSnapshot } from '../src/data/pane-market';
import type { MarketPage } from '../src/data/market';

function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
// Attach a non-blocking rejection handler before triggering cancellation.
// Bun's rejects matcher may wait for settlement before returning to the caller.
const outcome = <T>(promise: Promise<T>) => promise.then(
  value => ({ ok: true as const, value }),
  error => ({ ok: false as const, error }),
);
const tick = () => new Promise<void>(resolve => setTimeout(resolve, 0));
const a: PaneMarket = { ticker: 'IRUS.P', timeframe: '1h' };
const b: PaneMarket = { ticker: 'SBER', timeframe: '5m' };
const page: MarketPage = { dataVersion: 7, updatedAt: '2026-01-01T00:00:00Z', pages: 1, minuteGridVersion: 2,
  candles: [{ time: 1, open: 100, high: 102, low: 99, close: 101, volume: 10 }] };
const snapshot = (market: PaneMarket, overrides: Partial<PaneSnapshot> = {}): PaneSnapshot => ({
  ...market, dataVersion: 7, updatedAt: page.updatedAt, candles: page.candles, ...overrides,
});

test('shared request survives cancellation of one subscriber', async () => {
  const gate = deferred<number>(); let calls = 0; let network!: AbortSignal;
  const pool = createRequestPool<string, number>((_, signal) => { calls++; network = signal; return gate.promise; });
  const first = new AbortController(), second = new AbortController();
  const p = pool.request('x', first.signal), q = pool.request('x', second.signal);
  const cancelled = outcome(p);
  await tick();
  first.abort();
  expect(await cancelled).toEqual({ ok: false, error: first.signal.reason });
  expect(calls).toBe(1); expect(network.aborted).toBe(false);
  gate.resolve(42); expect(await q).toBe(42); expect(pool.pending()).toBe(0);
});
test('last subscriber cancellation aborts transport; late result cannot remove replacement', async () => {
  const first = deferred<number>(), second = deferred<number>(); let calls = 0; let network!: AbortSignal;
  const pool = createRequestPool<string, number>((_, signal) => {
    if (++calls === 1) { network = signal; return first.promise; }
    return second.promise;
  });
  const controller = new AbortController();
  const p = pool.request('x', controller.signal); const cancelled = outcome(p);
  await tick(); controller.abort();
  expect(await cancelled).toEqual({ ok: false, error: controller.signal.reason });
  expect(network.aborted).toBe(true); expect(pool.pending()).toBe(0);
  const q = pool.request('x'); await tick(); first.resolve(1); await tick();
  expect(pool.pending()).toBe(1); second.resolve(2); expect(await q).toBe(2);
});
test('already aborted subscriber never starts a transport', async () => {
  let calls = 0;
  const pool = createRequestPool<string, number>(async () => ++calls);
  const controller = new AbortController();
  controller.abort(new Error('cancelled before request'));
  expect(await outcome(pool.request('x', controller.signal))).toEqual({ ok: false, error: controller.signal.reason });
  expect(calls).toBe(0); expect(pool.pending()).toBe(0);
});
test('transport timeout rejects even when source ignores abort; retry works', async () => {
  let calls = 0;
  const pool = createRequestPool<string, number>(() => ++calls === 1 ? new Promise(() => {}) : Promise.resolve(2), 20);
  await expect(pool.request('x')).rejects.toThrow('Истекло время ожидания');
  expect(pool.pending()).toBe(0); expect(await pool.request('x')).toBe(2);
});
test('source shares manifest and equal market pages, not different markets; no stale response cache', async () => {
  let manifests = 0, pages = 0;
  const load = createPaneMarketSource({
    version: async () => { manifests++; return 7; },
    page: async () => { pages++; return page; },
  });
  const signal = new AbortController().signal;
  const [x,y,z] = await Promise.all([load(a,signal),load(a,signal),load(b,signal)]);
  expect(manifests).toBe(1); expect(pages).toBe(2);
  expect(x).toBe(y); expect(z.ticker).toBe('SBER');
  expect(Object.isFrozen(x.candles[0])).toBe(true);
  await load(a,signal); expect(manifests).toBe(2); expect(pages).toBe(3);
});
test('source rejects mismatched version and minute grid', async () => {
  const signal = new AbortController().signal;
  for (const invalid of [{ ...page, dataVersion: 6 }, { ...page, minuteGridVersion: 1 }]) {
    const load = createPaneMarketSource({ version: async () => 7, page: async () => invalid });
    await expect(load(b,signal)).rejects.toThrow('Версия данных изменилась');
  }
});
test('rapid market switch ignores late response even when transport ignores abort', async () => {
  const old = deferred<PaneSnapshot>(), next = deferred<PaneSnapshot>();
  const states: PaneMarketState[] = [];
  const control = createPaneMarketController(m => m.ticker === a.ticker ? old.promise : next.promise, s => states.push(s));
  const p = control.select(a); await tick(); const q = control.select(b); await tick();
  next.resolve(snapshot(b)); await q; old.resolve(snapshot(a)); await p;
  expect(control.state()).toMatchObject({phase:'ready',market:b,snapshot:snapshot(b)});
  expect(states.filter(s => s.phase === 'ready').length).toBe(1);
});
test('refresh keeps same-market data on error and rejects older snapshots; new market clears it', async () => {
  let calls = 0;
  const control = createPaneMarketController(async m => {
    calls++;
    if(calls === 2) throw Error('offline');
    if(calls === 3) return snapshot(m,{dataVersion:6});
    if(calls === 4) return snapshot(m,{updatedAt:'2025-01-01T00:00:00Z'});
    return snapshot(m);
  }, () => {});
  await control.select(a);
  const first = control.refresh(); expect(control.refresh()).toBe(first); await first;
  expect(control.state()).toMatchObject({phase:'error',snapshot:snapshot(a),error:'offline'});
  await control.refresh(); expect(control.state()).toMatchObject({phase:'error',snapshot:snapshot(a)});
  await control.refresh(); expect(control.state()).toMatchObject({phase:'error',snapshot:snapshot(a)});
  const p=control.select(b);
  expect(control.state()).toMatchObject({phase:'loading',market:b,snapshot:undefined});
  await p; expect(control.state()).toMatchObject({phase:'ready',market:b});
});
test('dispose ignores late completion and future selections', async () => {
  const gate = deferred<PaneSnapshot>(); let calls = 0, published = 0; let signal!: AbortSignal;
  const control = createPaneMarketController((_,s) => { calls++; signal=s; return gate.promise; }, () => published++);
  const p = control.select(a); await tick(); control.dispose(); control.dispose();
  expect(signal.aborted).toBe(true);
  gate.resolve(snapshot(a)); await p; await control.select(b); await control.refresh();
  expect(calls).toBe(1); expect(published).toBe(1); expect(control.state()).toEqual({phase:'idle'});
});

const makePage = (times: number[], stamp: string, count = 3, version = 7): MarketPage => ({
  ...page, dataVersion: version, updatedAt: stamp, pages: count,
  candles: times.map(time => ({ ...page.candles[0], time })),
});
const stamp1 = '2026-01-01T00:00:00Z', stamp2 = '2026-01-01T00:01:00Z';

test('history prepends unique candles; refreshed tail retains history and replaces overlap', async () => {
  let latest = false; const requests: (number | 'tail')[] = [];
  const load = createPaneMarketSource({ version: async () => 7, page: async (_, __, ___, ____, index) => {
    requests.push(index);
    if (index === 'tail') return makePage([5,6], stamp2);
    if (index === 1) return makePage([1,2,3], latest ? stamp2 : stamp1);
    return makePage([3,4,5], stamp1);
  }});
  const c = createPaneMarketController(load, () => {});
  await c.select(a); await c.loadEarlier();
  const first = c.state(); if (first.phase === 'idle') throw Error('idle');
  expect(first.snapshot?.candles.map(x=>x.time)).toEqual([1,2,3,4,5]);
  latest = true; await c.refresh();
  const next = c.state(); if (next.phase === 'idle') throw Error('idle');
  expect(next.snapshot?.candles.map(x=>x.time)).toEqual([1,2,3,4,5,6]);
  expect(next.snapshot?.nextPage).toBe(1);
  expect(requests).toEqual([0,1,'tail']);
  expect(Object.isFrozen(next.snapshot?.candles)).toBe(true);
});
test('tail gap falls back to page zero; new data version never joins old candles', async () => {
  let version = 7, changed = false; const requests: (number | 'tail')[] = [];
  const load = createPaneMarketSource({version: async()=>version,page:async (_,__,v,____,index)=>{
    requests.push(index);
    if(v===8)return makePage([30,31],stamp2,1,8);
    return index==='tail'?makePage([20,21],stamp2):changed?makePage([18,19,20,21],stamp2):makePage([1,2,3],stamp1);
  }});
  const c=createPaneMarketController(load,()=>{});
  await c.select(a);changed=true;await c.refresh();
  let state=c.state(); if(state.phase==='idle')throw Error('idle');
  expect(state.snapshot?.candles.map(x=>x.time)).toEqual([18,19,20,21]);
  version=8;await c.refresh();state=c.state();if(state.phase==='idle')throw Error('idle');
  expect(state.snapshot?.candles.map(x=>x.time)).toEqual([30,31]);
  expect(requests).toEqual([0,'tail',0,0]);
});
test('history publication mismatch preserves current data and can recover with refresh',async()=>{
  let fresh=false;
  const load=createPaneMarketSource({version:async()=>7,page:async(_,__,___,____,index)=>{
    if(index===1)return makePage([1,2,3],stamp2);
    if(index==='tail')return makePage([4,5,6],stamp2);
    return makePage([3,4,5],fresh?stamp2:stamp1);
  }});
  const c=createPaneMarketController(load,()=>{});
  await c.select(a);await c.loadEarlier();
  let state=c.state();if(state.phase==='idle')throw Error('idle');
  expect(state.phase).toBe('error');expect(state.snapshot?.candles.map(x=>x.time)).toEqual([3,4,5]);
  fresh=true;await c.refresh();await c.loadEarlier();state=c.state();if(state.phase==='idle')throw Error('idle');
  expect(state.phase).toBe('ready');expect(state.snapshot?.candles.map(x=>x.time)).toEqual([1,2,3,4,5,6]);
});
test('closing during earlier-page load cancels transport and ignores late page',async()=>{
  const gate=deferred<MarketPage>();let signal!:AbortSignal;
  const load=createPaneMarketSource({version:async()=>7,page:async(_,__,___,s,index)=>{
    if(index===1){signal=s;return gate.promise}
    return makePage([3,4,5],stamp1);
  }});
  const c=createPaneMarketController(load,()=>{});
  await c.select(a);const pending=c.loadEarlier();await tick();c.dispose();
  expect(signal.aborted).toBe(true);gate.resolve(makePage([1,2],stamp1));await pending;
  expect(c.state()).toEqual({phase:'idle'});
});

test('external timeout cancels pending refresh, retains candle history and ignores late response', async () => {
  const gate = deferred<PaneSnapshot>(); let calls = 0; let network!: AbortSignal;
  const control = createPaneMarketController((m,s) => {
    if (++calls === 2) { network = s; return gate.promise; }
    return Promise.resolve(snapshot(m));
  }, () => {});
  await control.select(a);
  const timeout = new AbortController();
  const pending = control.refresh(timeout.signal, true);
  await tick();
  timeout.abort(new Error('timeout'));
  await pending;
  expect(network.aborted).toBe(true);
  expect(control.state()).toMatchObject({phase:'error',snapshot:snapshot(a),error:'timeout'});
  await control.refresh();
  gate.resolve(snapshot(a,{updatedAt:'2026-01-02T00:00:00Z'}));await tick();
  expect(control.state()).toMatchObject({phase:'ready',snapshot:snapshot(a)});
});
test('pause stops history load and retains last confirmed snapshot', async () => {
  const gate=deferred<PaneSnapshot>();let calls=0;let network!:AbortSignal;
  const first=snapshot(a,{pages:2,nextPage:1});
  const control=createPaneMarketController((m,s)=>{
    if(++calls===2){network=s;return gate.promise}
    return Promise.resolve(first);
  },()=>{});
  await control.select(a);const pending=control.loadEarlier();await tick();
  control.pause();await pending;
  expect(network.aborted).toBe(true);
  expect(control.state()).toMatchObject({phase:'ready',snapshot:first});
  gate.resolve(snapshot(a));await tick();
  expect(control.state()).toMatchObject({phase:'ready',snapshot:first});
});
test('fresh tail requests do not share a transport with ordinary cache requests', async () => {
  const requests: string[] = [];
  const load=createPaneMarketSource({version:async()=>7,page:async(_,__,___,____,index,cache)=>{
    requests.push(index+':'+cache);return page;
  }});
  const signal=new AbortController().signal;
  const initial=await load(a,signal);
  await Promise.all([load(a,signal,initial,'refresh',true),load(a,signal,initial,'refresh',true),
    load(a,signal,initial,'refresh',false)]);
  expect(requests.sort()).toEqual(['0:no-cache','tail:no-cache','tail:no-store']);
});
