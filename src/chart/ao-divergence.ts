import type { MoexCandle } from '../data/moex';

type Point = { time: number; value: number };
type Match = { index: number; confirmedAt: number };
export type Divergence = {
  kind: 'bullish' | 'bearish';
  price: [Point, Point];
  ao: [Point, Point];
  /** Время свечи, на закрытии которой пара стала доступна для расчёта. */
  confirmedAt: number;
};

/**
 * Обычная дивергенция цены и осциллятора. На вход передаются закрытые свечи.
 * Оба пивота должны быть подтверждены; выбираем ближайший доступный по
 * расстоянию пивот осциллятора (при равенстве — более ранний).
 * Для каждого второго ценового пивота ищем ближайший подходящий предыдущий
 * пивот в пределах lookback. Линия осциллятора не должна пересекать его
 * промежуточные значения. Это проектный фильтр качества разметки.
 */
export function findDivergences(candles: readonly MoexCandle[], ao: readonly Point[], strength = 5, lookback = 150): Divergence[] {
  const result: Divergence[] = [];
  if (!Number.isInteger(strength) || strength < 1 || !Number.isInteger(lookback)
    || lookback < strength * 2 + 2 || candles.length < strength * 2 + 1) return result;
  // Последние lookback свечей для вторых точек; первая может быть ещё на
  // lookback свечей раньше. Сдвиг окна отображения не меняет выбор пары.
  const start = Math.max(0, candles.length - lookback);
  // Два ценовых пивота, совпавших с одним пивотом осциллятора, могут
  // отстоять до 2 * strength. Захватываем этот запас для дедупликации
  // на границе окна, чтобы старый отрезок не появлялся снова с другой стрелкой.
  const scanStart = Math.max(strength, start - lookback + 1 - 2 * strength);
  const last = candles.length - 1;
  const values = new Map(ao.map(point => [point.time, point.value]));
  const indicator = (index: number) => values.get(candles[index]?.time) ?? NaN;
  for (const kind of ['bullish', 'bearish'] as const) {
    const bull = kind === 'bullish';
    const priceValue = (index: number) => bull ? candles[index].low : candles[index].high;
    const isPivot = (index: number, get: (index: number) => number) => {
      if (index < strength || index + strength > last) return false;
      const value = get(index);
      if (!Number.isFinite(value)) return false;
      for (let other = index - strength; other <= index + strength; other++) {
        if (other === index) continue;
        const neighbor = get(other);
        if (!Number.isFinite(neighbor) || !(bull ? value < neighbor : value > neighbor)) return false;
      }
      return true;
    };
    const matches = new Map<number, Match>();
    const match = (at: number): Match | undefined => {
      // Не выбирать более дальний пивот, пока ближайший ещё не подтверждён.
      // Таким образом, добавление новых закрытых свечей не заменяет ранее
      // выбранный пивот даже если он расположен справа от ценового.
      let confirmedAt = at + strength;
      for (let distance = 0; distance <= strength; distance++) {
        for (const index of distance === 0 ? [at] : [at - distance, at + distance]) {
          if (index < strength) continue;
          if (index + strength > last) return undefined;
          confirmedAt = Math.max(confirmedAt, index + strength);
          if (isPivot(index, indicator)) return { index, confirmedAt };
        }
      }
    };
    const clean = (from: number, to: number) => {
      const a = indicator(from), b = indicator(to);
      // В Lightweight Charts горизонтальная координата соответствует индексу
      // свечи, поэтому выходные и перерывы не удлиняют отрезок.
      const tolerance = Number.EPSILON * 16 * Math.max(1, Math.abs(a), Math.abs(b));
      for (let i = from + 1; i < to; i++) {
        const value = indicator(i), line = a + (b - a) * (i - from) / (to - from);
        if (!Number.isFinite(value) || (bull ? value < line - tolerance : value > line + tolerance)) return false;
      }
      return true;
    };
    const pivots: number[] = [];
    for (let index = scanStart; index <= last - strength; index++) {
      if (!isPivot(index, priceValue)) continue;
      const found = match(index);
      if (found) matches.set(index, found);
      pivots.push(index);
    }
    const usedPairs = new Set<string>();
    for (let i = 1; i < pivots.length; i++) {
      const second = pivots[i], right = matches.get(second);
      if (!right) continue;
      for (let j = i - 1; j >= 0; j--) {
        const first = pivots[j];
        if (second - first >= lookback) break;
        const left = matches.get(first);
        if (!left || left.index >= right.index) continue;
        if (bull ? priceValue(second) >= priceValue(first) : priceValue(second) <= priceValue(first)) continue;
        const a = indicator(left.index), b = indicator(right.index);
        if ((bull ? b <= a : b >= a) || !clean(left.index, right.index)) continue;
        const key = left.index + ':' + right.index;
        if (usedPairs.has(key)) break;
        usedPairs.add(key);
        if (second < start) break;
        result.push({
          kind,
          price: [{ time: candles[first].time, value: priceValue(first) }, { time: candles[second].time, value: priceValue(second) }],
          ao: [{ time: candles[left.index].time, value: a }, { time: candles[right.index].time, value: b }],
          confirmedAt: candles[Math.max(left.confirmedAt, right.confirmedAt)].time,
        });
        break;
      }
    }
  }
  return result.sort((a, b) => a.price[1].time - b.price[1].time).slice(-6);
}
