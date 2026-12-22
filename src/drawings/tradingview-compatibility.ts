import type { DrawingTool } from './model';

/**
 * Candidate counterparts from the documented Advanced Charts shape API.
 * This is NOT a parser for tradingview.com clipboard/save payloads.
 * A counterpart never implies compatible coordinates, properties or rendering.
 */
export const tradingViewCounterparts = {
  'trend-line': 'trend_line',
  'info-line': 'info_line',
  'horizontal-line': 'horizontal_line',
  'vertical-line': 'vertical_line',
  'cross-line': 'cross_line',
  arrow: 'arrow',
  circle: 'circle',
  triangle: 'triangle',
  ray: 'ray',
  rectangle: 'rectangle',
  'text-note': 'text_note',
  text: 'text',
  'price-note': 'price_note',
  comment: 'comment',
  'extended-line': 'extended',
  'horizontal-ray': 'horizontal_ray',
  'trend-angle': 'trend_angle',
  'rotated-rectangle': 'rotated_rectangle',
  path: 'path',
  ellipse: 'ellipse',
  brush: 'brush',
  'fib-retracement': 'fib_retracement',
  'fib-extension': 'fib_trend_ext',
  'fib-time-zones': 'fib_timezone',
  'fib-trend-time': 'fib_trend_time',
  'fib-circles': 'fib_circles',
  'fib-arcs': 'fib_speed_resist_arcs',
  'fib-fan': 'fib_speed_resist_fan',
  'fib-channel': 'fib_channel',
  channel: 'parallel_channel',
  pitchfork: 'pitchfork',
  'modified-schiff': 'modified_schiff_pitchfork',
  'flat-channel': 'flat_top_bottom',
  'disjoint-channel': 'disjoint_channel',
  ruler: null,
  'price-range': 'price_range',
  'date-range': 'date_range',
  'date-price-range': 'date_and_price_range',
  'long-position': 'long_position',
  'short-position': 'short_position',
  'range-volume': 'fixed_range_volume_profile',
  'elliott-impulse': 'elliott_impulse_wave',
  'elliott-correction': 'elliott_correction',
  'elliott-triangle': 'elliott_triangle_wave',
  'elliott-double': 'elliott_double_combo',
  'elliott-triple': 'elliott_triple_combo',
} as const satisfies Record<DrawingTool, string | null>;

export type CompatibilityAssessment =
  | { status: 'unverified'; candidate: DrawingTool }
  | { status: 'unsupported' };

const candidates = new Map<string, DrawingTool>();
for (const [tool, shape] of Object.entries(tradingViewCounterparts)) {
  if (shape !== null) candidates.set(shape, tool as DrawingTool);
}

/** Classification only: never authorizes import or writes to a drawing document. */
export function assessTradingViewShape(shape: unknown): CompatibilityAssessment {
  const candidate = typeof shape === 'string' ? candidates.get(shape) : undefined;
  return candidate === undefined ? { status: 'unsupported' } : { status: 'unverified', candidate };
}
