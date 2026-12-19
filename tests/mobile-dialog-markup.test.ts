import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const timezone = readFileSync(new URL('../src/chart/display-time-selector.ts', import.meta.url), 'utf8');

function dialog(id: string): string {
  const start = html.indexOf(`id="${id}"`);
  expect(start).toBeGreaterThan(-1);
  const end = html.indexOf('</dialog>', start);
  expect(end).toBeGreaterThan(start);
  return html.slice(start, end);
}

describe('mobile dialog footer regression', () => {
  test.each([
    ['chart-types', 'chart-types-title'],
    ['about-dialog', 'about-title'],
  ])('%s has exactly one title and one close control in its footer', (id, title) => {
    const markup = dialog(id);
    expect(markup.match(new RegExp(`id="${title}"`, 'g'))).toHaveLength(1);
    expect(markup.match(/class="debug-close"/g)).toHaveLength(1);
    expect(markup).not.toContain('\\\\n');
    expect(markup).toMatch(/<footer class="debug-heading dialog-bottom-heading">/);
    expect(markup.indexOf('<footer')).toBeGreaterThan(markup.indexOf('<div'));
  });

  test('timezone is inserted immediately before the chart footer', () => {
    expect(timezone).toContain("host?.insertBefore(label,footer)");
    expect(timezone).toContain("host?.querySelector('.dialog-bottom-heading')");
  });
});
