export interface WheelItem { value: string; label: string }

export function installWheelPicker(opener: HTMLElement, items: () => WheelItem[], current: () => string, choose: (value: string) => void) {
  const dialog = document.createElement('dialog');
  dialog.className = 'wheel-picker';
  dialog.addEventListener('selectstart', event => event.preventDefault());
  dialog.addEventListener('contextmenu', event => event.preventDefault());
  dialog.setAttribute('aria-label', opener.getAttribute('aria-label') || 'Выбор');
  const list = document.createElement('div');
  list.className = 'wheel-list';
  const close = document.createElement('button');
  close.className = 'wheel-close'; close.textContent = '×'; close.setAttribute('aria-label', 'Закрыть');
  close.onclick = () => dialog.close();
  dialog.append(list, close); document.body.append(dialog);
  let values: WheelItem[] = [], index = 0, opening = false, suppress = false;
  let hold: number | undefined, settle: number | undefined;
  let startY = 0, origin = 0, pointer: number | undefined, moved = false;
  const height = 42;
  let dragFrame: number | undefined, pendingY: number | undefined;
  function drawDrag() {
    dragFrame = undefined;
    if (pendingY === undefined || !dialog.open || pointer === undefined) return;
    list.scrollTop = origin + startY - pendingY;
    pendingY = undefined;
    highlight();
  }
  function cancelDrag() {
    if (dragFrame !== undefined) cancelAnimationFrame(dragFrame);
    dragFrame = pendingY = undefined;
    delete list.dataset.dragging;
  }
  function highlight() {
    const position = list.scrollTop / height;
    index = Math.max(0, Math.min(list.children.length - 1, Math.round(position)));
    for (const [i, row] of [...list.children].entries()) {
      const distance = Math.abs(i - position);
      (row as HTMLElement).style.opacity = String(Math.max(0.15, 1 - distance * 0.24));
      row.setAttribute('aria-selected', String(i === index));
    }
  }
  function commit() {
    const value = values[index % values.length];
    if (!dialog.open || !value) return;
    dialog.close(); choose(value.value);
  }
  function open() {
    values = items(); if (!values.length) return;
    opening = true; suppress = true; moved = false;
    list.replaceChildren();
    for (let i = 0; i < values.length * 9; i++) {
      const button = document.createElement('button');
      button.type = 'button'; button.textContent = values[i % values.length].label;
      button.onclick = () => { index = i; commit(); };
      list.append(button);
    }
    // Во время удержания отключаем snap: колесо следует за пальцем, а не прыгает по строкам.
    list.dataset.dragging = 'true';
    dialog.showModal();
    index = values.length * 4 + Math.max(0, values.findIndex(v => v.value === current()));
    list.scrollTop = origin = index * height; highlight();
    requestAnimationFrame(() => { opening = false; });
  }
  opener.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    startY = event.clientY; pointer = event.pointerId;
    opener.setPointerCapture(event.pointerId);
    hold = window.setTimeout(open, 400);
  });
  opener.addEventListener('pointermove', event => {
    if (event.pointerId !== pointer) return;
    if (!dialog.open) { if (Math.abs(event.clientY - startY) > 8) clearTimeout(hold); return; }
    moved ||= Math.abs(event.clientY - startY) > 8;
    pendingY = event.clientY;
    if (dragFrame === undefined) dragFrame = requestAnimationFrame(drawDrag);
  });
  function end(event: PointerEvent) {
    if (event.pointerId !== pointer) return;
    clearTimeout(hold);
    if (dialog.open) {
      moved ||= Math.abs(event.clientY - startY) > 8;
      if (moved) {
        // Последняя позиция учитывается синхронно: без инерции и ожидания settle.
        if (dragFrame !== undefined) cancelAnimationFrame(dragFrame);
        pendingY = event.clientY;
        drawDrag();
        commit();
      }
    }
    pointer = undefined;
    cancelDrag();
  }
  opener.addEventListener('pointerup', end);
  opener.addEventListener('pointercancel', event => {
    if (event.pointerId !== pointer) return;
    clearTimeout(hold); pointer = undefined; cancelDrag();
    if (dialog.open) dialog.close();
  });
  opener.addEventListener('contextmenu', event => event.preventDefault());
  opener.addEventListener('click', event => {
    if (suppress) { event.preventDefault(); event.stopImmediatePropagation(); suppress = false; }
  }, true);
  list.addEventListener('scroll', () => {
    highlight(); clearTimeout(settle);
    if (!dialog.open || opening || pointer !== undefined) return;
    settle = window.setTimeout(commit, 220);
  });
  dialog.addEventListener('close', () => { clearTimeout(settle); cancelDrag(); window.setTimeout(() => { suppress = false; }, 500); });
}
