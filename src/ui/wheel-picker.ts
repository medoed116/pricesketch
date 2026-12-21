import { installWheelTrace, startWheelTrace, wheelTrace, markWheelTraceOpened, endWheelTrace, traceWheelPaint } from './wheel-diagnostics';

export interface WheelItem { value: string; label: string }

// Координата колеса принадлежит приложению, а не нативному scrollTop WebKit.
export function installWheelPicker(opener: HTMLElement, items: () => WheelItem[], current: () => string, choose: (value: string) => void) {
  installWheelTrace();
  const trace = (message: string) => wheelTrace(opener.id, message);
  const dialog = document.createElement('dialog');
  dialog.className = 'wheel-picker';
  dialog.setAttribute('aria-label', opener.getAttribute('aria-label') || 'Выбор');
  const list = document.createElement('div');
  list.className = 'wheel-list';
  const close = document.createElement('button');
  close.type = 'button'; close.className = 'wheel-close'; close.textContent = '×'; close.setAttribute('aria-label', 'Закрыть');
  dialog.append(list, close); document.body.append(dialog);
  const rowHeight = 42, slop = 8;
  let values: WheelItem[] = [], position = 0, suppressClick = false;
  let frame: number | undefined, hold: number | undefined;
  type Gesture = { source: 'opener' | 'list'; input: 'touch' | 'pointer'; id: number; y: number; origin: number; moved: boolean; aborted: boolean; row?: number };
  let gesture: Gesture | undefined;
  const rows = Array.from({ length: 9 }, (_, i) => {
    const button = document.createElement('button'); button.type = 'button'; button.dataset.offset = String(i - 4);
    button.addEventListener('click', () => { if (!gesture && !suppressClick) commit(Math.round(position) + i - 4); });
    list.append(button); return button;
  });
  const wrap = (n: number) => ((n % values.length) + values.length) % values.length;
  function paint() {
    frame = undefined;
    if (!values.length || !dialog.open) return;
    const center = Math.round(position);
    list.dataset.position = String(position);
    rows.forEach((row, i) => {
      const offset = i - 4, distance = center + offset - position;
      row.textContent = values[wrap(center + offset)].label;
      row.style.transform = `translateY(${105 + distance * rowHeight}px)`;
      row.style.opacity = String(Math.max(.15, 1 - Math.abs(distance) * .24));
      row.setAttribute('aria-selected', String(offset === 0));
    });
    traceWheelPaint(opener.id, position, list, rows[4]);
  }
  function redraw() { if (frame === undefined) frame = requestAnimationFrame(paint); }
  function flush() { if (frame !== undefined) cancelAnimationFrame(frame); paint(); }
  function stop() { clearTimeout(hold); hold = undefined; if (frame !== undefined) cancelAnimationFrame(frame); frame = undefined; gesture = undefined; }
  function hide() { stop(); if (dialog.open) dialog.close(); delete dialog.dataset.touchHold; }
  function commit(index = Math.round(position)) {
    if (!dialog.open || !values.length) return;
    const value = values[wrap(index)].value;
    trace('commit index=' + wrap(index) + ' changed=' + Number(value !== current()));
    hide(); if (value !== current()) choose(value);
  }
  function open(g: Gesture) {
    if (gesture !== g || g.aborted) return;
    values = items(); if (!values.length) { g.aborted = true; return; }
    position = Math.max(0, values.findIndex(v => v.value === current())); g.origin = position;
    suppressClick = true;
    markWheelTraceOpened(opener.id);
    trace('open index=' + position + ' count=' + values.length);
    // Не меняем фокус и не включаем modal top layer во время контакта.
    dialog.dataset.touchHold = 'true'; dialog.setAttribute('open', ''); flush();
  }
  function modal() {
    if (!dialog.open || dialog.dataset.touchHold !== 'true') return;
    dialog.removeAttribute('open'); delete dialog.dataset.touchHold; dialog.showModal(); flush();
  }
  function begin(source: Gesture['source'], input: Gesture['input'], id: number, y: number, row?: number) {
    if (gesture || (source === 'opener' ? dialog.open : !dialog.open)) return false;
    suppressClick = false;
    const g: Gesture = { source, input, id, y, origin: position, moved: false, aborted: false, row };
    gesture = g;
    if (source === 'opener') startWheelTrace(opener.id, opener, y);
    trace('begin ' + source + ' ' + input + ' id=' + id);
    if (source === 'opener') hold = window.setTimeout(() => open(g), 400);
    return true;
  }
  function move(y: number) {
    const g = gesture; if (!g) return;
    const delta = g.y - y;
    trace('move dy=' + delta.toFixed(2) + ' open=' + Number(dialog.open));
    if (!dialog.open) { if (Math.abs(delta) > slop) { clearTimeout(hold); g.aborted = true; suppressClick = true; } return; }
    g.moved ||= Math.abs(delta) > slop;
    position = g.origin + delta / rowHeight; redraw();
  }
  function finish(cancelled: boolean, y?: number) {
    const g = gesture; if (!g) return;
    trace('finish cancelled=' + Number(cancelled) + ' dy=' + (y === undefined ? '-' : (g.y - y).toFixed(2)));
    if (!cancelled && y !== undefined) move(y);
    const opened = dialog.open;
    stop();
    if (cancelled) {
      suppressClick = true;
      if (opened) { position = g.origin; flush(); modal(); }
      endWheelTrace(opener.id, 'cancelled');
      return;
    }
    if (!opened) {
      endWheelTrace(opener.id, 'before-open');
      if (g.input === 'touch' && !g.aborted) { suppressClick = false; opener.click(); }
      return;
    }
    suppressClick = true;
    if (g.moved) { flush(); commit(); }
    else if (g.source === 'list' && g.row !== undefined) commit(Math.round(g.origin) + g.row);
    else { position = g.origin; flush(); modal(); }
    endWheelTrace(opener.id, g.moved ? 'release-moved' : 'release-still');
  }
  const rowOffset = (target: EventTarget | null) => {
    const row = target instanceof Element ? target.closest<HTMLButtonElement>('[data-offset]') : null;
    return row && list.contains(row) ? Number(row.dataset.offset) : undefined;
  };
  function wire(target: HTMLElement, source: Gesture['source']) {
    target.addEventListener('touchstart', event => {
      if (gesture) { if (event.cancelable) event.preventDefault(); return; }
      const t = event.changedTouches[0];
      if (event.touches.length === 1 && t && begin(source, 'touch', t.identifier, t.clientY, rowOffset(event.target))) {
        if (event.cancelable) event.preventDefault();
      }
    }, { passive: false });
    target.addEventListener('pointerdown', event => {
      if (event.pointerType === 'touch' || !event.isPrimary || event.button !== 0) return;
      if (begin(source, 'pointer', event.pointerId, event.clientY, rowOffset(event.target))) target.setPointerCapture(event.pointerId);
    });
    target.addEventListener('contextmenu', event => event.preventDefault());
    target.addEventListener('selectstart', event => event.preventDefault());
  }
  wire(opener, 'opener'); wire(list, 'list');
  const changed = (event: TouchEvent) => gesture?.input === 'touch' ? Array.from(event.changedTouches).find(t => t.identifier === gesture?.id) : undefined;
  window.addEventListener('touchmove', event => { const t = changed(event); if (t) { if (event.cancelable) event.preventDefault(); move(t.clientY); } else if (gesture) trace('touchmove unmatched input=' + gesture.input + ' id=' + gesture.id); }, { capture: true, passive: false });
  window.addEventListener('touchend', event => { const t = changed(event); if (t) { if (event.cancelable) event.preventDefault(); finish(false, t.clientY); } }, { capture: true, passive: false });
  window.addEventListener('touchcancel', event => {
    if (gesture?.input === 'touch' && (changed(event) || !Array.from(event.touches).some(t => t.identifier === gesture?.id))) finish(true);
  }, true);
  const activePointer = (event: PointerEvent) => gesture?.input === 'pointer' && gesture.id === event.pointerId;
  window.addEventListener('pointermove', event => { if (activePointer(event)) move(event.clientY); }, true);
  window.addEventListener('pointerup', event => { if (activePointer(event)) finish(false, event.clientY); }, true);
  window.addEventListener('pointercancel', event => { if (activePointer(event)) finish(true); }, true);
  opener.addEventListener('click', event => {
    if (suppressClick) { event.preventDefault(); event.stopImmediatePropagation(); suppressClick = false; }
  }, true);
  list.addEventListener('wheel', event => { if (!gesture) { event.preventDefault(); position += event.deltaY / rowHeight; suppressClick = false; redraw(); } }, { passive: false });
  dialog.addEventListener('keydown', event => {
    if (gesture) return;
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') { event.preventDefault(); position = Math.round(position) + (event.key === 'ArrowDown' ? 1 : -1); flush(); }
    else if (event.key === 'Enter' && event.target !== close) { event.preventDefault(); commit(); }
  });
  close.addEventListener('click', () => { hide(); endWheelTrace(opener.id, 'close-button'); });
  dialog.addEventListener('close', () => { trace('dialog close open=' + Number(dialog.open)); if (!dialog.open) { stop(); endWheelTrace(opener.id, 'dialog-close'); } });
  document.addEventListener('visibilitychange', () => { if (document.hidden && gesture) { hide(); endWheelTrace(opener.id, 'hidden'); } });
}
