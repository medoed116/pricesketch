import { createDrawing, drawingTools, editDocument, stepHistory } from './model';
import type { Drawing, DrawingDocument, DrawingPoint } from './model';
import { steps, validAnchors } from './placement';

// Only fixed-anchor, non-financial tools. Text, brush and path need their own interaction flows.
export const auxiliaryToolGroups = {
  'Линии': ['trend-line', 'ray', 'extended-line', 'trend-angle', 'horizontal-line', 'horizontal-ray', 'vertical-line', 'cross-line'],
  'Каналы и вилы': ['channel', 'flat-channel', 'disjoint-channel', 'pitchfork', 'modified-schiff'],
  'Фибоначчи': ['fib-retracement', 'fib-extension', 'fib-channel', 'fib-time-zones', 'fib-fan', 'fib-trend-time', 'fib-circles', 'fib-arcs'],
  'Волны Эллиотта': ['elliott-impulse', 'elliott-correction', 'elliott-triangle', 'elliott-double', 'elliott-triple'],
  'Фигуры': ['arrow', 'rectangle', 'rotated-rectangle', 'circle', 'ellipse', 'triangle'],
  'Измерения': ['ruler', 'price-range', 'date-range', 'date-price-range', 'range-volume'],
} as const;
export type AuxiliaryTool = typeof auxiliaryToolGroups[keyof typeof auxiliaryToolGroups][number];
export const auxiliaryTools = Object.fromEntries(Object.values(auxiliaryToolGroups).flat().map(tool => [tool, drawingTools[tool]])) as Record<AuxiliaryTool, string>;
export type AuxiliaryDrawingCommand = { readonly tool: AuxiliaryTool; readonly points: readonly DrawingPoint[] };
export const auxiliaryPointCount = (tool: AuxiliaryTool) => steps[tool].length;

/** The primary engine calls this against its CURRENT document, never a stale copy
 * from another chart. Preserve the existing document and normal undo history. */
export function appendAuxiliaryDrawing(document: DrawingDocument, command: AuxiliaryDrawingCommand): DrawingDocument | undefined {
  const { tool, points } = command;
  if (!Object.hasOwn(auxiliaryTools, tool) || points.length !== auxiliaryPointCount(tool) ||
      !points.every(point => Number.isFinite(point.time) && Number.isFinite(point.price)) ||
      !validAnchors(tool, points)) return undefined;
  const line = createDrawing(tool, points.map(point => ({ ...point })));
  return editDocument(document, [...document.lines, line]);
}

export type AuxiliaryEditCommand =
  | { readonly kind: 'move'; readonly expected: Drawing; readonly points: readonly DrawingPoint[] }
  | { readonly kind: 'delete'; readonly expected: Drawing }
  | { readonly kind: 'undo' | 'redo' };

export function canEditAuxiliaryDrawing(line: Drawing): boolean {
  return Object.hasOwn(auxiliaryTools, line.type) && !line.locked && !line.alert;
}

const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Work against the current owner document. Reject stale edits, locked or
 * alert-bearing drawings, and history steps affecting any protected objects. */
export function applyAuxiliaryEdit(document: DrawingDocument, command: AuxiliaryEditCommand): DrawingDocument | undefined {
  if (command.kind === 'undo' || command.kind === 'redo') {
    const next = stepHistory(document, command.kind);
    if (next === document) return undefined;
    const protectedLines = (lines: readonly Drawing[]) => lines.filter(line => !canEditAuxiliaryDrawing(line));
    return equal(protectedLines(document.lines), protectedLines(next.lines)) ? next : undefined;
  }
  if (!('expected' in command)) return undefined;
  const current = document.lines.find(line => line.id === command.expected.id);
  if (!current || !canEditAuxiliaryDrawing(current) || !equal(current, command.expected)) return undefined;
  if (command.kind === 'delete') return editDocument(document, document.lines.filter(line => line !== current));
  const points = command.points;
  if (points.length !== current.points.length || !points.every(p => Number.isFinite(p.time) && Number.isFinite(p.price)) ||
      !validAnchors(current.type, points) || equal(current.points, points)) return undefined;
  return editDocument(document, document.lines.map(line => line === current ? { ...line, points: points.map(p => ({...p})) } : line));
}
