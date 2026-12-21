import { findInstrument, timeframes } from '../data/instruments';
import type { Instrument, Timeframe } from '../data/instruments';

export const paneIds = ['a', 'b', 'c'] as const;
export type PaneId = typeof paneIds[number];
export const chartModes = ['candles', 'bars', 'line', 'footprint'] as const;
export type ChartMode = typeof chartModes[number];
export const layouts = {
  single: ['a'],
  'two-rows': ['a', 'b'],
  'two-columns': ['a', 'b'],
  'three-rows': ['a', 'b', 'c'],
  'three-columns': ['a', 'b', 'c'],
  'three-top': ['a', 'b', 'c'],
  'three-left': ['a', 'b', 'c'],
} as const satisfies Record<string, readonly PaneId[]>;
export type WorkspaceLayout = keyof typeof layouts;
export interface PaneSettings {
  readonly ticker: Instrument['ticker'];
  readonly timeframe: Timeframe;
  readonly mode: ChartMode;
}
export interface ChartWorkspace {
  readonly version: 1;
  readonly layout: WorkspaceLayout;
  readonly active: PaneId;
  /** Hidden slots retain their settings, not live renderer resources. */
  readonly panes: Readonly<Record<PaneId, PaneSettings>>;
}
export function createWorkspace(initial: PaneSettings): ChartWorkspace {
  return { version: 1, layout: 'single', active: 'a', panes: {
    a: { ...initial }, b: { ...initial }, c: { ...initial },
  } };
}
export function visiblePaneIds(layout: WorkspaceLayout): readonly PaneId[] {
  return layouts[layout];
}
export function setLayout(state: ChartWorkspace, layout: WorkspaceLayout): ChartWorkspace {
  if (state.layout === layout) return state;
  return { ...state, layout, active: visiblePaneIds(layout).includes(state.active) ? state.active : 'a' };
}
export function activatePane(state: ChartWorkspace, pane: PaneId): ChartWorkspace {
  return state.active === pane || !visiblePaneIds(state.layout).includes(pane)
    ? state : { ...state, active: pane };
}
export function updatePane(state: ChartWorkspace, pane: PaneId, patch: Partial<PaneSettings>): ChartWorkspace {
  const previous = state.panes[pane];
  const next = { ...previous, ...patch };
  if (!validPane(next)) return state;
  if (previous.ticker === next.ticker && previous.timeframe === next.timeframe && previous.mode === next.mode) return state;
  return { ...state, panes: { ...state.panes, [pane]: copyPane(next) } };
}
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function validPane(value: unknown): value is PaneSettings {
  return record(value) && typeof value.ticker === 'string' && !!findInstrument(value.ticker)
    && typeof value.timeframe === 'string' && timeframes.includes(value.timeframe as Timeframe)
    && typeof value.mode === 'string' && chartModes.includes(value.mode as ChartMode);
}
function copyPane(value: PaneSettings): PaneSettings {
  return { ticker: value.ticker, timeframe: value.timeframe, mode: value.mode };
}
/** All-or-nothing validation, without I/O or side effects. */
export function decodeWorkspace(value: unknown): ChartWorkspace | undefined {
  if (!record(value) || value.version !== 1 || typeof value.layout !== 'string'
    || !Object.prototype.hasOwnProperty.call(layouts, value.layout)
    || !record(value.panes)) return;
  const layout = value.layout as WorkspaceLayout;
  const active = value.active as PaneId;
  if (!visiblePaneIds(layout).includes(active)) return;
  const { a, b, c } = value.panes;
  if (!validPane(a) || !validPane(b) || !validPane(c)) return;
  return { version: 1, layout, active, panes: { a: copyPane(a), b: copyPane(b), c: copyPane(c) } };
}
