import { describe, expect, test } from 'bun:test';
import { isJournalSliceVisible, reconcilePositionProjection } from '../src/drawings/position-projection';
import { createKeyedSerialQueue } from '../src/drawings/sync-queue';
import { createDrawing, editDocument, emptyDocument } from '../src/drawings/model';
import type { Drawing } from '../src/drawings/model';

function linkedLine(id: string, owner?: 'portfolio'): Drawing {
  const line = createDrawing('info-line', [{ time: 1, price: 100 }, { time: 2, price: 110 }]);
  line.id = id;
  line.positionLink = { positionId: id, role: 'active', direction: 'long', lots: 1, entryPrice: 100,
    entryFeeAllocated: 0, projectionOwner: owner };
  return line;
}

describe('position drawing projection', () => {
  test('journal slice visibility is independent and can explicitly override a hidden parent position', () => {
    const hiddenParents = new Set(['p1']);
    expect(isJournalSliceVisible({ positionId: 'p1' }, hiddenParents)).toBe(false);
    expect(isJournalSliceVisible({ positionId: 'p1', drawingVisibility: 'visible' }, hiddenParents)).toBe(true);
    expect(isJournalSliceVisible({ positionId: 'p1', drawingVisibility: 'hidden' }, new Set())).toBe(false);
    expect(isJournalSliceVisible({ positionId: 'p2' }, hiddenParents)).toBe(true);
  });

  test('hiding one partial close preserves sibling journal lines from the same position', () => {
    const parentId = 'position-with-three-closes';
    const hiddenParents = new Set<string>();
    const slices = [
      { id: 'slice-1', positionId: parentId, drawingVisibility: 'visible' as const },
      { id: 'slice-2', positionId: parentId, drawingVisibility: 'hidden' as const },
      { id: 'slice-3', positionId: parentId, drawingVisibility: 'visible' as const },
    ];
    const lineFor = (sliceId: string): Drawing => {
      const line = createDrawing('info-line', [{ time: 1, price: 100 }, { time: 2, price: 110 }]);
      line.id = `financial-slice:${sliceId}`;
      line.locked = true;
      line.positionLink = { positionId: parentId, role: 'closed_slice', projectionOwner: 'portfolio',
        direction: 'long', lots: 1, entryPrice: 100, entryFeeAllocated: 0 };
      return line;
    };
    const existing = { ...emptyDocument, lines: slices.map(slice => lineFor(slice.id)) };
    const visibleLines = slices.filter(slice => isJournalSliceVisible(slice, hiddenParents)).map(slice => lineFor(slice.id));
    const next = reconcilePositionProjection(existing, visibleLines);
    expect(next.lines.map(line => line.id).sort()).toEqual([
      'financial-slice:slice-1', 'financial-slice:slice-3',
    ]);
    expect(next.lines.every(line => line.positionLink?.positionId === parentId)).toBe(true);
    expect(new Set(next.lines.map(line => line.id)).size).toBe(2);
    const restored = reconcilePositionProjection(next, slices.map(slice => lineFor(slice.id)));
    expect(restored.lines.map(line => line.id).sort()).toEqual([
      'financial-slice:slice-1', 'financial-slice:slice-2', 'financial-slice:slice-3',
    ]);
  });

  test('keeps legacy PR142 links, replaces only owned lines, and preserves user history', () => {
    const legacy = linkedLine('legacy-pr142');
    const oldProjection = linkedLine('owned-old', 'portfolio');
    const userLine = createDrawing('trend-line', [{ time: 1, price: 90 }, { time: 2, price: 120 }]);
    const document = editDocument(editDocument(emptyDocument, [legacy]), [legacy, oldProjection, userLine]);
    const desired = linkedLine('owned-current', 'portfolio');
    const next = reconcilePositionProjection(document, [desired]);

    expect(next.lines.map(line => line.id)).toEqual(['legacy-pr142', userLine.id, 'owned-current']);
    expect(next.undo).toEqual(document.undo);
    expect(next.redo).toEqual(document.redo);
    expect(reconcilePositionProjection(next, [desired])).toBe(next);
  });

  test('an empty finance snapshot does not delete unmanaged financial-looking drawings', () => {
    const legacy = linkedLine('legacy-pr142');
    const document = { ...emptyDocument, lines: [legacy] };
    const next = reconcilePositionProjection(document, []);
    expect(next.lines).toEqual([legacy]);
    expect(next).toBe(document);
  });

  test('explicitly promotes one legacy data line in place and leaves other legacy lines alone', () => {
    const selected = linkedLine('drawing-to-link');
    const unrelated = linkedLine('legacy-pr142');
    const document = { ...emptyDocument, lines: [selected, unrelated] };
    const desired = linkedLine('drawing-to-link', 'portfolio');
    const next = reconcilePositionProjection(document, [desired], new Set([selected.id]));
    expect(next.lines.map(line => line.id)).toEqual(['legacy-pr142', 'drawing-to-link']);
    expect(next.lines.find(line => line.id === selected.id)?.positionLink?.projectionOwner).toBe('portfolio');
    expect(new Set(next.lines.map(line => line.id)).size).toBe(next.lines.length);
  });

  test('rejects duplicate source IDs and collisions with unrelated drawings', () => {
    const duplicate = linkedLine('same-id');
    expect(() => reconcilePositionProjection({ ...emptyDocument, lines: [duplicate, { ...duplicate }] }, []))
      .toThrow('duplicate ID');
    const unrelated = createDrawing('trend-line', [{ time: 1, price: 90 }, { time: 2, price: 120 }]);
    unrelated.id = 'collision';
    const desired = linkedLine('collision', 'portfolio');
    expect(() => reconcilePositionProjection({ ...emptyDocument, lines: [unrelated] }, [desired]))
      .toThrow('unowned drawing');
  });

  test('serial writes retain the newest document under delayed concurrent operations', async () => {
    const queue = createKeyedSerialQueue<string>();
    const writes: string[] = [];
    let release!: () => void;
    const barrier = new Promise<void>(resolve => { release = resolve; });
    const first = queue.run('SBER', async () => { await barrier; writes.push('first'); return true; });
    const second = queue.run('SBER', async () => { writes.push('second'); return true; });
    const otherTicker = queue.run('GLDRUBF', async () => { writes.push('other'); return true; });
    await otherTicker;
    expect(writes).toEqual(['other']);
    release();
    await Promise.all([first, second]);
    expect(writes).toEqual(['other', 'first', 'second']);
  });
});
