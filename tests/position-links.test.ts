import { describe, expect, test } from 'bun:test';
import { createDrawing, emptyDocument, stepHistory, normaliseDrawingExtras } from '../src/drawings/model';
import type { Drawing } from '../src/drawings/model';
import { averageEntrySummaries, followPositionLine, partialClosePositionOnLine, removeClosedSliceFinancial, removeClosedSliceLine, removeClosedSliceVisualOnly, updateClosedSliceOnLine } from '../src/drawings/position-links';
import { infoLine } from '../src/drawings/info-line';
import { paintOverlay } from '../src/drawings/measurements';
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
      instrumentKind: 'futures', lotSize: 1, tickSize: 1, tickValue: 1,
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

  test('autofollow shifts time, keeps current price and clamps at entry without writing document history', () => {
    const original = activeLine('active', 10, 10057);
    expect(followPositionLine(original, bars, '1h').points[1]).toEqual({ time: 7200, price: 103 });
    const oneLeft = followPositionLine({ ...original, positionLink: { ...original.positionLink!, followOffsetBars: 1 } }, bars, '1h');
    expect(oneLeft.points[1]).toEqual({ time: 3600, price: 103 });
    const clamped = followPositionLine({ ...original, positionLink: { ...original.positionLink!, followOffsetBars: 9 } }, bars, '1h');
    expect(clamped.points[1]).toEqual({ time: 0, price: 103 });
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
    const startingCash = 100000 + (closed.sliceLine?.positionLink?.netPnL ?? 0);
    const updated = updateClosedSliceOnLine({ document: closed.document, sliceDrawingId: 'slice', closeLots: 2, exitPrice: 10050, spec, cashBalance: startingCash });
    expect(updated.activeLine?.positionLink?.lots).toBe(8);
    expect(updated.sliceLine?.positionLink?.lots).toBe(2);
    expect(updated.sliceLine?.positionLink?.entryFeeAllocated).toBeCloseTo(22.774, 3);
    expect(updated.deltaNetPnL).toBeDefined();
    expect(updated.cashBalance).toBeCloseTo(startingCash + (updated.deltaNetPnL ?? 0), 8);
    const removed = removeClosedSliceLine(updated.document, 'slice', updated.cashBalance);
    expect(removed.activeLine?.positionLink?.lots).toBe(10);
    expect(removed.activeLine?.positionLink?.entryFeeAllocated).toBeCloseTo(113.87, 2);
    expect(removed.deltaNetPnL).toBeCloseTo(-(updated.sliceLine?.positionLink?.netPnL ?? 0), 8);
    expect(removed.cashBalance).toBeCloseTo(100000, 2);
    expect(removed.document.lines.some(line => line.id === 'slice')).toBe(false);
  });

  test('financial deletion and visual line removal are explicit; default removal restores lots and balance', () => {
    const active = activeLine('active', 10, 10057);
    const closed = partialClosePositionOnLine({ document: { ...emptyDocument, lines: [active] }, drawingId: active.id,
      closeLots: 4, exitPrice: 10100, exitTime: 9000, spec, sliceId: 'slice', cashBalance: 100000 });
    const cash = closed.cashBalance!;
    const financial = removeClosedSliceFinancial(closed.document, 'slice', cash);
    expect(financial.cashBalance).toBeCloseTo(100000, 8);
    expect(financial.activeLine?.positionLink?.lots).toBe(10);
    expect(financial.activeLine?.positionLink?.entryFeeAllocated).toBeCloseTo(113.87, 8);
    expect(financial.activeLine?.positionLink?.realizedPnL).toBeCloseTo(0, 8);
    expect(financial.document.lines.find(line => line.id === 'slice')?.type).toBe('info-line');
    expect(financial.document.lines.find(line => line.id === 'slice')?.type === 'info-line'
      ? financial.document.lines.find(line => line.id === 'slice')?.positionLink : undefined).toBeUndefined();
    const removed = removeClosedSliceLine(closed.document, 'slice', cash);
    expect(removed.cashBalance).toBeCloseTo(100000, 8);
    expect(removed.activeLine?.positionLink?.lots).toBe(10);
  });

  test('visual deletion does not undo a financial close or its realized result', () => {
    const active = activeLine('active', 10, 10057);
    const closed = partialClosePositionOnLine({ document: { ...emptyDocument, lines: [active] }, drawingId: active.id,
      closeLots: 4, exitPrice: 10100, exitTime: 9000, spec, sliceId: 'slice' });
    const visual = removeClosedSliceVisualOnly(closed.document, 'slice');
    expect(visual.activeLine).toBeUndefined();
    const retained = visual.document.lines.find(line => line.id === 'active');
    expect(retained?.type === 'info-line' ? retained.positionLink?.lots : 0).toBe(6);
    expect(retained?.type === 'info-line' ? retained.positionLink?.realizedPnL : 0).toBeCloseTo(80.73, 2);
    expect(visual.deltaNetPnL).toBeUndefined();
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

  test('badge percentage shares the kernel entry-notional basis and mixed point values use value-weighted average', () => {
    const base = activeLine('basis', 2, 10000, 0);
    const line = { ...base, points: [base.points[0]!, { time: 7200, price: 11000 }],
      positionLink: { ...base.positionLink!, feeConfig: { brokerPct: 0, exchangeRubPerUnit: 0 } } };
    const transform = { size: { width: 500, height: 300 }, tickSize: 1, pointValue: 1,
      formatPriceLabel: (value: number) => String(value), candleSpan: () => ({ count: 2, estimated: false }) } as unknown as Transform;
    const overlay = infoLine(line.points, [{ x: 20, y: 100 }, { x: 200, y: 120 }], transform, line);
    expect(overlay.labels.some(label => label.text.includes('10 %'))).toBe(true);
    expect(overlay.labels.some(label => label.text.includes('контр./лот'))).toBe(true);
    expect(overlay.labels.every(label => !/свеч\.|\d+ д ·|°/.test(label.text))).toBe(true);
    const highValueBase = activeLine('high', 1, 20000, 0);
    const highValue = { ...highValueBase, positionLink: { ...highValueBase.positionLink!, positionId: 'pv2', pointValue: 3,
      feeConfig: { brokerPct: 0, exchangeRubPerUnit: 0 } } };
    const mixed = averageEntrySummaries([line, highValue], 15000);
    expect(mixed[0]?.averageEntryPrice).toBe(16000);
  });

  test('portfolio badge has nine layouts, transparent dynamic gap, and upright text geometry', () => {
    const base = activeLine('portfolio-layout', 3, 10000, 12);
    const line = { ...base, positionLink: { ...base.positionLink!, projectionOwner: 'portfolio' as const } };
    const transform = { size: { width: 500, height: 300 }, tickSize: 1, pointValue: 1,
      formatPriceLabel: (value: number) => String(value), candleSpan: () => ({ count: 2, estimated: false }) } as unknown as Transform;
    for (const vertical of ['above', 'on', 'below'] as const) for (const horizontal of ['left', 'center', 'right'] as const) {
      const overlay = infoLine(line.points, [{ x: 20, y: 100 }, { x: 220, y: 150 }], transform,
        { ...line, badgeVertical: vertical, badgeHorizontal: horizontal });
      expect(overlay.labels).toHaveLength(1);
      expect(overlay.labels[0]?.text).toContain('Long · 3 контр./лот ·');
      expect(overlay.labels[0]?.text).not.toContain('Δ ');
      expect(overlay.labels[0]?.background).toBe('transparent');
      const baseX = horizontal === 'left' ? 56 : horizontal === 'right' ? 184 : 120;
      const perpendicularOffset = vertical === 'above' ? -14 : vertical === 'below' ? 14 : 0;
      expect(overlay.labels[0]?.point.x).toBeCloseTo(baseX - Math.sin(Math.atan2(50, 200)) * perpendicularOffset);
      expect(overlay.labels[0]?.angle).toBeCloseTo(Math.atan2(50, 200));
      expect(overlay.gaps?.length ?? 0).toBe(vertical === 'on' ? 1 : 0);
      if (vertical === 'on') expect(overlay.gaps?.[0]?.halfWidth).toBeGreaterThan(overlay.labels[0]!.text.length / 2);
    }
    const reversed = infoLine(line.points, [{ x: 220, y: 150 }, { x: 20, y: 100 }], transform,
      { ...line, badgeVertical: 'on', badgeHorizontal: 'center' });
    expect(Math.abs(reversed.labels[0]!.angle!)).toBeLessThanOrEqual(Math.PI / 2);
  });

  test('financial badge gap is clipped to short, vertical, reversed and partially visible segments', () => {
    const base = activeLine('clip-cases', 3, 10000, 0);
    const line = { ...base, positionLink: { ...base.positionLink!, projectionOwner: 'portfolio' as const,
      feeConfig: { brokerPct: 0, exchangeRubPerUnit: 0 } } };
    const transform = { size: { width: 100, height: 80 }, tickSize: 1, pointValue: 1,
      formatPriceLabel: (value: number) => String(value), candleSpan: () => ({ count: 2, estimated: false }) } as unknown as Transform;
    const cases = [
      [{ x: 30, y: 20 }, { x: 42, y: 20 }],
      [{ x: 40, y: 15 }, { x: 40, y: 60 }],
      [{ x: 42, y: 20 }, { x: 30, y: 20 }],
      [{ x: -30, y: 40 }, { x: 30, y: 40 }],
    ] as const;
    for (const horizontal of ['left', 'center', 'right'] as const) for (const [a, b] of cases) {
      const overlay = infoLine(line.points, [a, b], transform,
        { ...line, badgeVertical: 'on', badgeHorizontal: horizontal });
      expect(overlay.gaps).toHaveLength(1);
      const calls: unknown[][] = [];
      const context = {
        save: () => calls.push(['save']), restore: () => calls.push(['restore']), beginPath: () => calls.push(['beginPath']),
        moveTo: (x: number, y: number) => calls.push(['moveTo', x, y]), lineTo: (x: number, y: number) => calls.push(['lineTo', x, y]),
        stroke: () => calls.push(['stroke']), fill: () => calls.push(['fill']), fillRect: (...args: number[]) => calls.push(['fillRect', ...args]),
        measureText: (text: string) => ({ width: text.length * 6.2 }), translate: (x: number, y: number) => calls.push(['translate', x, y]),
        rotate: (angle: number) => calls.push(['rotate', angle]), fillText: (text: string, x: number, y: number) => calls.push(['fillText', text, x, y]),
      } as unknown as CanvasRenderingContext2D;
      paintOverlay(context, overlay, transform.size);
      const lineTos = calls.filter(call => call[0] === 'lineTo');
      expect(lineTos.length).toBe(2);
      for (const call of lineTos) {
        const x = call[1] as number, y = call[2] as number;
        const length = Math.hypot(b.x - a.x, b.y - a.y);
        const distance = length ? ((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / length : 0;
        expect(distance).toBeGreaterThanOrEqual(0);
        expect(distance).toBeLessThanOrEqual(length);
      }
      const labelCall = calls.find(call => call[0] === 'translate');
      expect(labelCall).toEqual(['translate', overlay.gaps![0]!.center.x, overlay.gaps![0]!.center.y]);
    }
  });

  test('screen horizontal anchors are stable when point order reverses; ordinary line labels keep legacy paint calls', () => {
    const base = activeLine('anchor-cases', 3, 10000, 0);
    const line = { ...base, positionLink: { ...base.positionLink!, feeConfig: { brokerPct: 0, exchangeRubPerUnit: 0 } } };
    const transform = { size: { width: 200, height: 100 }, tickSize: 1, pointValue: 1,
      formatPriceLabel: (value: number) => String(value), candleSpan: () => ({ count: 2, estimated: false }) } as unknown as Transform;
    for (const horizontal of ['left', 'center', 'right'] as const) {
      const settings = { ...line, badgeVertical: 'on' as const, badgeHorizontal: horizontal };
      const forward = infoLine(line.points, [{ x: 10, y: 20 }, { x: 190, y: 60 }], transform, settings);
      const reverse = infoLine(line.points, [{ x: 190, y: 60 }, { x: 10, y: 20 }], transform, settings);
      expect(reverse.labels[0]!.point).toEqual(forward.labels[0]!.point);
      expect(reverse.gaps![0]!.center).toEqual(forward.gaps![0]!.center);
    }
    const verticalA = infoLine(line.points, [{ x: 80, y: 80 }, { x: 80, y: 10 }], transform,
      { ...line, badgeVertical: 'on', badgeHorizontal: 'left' });
    const verticalB = infoLine(line.points, [{ x: 80, y: 10 }, { x: 80, y: 80 }], transform,
      { ...line, badgeVertical: 'on', badgeHorizontal: 'left' });
    expect(verticalB.labels[0]!.point).toEqual(verticalA.labels[0]!.point);
    expect(verticalB.labels[0]!.angle).toBe(Math.PI / 2);
    const ordinary = infoLine(line.points, [{ x: 10, y: 20 }, { x: 190, y: 60 }], transform);
    const calls: unknown[][] = [];
    const context = { save: () => calls.push(['save']), restore: () => calls.push(['restore']), beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, fill() {},
      measureText: (text: string) => ({ width: text.length * 6 }), fillRect: (...args: number[]) => calls.push(['fillRect', ...args]),
      fillText: (...args: unknown[]) => calls.push(['fillText', ...args]), translate: () => calls.push(['translate']), rotate: () => calls.push(['rotate']),
    } as unknown as CanvasRenderingContext2D;
    paintOverlay(context, ordinary, transform.size);
    expect(calls.some(call => call[0] === 'translate' || call[0] === 'rotate')).toBe(false);
    expect(calls.some(call => call[0] === 'fillRect' && call[4] === 14)).toBe(true);
    expect(calls.find(call => call[0] === 'fillText')?.at(2)).toBeGreaterThan(0);
  });

  test('large closed-slice batch aggregates once per position id', () => {
    const activeBase = activeLine('active-many', 1, 10000, 0);
    const active = { ...activeBase, positionLink: { ...activeBase.positionLink!, feeConfig: { brokerPct: 0, exchangeRubPerUnit: 0 } } };
    const slices = Array.from({ length: 2000 }, (_, index) => {
      const source = createDrawing('info-line', [{ time: index, price: 10000 }, { time: index + 1, price: 10001 }]);
      return { ...source, positionLink: { positionId: 'position-1', role: 'closed_slice' as const, direction: 'long' as const,
        lots: 1, entryPrice: 10000, entryFeeAllocated: 0, exitPrice: 10001, exitFee: 0, grossPnL: 1, netPnL: 1, pointValue: 1 } };
    });
    const summary = averageEntrySummaries([active, ...slices], 10000)[0];
    expect(summary?.netPnL).toBe(2000);
  });

  test('group net result includes a fully closed independent position while average uses open residual only', () => {
    const openBase = activeLine('open', 2, 10000, 0);
    const open = { ...openBase, positionLink: { ...openBase.positionLink!, realizedPnL: 10,
      feeConfig: { brokerPct: 0, exchangeRubPerUnit: 0 } } };
    const closedBase = activeLine('closed', 0, 12000, 0);
    const fullyClosed = { ...closedBase, positionLink: { ...closedBase.positionLink!, positionId: 'fully-closed',
      realizedPnL: 50, autoFollow: false, feeConfig: { brokerPct: 0, exchangeRubPerUnit: 0 } } };
    const summary = averageEntrySummaries([open, fullyClosed], 10000)[0];
    expect(summary?.lots).toBe(2);
    expect(summary?.averageEntryPrice).toBe(10000);
    expect(summary?.netPnL).toBe(60);
  });
});
