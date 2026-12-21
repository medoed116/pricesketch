import { fibonacciLevels, isFibonacci, normaliseFibonacciLevels, validFibonacciOptions } from './fibonacci';
import type { FibonacciOptions } from './fibonacci';
import type { Appearance } from './appearance';
import { degrees } from './degree';
import { isWave } from './elliott';
import type { Drawing, LineStyle } from './model';
import { projectShape, translateDrawing } from './shapes';
import type { Transform } from './shapes';

export function editingActions(
  activeLine: () => Drawing | undefined, lines: () => readonly Drawing[],
  replace: (line: Drawing) => void, commit: (lines: readonly Drawing[]) => void,
  add: (line: Drawing) => void, clear: () => void, project: () => Transform | undefined,
  openNote: (text: string, save: (text: string) => void) => void,
  removePositionProjection?: (line: Drawing) => void,
) {
  return {
    appearance(value: Appearance) {
      const line = activeLine();
      if (line && !line.locked) replace({ ...line, appearance: { ...line.appearance, ...value } });
    },
    degree(value: number) {
      const line = activeLine();
      if (line && !line.locked && isWave(line.type)) replace({ ...line, degree: degrees[value] ? value : undefined });
    },
    connectingLines(enabled: boolean) {
      const line = activeLine();
      if (line && !line.locked && isWave(line.type) && (line.connectingLines !== false) !== enabled)
        replace({ ...line, connectingLines: enabled });
    },
    editNote() {
      const note = activeLine();
      if (!note || !('text' in note) || note.locked) return;
      openNote(note.text, text => {
        if (text !== note.text && activeLine() === note) replace({ ...note, text });
      });
    },
    label(text: string) {
      const line = activeLine();
      if (line && !line.locked && text !== (line.label ?? '')) replace({ ...line, label: text });
    },
    fibonacci(value: FibonacciOptions) {
      const line = activeLine();
      if (line && !line.locked && isFibonacci(line) && validFibonacciOptions(value)) replace({ ...line, fibonacci: value });
    },
    levels(values: number[]) {
      const line = activeLine();
      const levels=normaliseFibonacciLevels(values);
      if (!line||line.locked||!isFibonacci(line)||!levels) return;
      const previous=fibonacciLevels(line);
      if (levels.length===previous.length&&levels.every((n,i)=>n===previous[i])) return;
      replace({ ...line, levels });
    },
    remove() {
      const line = activeLine();
      if (!line || line.locked) return;
      if (line.type === 'info-line' && line.positionLink?.projectionOwner === 'portfolio' && removePositionProjection) {
        removePositionProjection(line);
        return;
      }
      clear();
      commit(lines().filter(value => value !== line));
    },
    duplicate() {
      const line = activeLine();
      if (!line) return;
      const transform = project();
      const shape = transform && projectShape(line, transform);
      const copy = shape && transform ? translateDrawing({ shape }, transform, 18, 18) : line;
      add(copy.type === 'info-line'
        ? { ...copy, id: crypto.randomUUID(), locked: false, alert: undefined, positionLink: undefined }
        : { ...copy, id: crypto.randomUUID(), locked: false, alert: undefined });
    },
    lock() {
      const line = activeLine();
      if (line) replace({ ...line, locked: !line.locked });
    },
    style(value: Partial<LineStyle>) {
      const line = activeLine();
      if (!line || line.locked) return;
      const style = { ...line.style, ...value };
      if (style.color === line.style.color && style.width === line.style.width && style.dash === line.style.dash) return;
      replace({ ...line, style });
    },
  };
}
