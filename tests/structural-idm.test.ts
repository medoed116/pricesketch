import { expect, test } from 'bun:test';
import { liquidity, structuralIdm, structure } from '../src/trading-intelligence/smc';
import type { SmcInput, StructuralIdmOptions } from '../src/trading-intelligence/smc';
import { candles, pivotOptions } from './fixtures/smc-validation/structure';

import prices from './fixtures/smc-validation/idm-prices.json';
const options: StructuralIdmOptions = {
  swing: { ...pivotOptions, left: 2, right: 4 },
  internal: { ...pivotOptions, scale: 'internal' },
};
function bar(input: SmcInput, index: number, patch: Partial<SmcInput['bars'][number]>) {
  return { ...input, bars: input.bars.map((b, i) => i === index ? { ...b, ...patch } : b) };
}

for (const bearish of [false, true]) {
  test(bearish ? 'bearish BOS и BSL' : 'bullish BOS и SSL', () => {
    const input = candles(prices.map(p => bearish ? 40 - p : p));
    const { labels, tickSize, parameters } = structuralIdm(input, options);
    const bos = structure(input, options.swing).events.find(e => e.kind === 'BOS')!;
    const pools = liquidity(input, { pivots: [options.internal] });
    const zone = pools.zones.find(z => z.source === 'single' && z.originIndex === 21 && z.side === (bearish ? 'BSL' : 'SSL'))!;
    expect(labels).toHaveLength(1);
    expect(labels[0]).toMatchObject({ index: 22, confirmedAt: 1380, availableAt: 1380, bosId: bos.id,
      direction: bearish ? 'bearish' : 'bullish', liquidityActivationId: zone.activations[0].id,
      pivot: { index: 21, confirmationIndex: 22, price: bearish ? 23 : 17, status: 'confirmed' }, observations: [] });
    expect(tickSize).toBe(.1);
    expect(parameters.liquidity.pivots).toEqual([options.internal]);
  });
}

test('последний из двух живых кандидатов, более ранний при отсутствии второго', () => {
  expect(structuralIdm(candles(prices), options).labels[0].pivot.index).toBe(21);
  const values = [...prices];
  values[21] = 19;
  expect(structuralIdm(candles(values), options).labels[0].pivot.index).toBe(19);
});

test('на BOS касание допустимо, sweep исключает уровень, равенство защите исключено', () => {
  const input = candles(prices);
  expect(structuralIdm(bar(input, 22, { low: 16 }), options).labels[0]).toMatchObject({ pivot: { index: 19 }, observations: [] });
  expect(structuralIdm(bar(input, 22, { low: 15.5 }), options).labels).toEqual([]);
  expect(structuralIdm(input, { ...options, internal: { ...options.swing, scale: 'internal' } }).labels).toEqual([]);
});

test('reset снятого pivot до BOS не восстанавливает кандидата', () => {
  const values = [...prices.slice(0, 21),19,19,19,21];
  const input = bar(bar(candles(values), 21, { low: 15.5 }), 22, { low: 15.5 });
  const config = { ...options, liquidity: { reactivateAfterSweepBars: 1 } };
  const pools = liquidity(input, { ...config.liquidity, pivots: [options.internal] });
  const old = pools.zones.find(z => z.source === 'single' && z.side === 'SSL' && z.originIndex === 19)!;
  expect(old.activations.map(a => a.reason)).toEqual(['created', 'reset']);
  expect(structure(input, options.swing).events.at(-1)?.kind).toBe('BOS');
  expect(structuralIdm(input, config).labels).toEqual([]);
});

test('касание остаётся активным, sweep завершает, поздний run историю не меняет', () => {
  const input = bar(candles([...prices,17,19,19,14]), 25, { low: 16.5 });
  const [label] = structuralIdm(input, options).labels;
  expect(label.observations.map(e => [e.index, e.liquidityEvents.map(x => x.kind), e.endReasons]))
    .toEqual([[23,['touch'],[]], [25,['sweep'],['sweep']]]);
  expect(label.observations.every(e => e.liquidityEvents[0].levelId === label.liquidityActivationId)).toBe(true);
});

