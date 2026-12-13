import { expect, test } from 'bun:test';
import { ElderHtfCache } from '../src/ui/elder-htf-cache';
const bars = [{ time: 1, open: 10, high: 11, low: 9, close: 10, volume: 1 }];
test('HTF refresh immediately withdraws old data; failure stays unavailable and recovery is explicit', () => {
    const cache = new ElderHtfCache();
    cache.setVersion(3);
    const first = cache.begin('SBER/1h/D');
    expect(cache.complete(first, 3, bars, 100)).toBe(true);
    expect(cache.read(first.key, 3)?.receivedAt).toBe(100);
    const refresh = cache.begin(first.key);
    expect(cache.read(first.key, 3)).toBeUndefined();
    cache.fail(refresh);
    expect(cache.read(first.key, 3)).toBeUndefined();
    const recovered = cache.begin(first.key);
    expect(cache.complete(recovered, 3, bars, 150)).toBe(true);
    expect(cache.read(first.key, 3)?.receivedAt).toBe(150);
});
test('HTF ticker/LTF/HTF keys cannot borrow another context', () => {
    const cache = new ElderHtfCache();
    cache.setVersion(3);
    const ticket = cache.begin('SBER/1h/D');
    cache.complete(ticket, 3, bars, 100);
    for (const key of ['IRUS/1h/D', 'SBER/15m/D', 'SBER/1h/W'])
        expect(cache.read(key, 3)).toBeUndefined();
    expect(cache.read(ticket.key, 3)?.candles).toEqual(bars);
});
test('Version changes reject all old tickets and contexts, including same OHLC', () => {
    const cache = new ElderHtfCache();
    cache.setVersion(3);
    const old = cache.begin('SBER/1h/D');
    cache.complete(old, 3, bars, 100);
    cache.setVersion(4);
    expect(cache.read(old.key, 3)).toBeUndefined();
    expect(cache.read(old.key, 4)).toBeUndefined();
    expect(cache.complete(old, 3, bars, 200)).toBe(false);
    const next = cache.begin(old.key);
    expect(cache.complete(next, 3, bars, 200)).toBe(false);
    expect(cache.read(old.key, 4)).toBeUndefined();
    const valid = cache.begin(old.key);
    expect(cache.complete(valid, 4, bars, 300)).toBe(true);
    expect(cache.read(old.key, 3)).toBeUndefined();
});
test('Late success/failure/cancellation cannot mutate a newer successful load', () => {
    const cache = new ElderHtfCache();
    cache.setVersion(3);
    const a = cache.begin('SBER/1h/D'), b = cache.begin(a.key);
    expect(cache.complete(b, 3, bars, 200)).toBe(true);
    expect(cache.complete(a, 3, bars, 100)).toBe(false);
    cache.fail(a);
    expect(cache.read(a.key, 3)?.receivedAt).toBe(200);
    cache.invalidateAll();
    expect(cache.read(a.key, 3)).toBeUndefined();
    expect(cache.complete(b, 3, bars, 201)).toBe(false);
});
test('Unknown source version and invalid receipt time never publish a ready context', () => {
    const cache = new ElderHtfCache(), unknown = cache.begin('SBER/1h/D');
    expect(cache.complete(unknown, 3, bars, 100)).toBe(false);
    expect(cache.read(unknown.key, undefined)).toBeUndefined();
    cache.setVersion(3);
    const invalid = cache.begin(unknown.key);
    expect(cache.complete(invalid, 3, bars, NaN)).toBe(false);
    expect(cache.read(unknown.key, 3)).toBeUndefined();
});
