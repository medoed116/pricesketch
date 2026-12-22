import { createDrawing, drawingTools, editDocument, isAnnotation, stepHistory } from './model';
import type { Drawing, DrawingDocument, DrawingPoint, LineStyle } from './model';
import { steps, validAnchors } from './placement';

// Non-financial drawing tools, including variable-anchor and annotation flows.
export const auxiliaryToolGroups = {
  'Линии': ['trend-line', 'ray', 'extended-line', 'trend-angle', 'horizontal-line', 'horizontal-ray', 'vertical-line', 'cross-line'],
  'Каналы и вилы': ['channel', 'flat-channel', 'disjoint-channel', 'pitchfork', 'modified-schiff'],
  'Фибоначчи': ['fib-retracement', 'fib-extension', 'fib-channel', 'fib-time-zones', 'fib-fan', 'fib-trend-time', 'fib-circles', 'fib-arcs'],
  'Волны Эллиотта': ['elliott-impulse', 'elliott-correction', 'elliott-triangle', 'elliott-double', 'elliott-triple'],
  'Фигуры': ['arrow', 'rectangle', 'rotated-rectangle', 'circle', 'ellipse', 'triangle', 'path', 'brush'],
  'Текст': ['text', 'text-note', 'price-note', 'comment'],
  'Измерения': ['ruler', 'price-range', 'date-range', 'date-price-range', 'range-volume'],
} as const;
export type AuxiliaryTool = typeof auxiliaryToolGroups[keyof typeof auxiliaryToolGroups][number];
export const auxiliaryTools = Object.fromEntries(Object.values(auxiliaryToolGroups).flat().map(tool => [tool, drawingTools[tool]])) as Record<AuxiliaryTool, string>;
export type AuxiliaryDrawingCommand = { readonly tool: AuxiliaryTool; readonly points: readonly DrawingPoint[]; readonly text?: string };
export const maxAuxiliaryStrokePoints = 1024;
export const variableAuxiliaryAnchors = (tool: AuxiliaryTool) => tool === 'path' || tool === 'brush';
export const auxiliaryPointCount = (tool: AuxiliaryTool) => steps[tool].length;

/** The primary engine calls this against its CURRENT document, never a stale copy
 * from another chart. Preserve the existing document and normal undo history. */
export function appendAuxiliaryDrawing(document: DrawingDocument, command: AuxiliaryDrawingCommand): DrawingDocument | undefined {
  const { tool, points } = command;
  if (!Object.hasOwn(auxiliaryTools, tool) ||
      (variableAuxiliaryAnchors(tool) ? points.length < 2 || points.length > maxAuxiliaryStrokePoints : points.length !== auxiliaryPointCount(tool)) ||
      !points.every(point => Number.isFinite(point.time) && Number.isFinite(point.price)) ||
      !validAnchors(tool, points) ||
      (variableAuxiliaryAnchors(tool) && points.some((p,i) => i > 0 && p.time === points[i-1].time && p.price === points[i-1].price))) return undefined;
  const copied = points.map(point => ({ ...point }));
  let line: Drawing;
  if (isAnnotation(tool)) {
    const text = command.text?.trim() ?? '';
    if (text.length > 160 || (!text && tool !== 'price-note')) return undefined;
    line = createDrawing(tool, copied, text);
  } else {
    if (command.text !== undefined) return undefined;
    line = createDrawing(tool, copied);
  }
  return editDocument(document, [...document.lines, line]);
}

export type AuxiliaryEditCommand =
  | { readonly kind: 'move'; readonly expected: Drawing; readonly points: readonly DrawingPoint[] }
  | { readonly kind: 'delete'; readonly expected: Drawing }
  | { readonly kind: 'text'; readonly expected: Drawing; readonly text: string }
  | { readonly kind: 'style'; readonly expected: Drawing; readonly style: LineStyle; readonly label: string }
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
  if (command.kind === 'text') {
    const text = command.text.trim();
    if (!('text' in current) || !text || text.length > 160 || current.text === text) return undefined;
    return editDocument(document, document.lines.map(line => line === current ? {...current, text} : line));
  }
  if (command.kind === 'style') {
    const {color,width,dash}=command.style;
    const label=command.label.trim();
    if (!/^#[0-9a-f]{6}$/i.test(color) || ![1,2,3,4,5].includes(width) ||
        !['solid','dashed','dotted'].includes(dash) || label.length>160) return undefined;
    if (equal(current.style,command.style) && (current.label??'')===label) return undefined;
    const style:LineStyle={color,width,dash};
    return editDocument(document,document.lines.map(line=>line===current?{...line,style,label:label||undefined}:line));
  }
  const points = command.points;
  if (points.length !== current.points.length || !points.every(p => Number.isFinite(p.time) && Number.isFinite(p.price)) ||
      !validAnchors(current.type, points) || equal(current.points, points)) return undefined;
  return editDocument(document, document.lines.map(line => line === current ? { ...line, points: points.map(p => ({...p})) } : line));
}
