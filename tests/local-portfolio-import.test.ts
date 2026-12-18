import { describe, expect, test } from 'bun:test';
import { planLocalPortfolioImport } from '../src/storage/local-portfolio-import';
import { instruments } from '../src/data/instruments';

const example = { schema: 'pricesketch.local-portfolio', version: 1, deposit: 50000,
  defaults: { autoFollow: true, followOffsetBars: 20 }, trades: [{ id: 'demo-1', ticker: 'GLDRUBF', direction: 'long',
    quantity: 2, entryPrice: 1000, entryTime: '2026-01-15T10:30:00+03:00', fee: { brokerPct: 0.1, exchangeRubPerUnit: 2 } }] };

describe('local portfolio import', () => {
  test('uses checked registry values and position engine side fees', () => {
    const plan = planLocalPortfolioImport(example);
    expect(plan.errors).toEqual([]);
    expect(plan.trades[0]?.openedAtTime).toBe(Date.parse('2026-01-15T07:30:00Z') / 1000);
    expect(plan.trades[0]?.spec.tickValue).toBe(instruments.find(x => x.ticker === 'GLDRUBF')?.tickValue);
    expect(plan.trades[0]?.entryFee).toBeGreaterThan(0);
    expect(plan.trades[0]?.autoFollow).toBe(true);
    expect(plan.trades[0]?.followOffsetBars).toBe(20);
  });
  test('requires clear correction for unknown historical time', () => {
    const plan = planLocalPortfolioImport({ ...example, trades: [{ ...example.trades[0]!, entryTime: 'unknown' }] });
    expect(plan.errors).toEqual([]);
    expect(plan.trades[0]?.openedAtUnknown).toBe(true);
    expect(plan.trades[0]?.openedAtTime).toBe(0);
    expect(plan.warnings[0]).toContain('требуют уточнения');
    expect(planLocalPortfolioImport({ ...example, trades: [{ ...example.trades[0]!, entryTime: '2026-02-31T10:30:00+03:00' }] }).errors.join(' ')).toContain('ISO-8601');
  });
  test('rejects invalid schema, duplicate IDs and registry conflicts', () => {
    expect(planLocalPortfolioImport({ ...example, version: 2 }).errors.length).toBeGreaterThan(0);
    expect(planLocalPortfolioImport({ ...example, trades: [example.trades[0], example.trades[0]] }).errors.join(' ')).toContain('повторяется id');
    const conflicted = { ...example, trades: [{ ...example.trades[0]!, tickSize: 0.2 }] };
    expect(planLocalPortfolioImport(conflicted).errors.join(' ')).toContain('tickSize не совпадает');
    expect(planLocalPortfolioImport({ ...example, defaults: { unexpected: true } }).errors.join(' ')).toContain('Неизвестное поле defaults');
    expect(planLocalPortfolioImport({ ...example, trades: [{ ...example.trades[0]!, goPerUnit: Number.NaN }] }).errors.join(' ')).toContain('goPerUnit');
  });
  test('requires per-trade dynamics where registry values are unknown', () => {
    const plan = planLocalPortfolioImport({ ...example, trades: [{ ...example.trades[0]!, ticker: 'EDM7' }] });
    expect(plan.errors.join(' ')).toContain('динамической спецификации');
  });
  test('uses actual entry fee components and estimates only missing components', () => {
    const plan = planLocalPortfolioImport({ ...example, trades: [{ ...example.trades[0]!, actualEntryFees: { brokerRub: 7.5 } }] });
    expect(plan.errors).toEqual([]);
    expect(plan.trades[0]?.brokerEntryFee).toBe(7.5);
    expect(plan.trades[0]?.entryFeeSources).toEqual({ broker: 'actual', exchange: 'estimated' });
    expect(plan.trades[0]?.exchangeEntryFee).toBe(4);
  });
  test('interprets timezone-less import timestamps as Moscow UTC+3', () => {
    const plan = planLocalPortfolioImport({ ...example, trades: [{ ...example.trades[0]!, entryTime: '2026-01-15T10:30' }] });
    expect(plan.errors).toEqual([]);
    expect(plan.trades[0]?.openedAtTime).toBe(Date.parse('2026-01-15T07:30:00Z') / 1000);
  });
});
