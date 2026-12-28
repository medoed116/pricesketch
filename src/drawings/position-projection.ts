import type { Drawing, DrawingDocument } from './model';
import type { TradeJournalEntry } from '../storage/position-portfolio';

/** A slice can explicitly override its parent position's hidden state. */
export function isJournalSliceVisible(slice: Pick<TradeJournalEntry, 'positionId' | 'drawingVisibility'>,
  hiddenPositionIds: ReadonlySet<string>): boolean {
  if (slice.drawingVisibility === 'hidden') return false;
  return !hiddenPositionIds.has(slice.positionId) || slice.drawingVisibility === 'visible';
}

/** Заменяет только принадлежащие портфелю линии. Пользовательские и legacy PR142 связи не трогает. */
export function reconcilePositionProjection(
  document: DrawingDocument, desiredLines: readonly Drawing[], promoteLineIds: ReadonlySet<string> = new Set(),
): DrawingDocument {
  const owned = (line: Drawing) => line.type === 'info-line' && line.positionLink?.projectionOwner === 'portfolio';
  const existingById = new Map<string, Drawing>();
  for (const line of document.lines) {
    if (existingById.has(line.id)) throw new Error(`Drawing document contains duplicate ID: ${line.id}`);
    existingById.set(line.id, line);
  }
  const ids = new Set<string>();
  for (const line of desiredLines) {
    if (!owned(line) || ids.has(line.id)) throw new Error('Projection lines must have unique IDs and portfolio ownership');
    ids.add(line.id);
  }
  for (const id of promoteLineIds) {
    const old = existingById.get(id);
    if (!ids.has(id) || old?.type !== 'info-line' || owned(old)) {
      throw new Error(`Only an existing unowned data line can be explicitly promoted: ${id}`);
    }
  }
  for (const line of desiredLines) {
    const old = existingById.get(line.id);
    if (old && !owned(old) && !promoteLineIds.has(line.id)) {
      throw new Error(`Projection ID collides with an unowned drawing: ${line.id}`);
    }
  }
  const retained = document.lines.filter(line => !owned(line) && !promoteLineIds.has(line.id));
  const lines = [...retained, ...desiredLines];
  const resultIds = new Set<string>();
  for (const line of lines) {
    if (resultIds.has(line.id)) throw new Error(`Projection would create duplicate ID: ${line.id}`);
    resultIds.add(line.id);
  }
  if (lines.length === document.lines.length && lines.every((line, index) => line === document.lines[index])) return document;
  return { ...document, lines };
}
