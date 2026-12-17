import { moveTicker } from '../data/instrument-display';
import type { Preferences } from '../data/market-storage';

// Pointer Events поддерживают палец; захват включён только на ручке в режиме редактирования.
export function installTickerOrder(results: HTMLElement, preferences: Preferences, save: () => void, render: () => void) {
  let drag: { pointer: number; ticker: string; handle: HTMLElement; original: string[] | undefined } | undefined;
  let y = 0, frame = 0;
  function move() {
    if (!drag) return;
    const bounds = results.getBoundingClientRect();
    if (y < bounds.top + 36) results.scrollTop -= 8;
    if (y > bounds.bottom - 36) results.scrollTop += 8;
    const row = [...results.querySelectorAll<HTMLElement>('li[data-ticker]')].find(item => {
      const box = item.getBoundingClientRect();
      return y >= box.top && y <= box.bottom;
    });
    if (row?.dataset.ticker && row.dataset.ticker !== drag.ticker) {
      preferences.tickerOrder = moveTicker(preferences.tickerOrder, drag.ticker, row.dataset.ticker);
      const active = drag.handle.closest('li')!;
      const siblings = [...results.children];
      if (siblings.indexOf(active) < siblings.indexOf(row)) row.after(active); else row.before(active);
      // При переносе узла DOM браузер сбрасывает захват: восстанавливаем после вставки.
      drag.handle.setPointerCapture(drag.pointer);
    }
    frame = requestAnimationFrame(move);
  }
  function finish(cancel: boolean) {
    if (!drag) return;
    if (cancel) preferences.tickerOrder = drag.original;
    else save();
    const previous = drag;
    drag = undefined;
    cancelAnimationFrame(frame);
    if (previous.handle.hasPointerCapture(previous.pointer)) previous.handle.releasePointerCapture(previous.pointer);
    render();
  }
  results.addEventListener('pointerdown', event => {
    const handle = (event.target as HTMLElement).closest<HTMLElement>('.ticker-drag');
    if (!handle || drag || event.button !== 0) return;
    event.preventDefault();
    drag = { pointer: event.pointerId, ticker: handle.closest<HTMLElement>('li')!.dataset.ticker!, handle, original: preferences.tickerOrder?.slice() };
    y = event.clientY;
    handle.setPointerCapture(event.pointerId);
    handle.closest('li')!.classList.add('dragging');
    frame = requestAnimationFrame(move);
  });
  results.addEventListener('pointermove', event => { if (drag?.pointer === event.pointerId) y = event.clientY; });
  results.addEventListener('pointerup', event => { if (drag?.pointer === event.pointerId) finish(false); });
  results.addEventListener('pointercancel', event => { if (drag?.pointer === event.pointerId) finish(true); });
  results.addEventListener('lostpointercapture', () => finish(true));
  results.addEventListener('keydown', event => {
    const handle = (event.target as HTMLElement).closest<HTMLElement>('.ticker-drag');
    if (!handle || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const row = handle.closest<HTMLElement>('li')!;
    const next = event.key === 'ArrowUp' ? row.previousElementSibling : row.nextElementSibling;
    const target = (next as HTMLElement | null)?.dataset.ticker;
    if (!target) return;
    preferences.tickerOrder = moveTicker(preferences.tickerOrder, row.dataset.ticker!, target);
    save(); render();
    results.querySelector<HTMLElement>(`[data-ticker="${row.dataset.ticker}"] .ticker-drag`)?.focus();
  });
  return () => finish(true);
}
