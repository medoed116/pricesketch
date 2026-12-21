import { createDrawing, editDocument } from './model';
import type { DrawingDocument, DrawingPoint } from './model';
import { validAnchors } from './placement';

export const auxiliaryTools = {
  'trend-line': 'Линия тренда',
  'horizontal-line': 'Горизонтальная линия',
  'vertical-line': 'Вертикальная линия',
  rectangle: 'Прямоугольник',
} as const;
export type AuxiliaryTool = keyof typeof auxiliaryTools;
export type AuxiliaryDrawingCommand = { readonly tool: AuxiliaryTool; readonly points: readonly DrawingPoint[] };
export const auxiliaryPointCount = (tool: AuxiliaryTool) => tool === 'horizontal-line' || tool === 'vertical-line' ? 1 : 2;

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