test('одновременные run, CHoCH и истечение срока сохраняют все причины', () => {
  const input = candles([...prices,14]);
  const [label] = structuralIdm(input, { ...options, maxAgeBars: 1 }).labels;
  expect(label.observations).toHaveLength(1);
  expect(label.observations[0]).toMatchObject({ index: 23, intrabarOrder: 'unknown',
    endReasons: ['run','CHoCH','max-age'], structureEventId: structure(input, options.swing).events.at(-1)?.id });
});

test('новый swing BOS сохраняет основной IDM при прежней защите и отсутствии замены', () => {
  const input = candles([...prices,20,19,19,20,22]);
  const labels = structuralIdm(input, options).labels;
  expect(labels).toHaveLength(1);
  expect(labels[0].observations).toEqual([]);
});

test('срок IDM и срок исходной активации независимы', () => {
  const input = candles([...prices,20,19,18,19]);
  expect(structuralIdm(input, { ...options, maxAgeBars: 2 }).labels[0].observations)
    .toMatchObject([{ index: 24, endReasons: ['max-age'] }]);
  expect(structuralIdm(input, { ...options, liquidity: { maxAgeBars: 2 } }).labels[0].observations[0].endReasons)
    .toEqual(['liquidity-expired']);
});

test('открытый BOS и открытый пробой не публикуются, задержка переносит availableAt', () => {
  const input = candles([...prices,14]);
  expect(structuralIdm(bar(input,22,{ closed:false }), options).labels).toEqual([]);
  expect(structuralIdm(bar(input,23,{ closed:false }), options).labels[0].observations).toEqual([]);
  const late = bar(input,21,{ availableAt: 2000 });
  expect(structuralIdm(late, options).labels).toEqual([]);
  const label = structuralIdm({ ...late, asOf: 2000 }, options).labels[0];
  expect(label).toMatchObject({ availableAt: 2000, confirmedAt: 1380, observations: [{ confirmedAt: 1440, availableAt: 2000 }] });
  expect(label.id).toBe(structuralIdm(input, options).labels[0].id);
});

test('каждый закрытый префикс воспроизводит журнал, ID зависит от контекста', () => {
  const input = candles([...prices,17,19,14,22]);
  const { labels } = structuralIdm(input, options);
  for (let n = 0; n <= input.bars.length; n++) {
    const expected = labels.filter(l => l.index < n).map(l => ({ ...l, observations: l.observations.filter(e => e.index < n) }));
    expect(structuralIdm({ ...input, bars: input.bars.slice(0,n) }, options).labels).toEqual(expected);
  }
  expect(structuralIdm({ ...input, tickSize: .2 }, options).labels[0].id).not.toBe(labels[0].id);
  expect(structuralIdm(input, { ...options, maxAgeBars: 3 }).labels[0].id).not.toBe(labels[0].id);
});

test('замена оставляет старую активацию под наблюдением до её собственного run', () => {
  const input = candles([...prices,23,20,19,22,21,26,10]);
  const { labels } = structuralIdm(input, options);
  expect(labels).toHaveLength(2);
  expect(new Set(labels.map(l => l.liquidityActivationId)).size).toBe(2);
  expect(labels[0].observations.map(o => [o.index, o.endReasons])).toEqual([[28,['replaced']], [29,['run']]]);
  expect(labels[1].observations[0].endReasons).toContain('run');
  for (const label of labels) {
    const run = label.observations.at(-1)!.liquidityEvents[0];
    expect(run.levelId).toBe(label.liquidityActivationId);
  }
  for (let n = 23; n <= input.bars.length; n++) {
    expect(structuralIdm({ ...input, bars: input.bars.slice(0,n) }, options).labels)
      .toEqual(labels.filter(l => l.index < n).map(l => ({ ...l, observations: l.observations.filter(o => o.index < n) })));
  }
});
