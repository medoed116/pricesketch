import type { Drawing, DrawingDocument } from './model';

/** Заменяет только принадлежащие портфелю линии. Пользовательские и legacy PR142 связи не трогает. */
export function reconcilePositionProjection(document: DrawingDocument, desiredLines: readonly Drawing[]): DrawingDocument {
  const owned = (line: Drawing) => line.type === 'info-line' && line.positionLink?.projectionOwner === 'portfolio';
  const ids = new Set<string>();
  for (const line of desiredLines) {
    if (!owned(line) || ids.has(line.id)) throw new Error('Projection lines must have unique IDs and portfolio ownership');
    ids.add(line.id);
  }
  const retained = document.lines.filter(line => !owned(line));
  const lines = [...retained, ...desiredLines];
  if (lines.length === document.lines.length && lines.every((line, index) => line === document.lines[index])) return document;
  return { ...document, lines };
}
