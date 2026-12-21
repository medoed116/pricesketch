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
  let touchId: number | undefined, touchAborted = false;
  let idlePosition = 0;
  const holding = () => pointer !== undefined || touchId !== undefined;
  const height = 42;
  let dragFrame: number | undefined, pendingY: number | undefined;
  function drawDrag() {
    dragFrame = undefined;
    if (pendingY === undefined || !dialog.open || !holding()) return;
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
  function open(touch = false) {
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
    // В iOS PWA модальное окно делает исходную кнопку inert и может отменить активный жест.
    // До отпускания пальца только показываем слой: не вызываем show()/showModal(),
    // которые выполняют фокусировку. После жеста слой закрывается или становится диалогом.
    if (touch) { dialog.dataset.touchHold = 'true'; dialog.setAttribute('open', ''); }
    else dialog.showModal();
    index = values.length * 4 + Math.max(0, values.findIndex(v => v.value === current()));
    list.scrollTop = origin = index * height; highlight();
    idlePosition = list.scrollTop;
    requestAnimationFrame(() => { opening = false; });
  }
  opener.addEventListener('pointerdown', event => {
    if (event.pointerType === 'touch' || !event.isPrimary || event.button !== 0 || holding()) return;
    suppress = false;
    startY = event.clientY; pointer = event.pointerId;
    opener.setPointerCapture(event.pointerId);
    hold = window.setTimeout(() => open(), 400);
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
  // Touch Events не зависят от переноса pointer capture при открытии окна.
  // Отменяем нативный жест с первого касания; короткое касание воспроизводит обычный click.
  const touchById = (event: TouchEvent) => Array.from(event.changedTouches).find(t => t.identifier === touchId);
  opener.addEventListener('touchstart', event => {
    if (touchId !== undefined) { event.preventDefault(); return; }
    if (holding() || event.touches.length !== 1 || dialog.open) return;
    const t = event.changedTouches[0];
    if (!t) return;
    event.preventDefault();
    clearTimeout(hold); clearTimeout(settle);
    suppress = false; touchAborted = false; touchId = t.identifier; startY = t.clientY;
    hold = window.setTimeout(() => { if (touchId !== undefined && !touchAborted) open(true); }, 400);
  }, { passive: false });
  // Слушаем активное касание на window в capture, даже если WebKit изменил цель события.
  window.addEventListener('touchmove', event => {
    const t = touchById(event); if (!t) return;
    if (event.cancelable) event.preventDefault();
    if (!dialog.open) {
      if (Math.abs(t.clientY - startY) > 8) { clearTimeout(hold); touchAborted = true; }
      return;
    }
    moved ||= Math.abs(t.clientY - startY) > 8;
    pendingY = t.clientY;
    if (dragFrame === undefined) dragFrame = requestAnimationFrame(drawDrag);
  }, { passive: false, capture: true });
  function finishTouch(cancelled: boolean, t?: Touch) {
    clearTimeout(hold); clearTimeout(settle);
    const opened = dialog.open;
    if (opened && !cancelled && t) {
      moved ||= Math.abs(t.clientY - startY) > 8;
      if (moved) {
        if (dragFrame !== undefined) cancelAnimationFrame(dragFrame);
        pendingY = t.clientY; drawDrag(); commit();
      }
    }
    // При touchcancel браузер уже забрал жест. Не подтверждаем выбор и не
    // закрываем колесо: владелец может продолжить отдельным касанием.
    if (dialog.open && dialog.dataset.touchHold === 'true') {
      cancelDrag();
      const position = cancelled ? origin : list.scrollTop;
      opening = true;
      dialog.removeAttribute('open'); delete dialog.dataset.touchHold;
      dialog.showModal();
      list.scrollTop = position; highlight(); idlePosition = list.scrollTop;
      requestAnimationFrame(() => { opening = false; });
    }
    touchId = undefined; cancelDrag(); delete dialog.dataset.touchHold;
    if (!opened && !cancelled && !touchAborted && t && Math.abs(t.clientY - startY) <= 8) { suppress = false; opener.click(); }
    // После длинного жеста сохраняем защиту от запоздалого синтетического click.
    // Следующее самостоятельное нажатие сбрасывает suppress в своём start.
  }
  window.addEventListener('touchend', event => {
    const t = touchById(event); if (!t) return;
    if (event.cancelable) event.preventDefault();
    finishTouch(false, t);
  }, { passive: false, capture: true });
  window.addEventListener('touchcancel', event => {
    if (touchId === undefined) return;
    if (!touchById(event) && Array.from(event.touches).some(t => t.identifier === touchId)) return;
    finishTouch(true);
  }, { capture: true });
  // Не оставляем активный жест после ухода из приложения.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden || touchId === undefined) return;
    clearTimeout(hold); clearTimeout(settle); touchId = undefined; cancelDrag();
    if (dialog.open) dialog.close();
    delete dialog.dataset.touchHold; suppress = false;
  });
  opener.addEventListener('contextmenu', event => event.preventDefault());
  opener.addEventListener('click', event => {
    if (suppress) { event.preventDefault(); event.stopImmediatePropagation(); suppress = false; }
  }, true);
  list.addEventListener('scroll', () => {
    highlight(); clearTimeout(settle);
    if (!dialog.open || opening || holding() || Math.abs(list.scrollTop - idlePosition) < 1) return;
    settle = window.setTimeout(commit, 220);
  });
  dialog.addEventListener('close', () => { if (dialog.open) return; clearTimeout(settle); cancelDrag(); delete dialog.dataset.touchHold; window.setTimeout(() => { if (!dialog.open && !holding()) suppress = false; }, 500); });
}
