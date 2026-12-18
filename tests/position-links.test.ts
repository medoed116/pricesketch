import { describe, expect, test } from 'bun:test';
import { createDrawing, emptyDocument, stepHistory, normaliseDrawingExtras } from '../src/drawings/model';
import type { Drawing } from '../src/drawings/model';
import { averageEntrySummaries, followPositionLine, partialClosePositionOnLine, removeClosedSliceLine, updateClosedSliceOnLine } from '../src/drawings/position-links';
import { infoLine } from '../src/drawings/info-line';
import type { Transform } from '../src/drawings/shapes';
import type { InstrumentSpec } from '../src/position-engine';

const spec: InstrumentSpec = {
  ticker: 'GLDRUBF', kind: 'futures', lotSize: 1, tickSize: 1, tickValue: 1,
  fee: { brokerPct: 0.0988372093, exchangeRubPerUnit: 1.4474418607 },
};
function activeLine(id: string, lots: number, entryPrice: number, fee = 113.87, direction: 'long' | 'short' = 'long'): Drawing {
  return {
    ...createDrawing('info-line', [{ time: 0, price: entryPrice }, { time: 7200, price: 10100 }]), id,
    positionLink: { positionId: 'position-1', role: 'active', direction, lots, entryPrice,
      entryFeeAllocated: fee, pointValue: 1, feeConfig: spec.fee, autoFollow: true, followOffsetBars: 0 },
  };
}
const bars = [
  { time: 0, open: 99, high: 101, low: 98, close: 100, volume: 1 },
  { time: 3600, open: 100, high: 102, low: 99, close: 101, volume: 1 },
  { time: 7200, open: 101, high: 104, low: 100, close: 103, volume: 1 },
];

