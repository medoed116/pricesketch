import { describe, expect, test } from 'bun:test';
import { chronologicalSplit } from '../src/gorynych/chronological-split';
describe('Горыныч: хронологическая защита от утечки', () => {
  test('Разделяет по времени 60/20/20, не перемешивает сделки', () => {
    const x = chronologicalSplit([
      { id: 'dev', entryIndex: 1, exitIndex: 5 },
      { id: 'cross1', entryIndex: 59, exitIndex: 60 },
      { id: 'val', entryIndex: 60, exitIndex: 79 },
      { id: 'cross2', entryIndex: 79, exitIndex: 81 },
      { id: 'final', entryIndex: 80, exitIndex: 99 },
    ], 0, 100);
    expect(x.boundaries).toEqual([60, 80]);
    expect(x.development.map(t => t.id)).toEqual(['dev']);
    expect(x.validation.map(t => t.id)).toEqual(['val']);
    expect(x.final.map(t => t.id)).toEqual(['final']);
    expect(x.excluded.map(t => t.id)).toEqual(['cross1', 'cross2']);
  });
  test('Не принимает будущие, пересекающиеся с началом и некорректные интервалы', () => {
    expect(() => chronologicalSplit([{ id: 'x', entryIndex: 9, exitIndex: 10 }], 0, 10)).toThrow();
    expect(() => chronologicalSplit([{ id: 'x', entryIndex: 2, exitIndex: 1 }], 0, 10)).toThrow();
    expect(() => chronologicalSplit([{ id: 'x', entryIndex: 1, exitIndex: 2 }, { id: 'x', entryIndex: 3, exitIndex: 4 }], 0, 10)).toThrow();
    expect(() => chronologicalSplit([], 10, 10)).toThrow();
  });
  test('Учитывает смещение исторического окна', () => {
    const x = chronologicalSplit([{ id: 'a', entryIndex: 160, exitIndex: 160 }], 100, 200);
    expect(x.validation.map(t => t.id)).toEqual(['a']);
  });
});
