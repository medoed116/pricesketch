import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
const read = (path: string) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
describe('fullscreen mobile dialog layout', () => {
  test('ticker is a separate row and all five input pairs follow the agreed order', () => {
    const source = read('src/ui/position-manager.ts');
    const grid = source.split('<div class="position-grid">')[1].split('</div>')[0];
    expect(Array.from(grid.matchAll(/(?:input|select|output) id="([^"]+)"/g), m => m[1])).toEqual([
      'position-ticker', 'position-entry-price', 'position-direction',
      'position-qty', 'position-opened-at', 'position-tick-value', 'position-tick-size',
      'position-go', 'position-lot-size', 'position-exchange-fee', 'position-broker-pct',
    ]);
    expect(grid).toContain('class="position-ticker-row"');
    expect(read('src/ui/position-manager.css')).toContain('.position-ticker-row { grid-column: 1 / -1; }');
  });
  test('common dialog strip and viewport are shared, including the position tabs', () => {
    const css = read('src/ui/dialog-chrome.css');
    expect(css).toContain('--dialog-strip-height: 43px');
    expect(css).toContain('--dialog-icon-size: 34px');
    expect(css).toContain('dialog[open]:has(> .debug-heading)');
    expect(css).toContain('height: var(--dialog-visual-height, 100dvh)');
    expect(css).toContain('order: 99 !important');
    expect(css).toContain('height: var(--dialog-strip-height)');
    expect(read('src/main.ts')).toContain("window.visualViewport?.addEventListener('resize', syncDialogViewport)");
  });
});