describe('position links and data-line badges', () => {
  test('safe defaults migrate missing or invalid data-line metadata', () => {
    const base = createDrawing('info-line', [{ time: 0, price: 10 }, { time: 1, price: 11 }]);
    expect(normaliseDrawingExtras(base).badgeAnchor).toBe('right');
    const malformed = { ...base, badgeAnchor: 'diagonal', positionLink: { positionId: '', lots: -2 } } as unknown as Drawing;
    const clean = normaliseDrawingExtras(malformed);
    expect(clean.badgeAnchor).toBe('right');
    expect(clean.positionLink).toBeUndefined();
    const oldLink = normaliseDrawingExtras({ ...base, positionLink: {
      positionId: 'old', role: 'active', direction: 'long', lots: 2, entryPrice: 10, entryFeeAllocated: 1,
      autoFollow: true, followOffsetBars: -20,
    } } as Drawing);
    expect(oldLink.positionLink?.autoFollow).toBe(true);
    expect(oldLink.positionLink?.followOffsetBars).toBe(0);
  });

  test('data-line badge uses selected TradingView anchor at points[1]', () => {
    const transform = {
      size: { width: 500, height: 300 }, tickSize: 1, pointValue: 1,
      formatPriceLabel: (value: number) => String(value), candleSpan: () => ({ count: 2, estimated: false }),
    } as unknown as Transform;
    const points = [{ time: 0, price: 10 }, { time: 2, price: 12 }];
    for (const anchor of ['left', 'center', 'right'] as const) {
      const overlay = infoLine(points, [{ x: 20, y: 100 }, { x: 200, y: 120 }], transform, { badgeAnchor: anchor });
      expect(overlay.labels[0]?.point).toEqual({ x: 200, y: 120 });
      expect(overlay.labels[0]?.anchor).toBe(anchor);
    }
  });

  test('autofollow maps offset to bar close and clamps at entry without writing document history', () => {
    const original = activeLine('active', 10, 10057);
    expect(followPositionLine(original, bars, '1h').points[1]).toEqual({ time: 7200, price: 103 });
    const oneLeft = followPositionLine({ ...original, positionLink: { ...original.positionLink!, followOffsetBars: 1 } }, bars, '1h');
    expect(oneLeft.points[1]).toEqual({ time: 3600, price: 101 });
    const clamped = followPositionLine({ ...original, positionLink: { ...original.positionLink!, followOffsetBars: 9 } }, bars, '1h');
    expect(clamped.points[1]).toEqual({ time: 0, price: 100 });
    expect(original.points[1]).toEqual({ time: 7200, price: 10100 });
  });

  test('частичное закрытие атомарно меняет активную линию и создаёт locked-срез с net PnL', () => {
    const active = activeLine('active', 10, 10057);
    const result = partialClosePositionOnLine({ document: { ...emptyDocument, lines: [active] }, drawingId: active.id,
      closeLots: 4, exitPrice: 10100, exitTime: 9000, spec, sliceId: 'slice' });
    expect(result.activeLine?.positionLink?.lots).toBe(6);
    expect(result.activeLine?.positionLink?.entryFeeAllocated).toBeCloseTo(68.32, 2);
    expect(result.sliceLine?.locked).toBe(true);
    expect(result.sliceLine?.points).toEqual([active.points[0], { time: 9000, price: 10100 }]);
    expect(result.sliceLine?.positionLink?.netPnL).toBeCloseTo(80.73, 2);
    expect(result.document.undo).toHaveLength(1);
    expect(stepHistory(result.document, 'undo').lines).toEqual([active]);
  });

  test('правка среза пересчитывает активный остаток и удаление умеет восстановить объём/комиссию', () => {
    const active = activeLine('active', 10, 10057);
    const closed = partialClosePositionOnLine({ document: { ...emptyDocument, lines: [active] }, drawingId: active.id,
      closeLots: 4, exitPrice: 10100, exitTime: 9000, spec, sliceId: 'slice' });
    const updated = updateClosedSliceOnLine({ document: closed.document, sliceDrawingId: 'slice', closeLots: 2, exitPrice: 10050, spec });
    expect(updated.activeLine?.positionLink?.lots).toBe(8);
    expect(updated.sliceLine?.positionLink?.lots).toBe(2);
    expect(updated.sliceLine?.positionLink?.entryFeeAllocated).toBeCloseTo(22.774, 3);
    expect(updated.deltaNetPnL).toBeDefined();
    const removed = removeClosedSliceLine(updated.document, 'slice', true);
    expect(removed.activeLine?.positionLink?.lots).toBe(10);
    expect(removed.activeLine?.positionLink?.entryFeeAllocated).toBeCloseTo(113.87, 2);
    expect(removed.deltaNetPnL).toBeCloseTo(-(updated.sliceLine?.positionLink?.netPnL ?? 0), 8);
    expect(removed.document.lines.some(line => line.id === 'slice')).toBe(false);
  });

  test('средняя цена и чистый результат рассчитываются отдельно для long и short', () => {
    const a = { ...activeLine('a', 2, 10000, 0, 'long'), positionLink: { ...activeLine('a', 2, 10000, 0, 'long').positionLink!, feeConfig: { brokerPct: 0, exchangeRubPerUnit: 0 } } };
    const bBase = activeLine('b', 3, 11000, 0, 'long');
    const b = { ...bBase, positionLink: { ...bBase.positionLink!, positionId: 'position-2', autoFollow: false, feeConfig: { brokerPct: 0, exchangeRubPerUnit: 0 } } };
    const short = { ...activeLine('short', 5, 10500, 0, 'short'), positionLink: { ...activeLine('short', 5, 10500, 0, 'short').positionLink!, positionId: 'position-3' } };
    const summaries = averageEntrySummaries([a, b, short], 10800);
    expect(summaries.map(summary => summary.direction)).toEqual(['long', 'short']);
    expect(summaries[0]?.lots).toBe(5);
    expect(summaries[0]?.averageEntryPrice).toBe(10600);
    expect(summaries[0]?.currentNotional).toBe(54000);
    expect(summaries[0]?.netPnL).toBe(1000);
    expect(summaries[0]?.breakEvenPrice).toBe(10600);
  });
});
