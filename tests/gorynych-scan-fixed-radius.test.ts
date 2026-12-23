import { describe, expect, test } from 'bun:test';
import { scanFixedRadius } from '../src/gorynych/scan-fixed-radius';
const bars = (highs: number[], lows: number[]) => highs.map((high,index) =>
  ({ index, high, low: lows[index], closed: true as const, availableAt: index + 1 }));
describe('Горыныч: автоматический поиск ABC фиксированным радиусом', () => {
  test('Находит H-L-H с подтверждением справа, а не в момент экстремума', () => {
    const x = scanFixedRadius(bars([5,10,7,6,7,9,8,7,8],[4,8,5,1,5,7,6,5,6]),1);
    expect(x.patterns.filter(p => p.anchors.direction === 'bearish')).toHaveLength(1);
    expect(x.patterns[0].anchors.direction).toBe('bearish');
    expect(x.patterns[0].anchors.a.index).toBe(1);
    expect(x.patterns[0].anchors.b.index).toBe(3);
    expect(x.patterns[0].anchors.c.index).toBe(5);
    expect(x.patterns[0].confirmedIndex).toBe(6);
    expect(x.patterns[0].firstDecisionIndex).toBe(7);
  });
  test('Последняя неподтверждённая вершина не создаёт модель', () => {
    const full = bars([5,10,7,6,7,9,8,7,8],[4,8,5,1,5,7,6,5,6]);
    const before = scanFixedRadius(full.slice(0,6),1);
    const after = scanFixedRadius(full.slice(0,7),1);
    expect(before.patterns).toHaveLength(0);
    expect(after.patterns).toHaveLength(1);
  });
  test('При поступлении новых свечей подтверждённая ABC не меняет ID', () => {
    const full = bars([5,10,7,6,7,9,8,7,8],[4,8,5,1,5,7,6,5,6]);
    const before = scanFixedRadius(full.slice(0,7),1);
    const after = scanFixedRadius(full,1);
    expect(after.patterns[0]).toEqual(before.patterns[0]);
  });
  test('Равные экстремумы не считаются строгими', () => {
    const x = scanFixedRadius(bars([5,10,10,6,5],[4,8,8,1,3]),1);
    expect(x.pivots.some(p => p.kind === 'high')).toBe(false);
  });
  test('Отклоняет неупорядоченные и незакрытые свечи', () => {
    const x = bars([5,6,5],[3,4,3]);
    expect(() => scanFixedRadius(x,0)).toThrow();
    expect(() => scanFixedRadius([{...x[0],closed:false as true},...x.slice(1)],1)).toThrow();
    expect(() => scanFixedRadius([x[1],x[0],x[2]],1)).toThrow();
  });
});
