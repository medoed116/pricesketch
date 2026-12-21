import { expect, test } from 'bun:test';
import { drawingTools } from '../src/drawings/model';
import { assessTradingViewShape, tradingViewCounterparts } from '../src/drawings/tradingview-compatibility';

test('реестр покрывает каждый инструмент PriceSketch ровно один раз', () => {
  expect(Object.keys(tradingViewCounterparts).sort()).toEqual(Object.keys(drawingTools).sort());
  const names = Object.values(tradingViewCounterparts).filter(name => name !== null);
  expect(new Set(names).size).toBe(names.length);
});

test('аналоги классифицируются только как непроверенные, не готовые к импорту', () => {
  for (const [candidate, shape] of Object.entries(tradingViewCounterparts)) {
    if (shape !== null) expect(assessTradingViewShape(shape)).toEqual({ status: 'unverified', candidate });
  }
  expect(assessTradingViewShape('info_line')).toEqual({ status: 'unverified', candidate: 'info-line' });
  expect(assessTradingViewShape('fib_trend_ext')).toEqual({ status: 'unverified', candidate: 'fib-extension' });
});

test('неизвестные типы и некорректные входы не подменяются другими инструментами', () => {
  for (const value of ['fib_channel', 'gannbox', 'cross_line', 'ruler', 'LineToolTrendLine',
    'constructor', '__proto__', 'trend-line', '', null, undefined, 1, {}, ['trend_line']]) {
    expect(assessTradingViewShape(value)).toEqual({ status: 'unsupported' });
  }
});
