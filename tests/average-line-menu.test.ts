import { test, expect } from 'bun:test';
import { readFileSync } from 'node:fs';
const read = (path: string) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
test('duplicate drawing toggle and its DOM references are removed', () => {
  for (const path of ['src/ui/drawing-dialogs.html', 'src/ui/drawing-sheets.css', 'src/drawings/tools.ts']) {
    expect(read(path)).not.toContain('drawing-average-entry-line');
  }
  expect(read('src/ui/drawing-dialogs.html')).toContain('id="drawing-visibility"');
  expect(read('src/ui/drawing-dialogs.html')).toContain('id="drawing-magnet"');
});
test('position manager retains persisted average line control and chart bridge', () => {
  const manager = read('src/ui/position-manager.ts');
  expect(manager).toContain('id="position-average-line"');
  expect(manager).toContain("byId<HTMLInputElement>('position-average-line').onchange");
  expect(manager).toContain('chart.setShowAverageEntryLine(value)');
  expect(manager).toContain('chart.setShowAverageEntryLine(state.settings.showAverageEntryLine)');
  expect(read('src/chart/candlesticks.ts')).toContain('setShowAverageEntryLine: drawings.setShowAverageEntryLine');
  const engine = read('src/drawings/engine.ts');
  expect(engine).toContain('setShowAverageEntryLine(value: boolean): void');
  expect(engine).toContain("showAverageEntryLine && !isHidden('positions')");
  expect(engine).toContain('saveShowAverageEntryLine(value); render();');
});
