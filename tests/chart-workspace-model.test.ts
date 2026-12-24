import { expect, test } from 'bun:test';
import { activatePane, createWorkspace, decodeWorkspace, layouts, setLayout, updatePane, visiblePaneIds } from '../src/chart/workspace-model';
import type { WorkspaceLayout } from '../src/chart/workspace-model';

const initial = { ticker: 'IRUS.P', timeframe: '1h', mode: 'candles' } as const;
test('single chart inherits selection; slots are independent', () => {
  const state = createWorkspace(initial);
  expect(state.active).toBe('a');
  expect(visiblePaneIds(state.layout)).toEqual(['a']);
  expect(state.panes.a).toEqual(initial);
  expect(state.panes.a).not.toBe(state.panes.b);
  expect(state.panes.b).not.toBe(state.panes.c);
});
test('pane updates preserve other panes and prior state', () => {
  const original = setLayout(createWorkspace(initial), 'three-top');
  const next = updatePane(original, 'b', { ticker: 'SBER', timeframe: '5m', mode: 'line' });
  expect(next.panes.b).toEqual({ ticker: 'SBER', timeframe: '5m', mode: 'line' });
  expect(next.panes.a).toBe(original.panes.a);
  expect(next.panes.c).toBe(original.panes.c);
  expect(original.panes.b).toEqual(initial);
});
test('collapse and expand preserve hidden settings; active pane is visible', () => {
  let state = setLayout(createWorkspace(initial), 'three-left');
  state = updatePane(state, 'c', { ticker: 'GD1', timeframe: 'D', mode: 'bars' });
  state = activatePane(state, 'c');
  state = setLayout(state, 'two-columns');
  expect(state.active).toBe('a');
  expect(activatePane(state, 'c')).toBe(state);
  state = setLayout(state, 'single');
  state = setLayout(state, 'three-rows');
  expect(state.panes.c).toEqual({ ticker: 'GD1', timeframe: 'D', mode: 'bars' });
  expect(activatePane(state, 'c').active).toBe('c');
});
test('every layout round-trips with unique visible slots and valid active pane', () => {
  for (const layout of Object.keys(layouts) as WorkspaceLayout[]) {
    const state = setLayout(createWorkspace(initial), layout);
    expect(new Set(visiblePaneIds(layout)).size).toBe(visiblePaneIds(layout).length);
    expect(visiblePaneIds(layout)).toContain(state.active);
    expect(decodeWorkspace(JSON.parse(JSON.stringify(state)))).toEqual(state);
  }
});
test('invalid versions, layouts, panes and settings are rejected; decoded data is copied', () => {
  const state = createWorkspace(initial);
  for (const bad of [null, [], {}, { ...state, version: 2 }, { ...state, layout: 'constructor' },
    { ...state, active: 'b' }, { ...state, panes: { a: initial } },
    { ...state, panes: { ...state.panes, b: { ...initial, ticker: 'unknown' } } },
    { ...state, panes: { ...state.panes, c: { ...initial, timeframe: 'invalid-frame' } } },
    { ...state, panes: { ...state.panes, a: { ...initial, mode: 'unknown' } } }]) {
    expect(decodeWorkspace(bad)).toBeUndefined();
  }
  const copy = decodeWorkspace({ ...state, panes: { ...state.panes, a: { ...initial, extra: 1 } } });
  expect(copy).toEqual(state);
  expect(copy?.panes.a).not.toBe(state.panes.a);
});
