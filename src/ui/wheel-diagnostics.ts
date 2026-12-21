// Временная диагностика iOS PWA. Только память вкладки, без сети и LocalStorage.
// Обычные касания меню не должны вытеснять завершённый жест колеса.
type GestureTrace = {
  control: string; start: number; initialY: number; rows: string[]; dropped: number;
  opened: boolean; ended: boolean; counts: Record<string, number>;
  minPosition?: number; maxPosition?: number; lastPosition?: number;
  lastGeometry: number;
};
const traces: GestureTrace[] = [];
let active: GestureTrace | undefined;
let installed = false;
const round = (v: number) => Math.round(v * 100) / 100;

function append(trace: GestureTrace, message: string) {
  const line = Math.round(performance.now() - trace.start) + 'ms ' + message;
  // Сохраняем начало и хвост; счётчики и диапазон позиции не усекутся.
  if (trace.rows.length >= 180) { trace.rows.splice(30, 1); trace.dropped++; }
  trace.rows.push(line);
}
export function wheelTrace(control: string, message: string) {
  if (active?.control === control) append(active, message);
}
export function startWheelTrace(control: string, element: HTMLElement, y: number) {
  if (active) endWheelTrace(active.control, 'superseded');
  active = { control, start: performance.now(), initialY: y, rows: [], dropped: 0,
    opened: false, ended: false, counts: {}, lastGeometry: -Infinity };
  append(active, 'start standalone=' + Boolean((navigator as Navigator & { standalone?: boolean }).standalone)
    + ' display=' + matchMedia('(display-mode: standalone)').matches
    + ' touchAction=' + getComputedStyle(element).touchAction
    + ' callout=' + getComputedStyle(element).getPropertyValue('-webkit-touch-callout')
    + ' viewport=' + innerWidth + 'x' + innerHeight
    + ' visual=' + round(visualViewport?.height ?? innerHeight)
    + ' startY=' + round(y) + ' bottomDistance=' + round((visualViewport?.height ?? innerHeight) + (visualViewport?.offsetTop ?? 0) - y)
    + ' toolbarPadding=' + (element.closest('.chart-bottom') ? getComputedStyle(element.closest('.chart-bottom')!).paddingBottom : '-'));
}
export function markWheelTraceOpened(control: string) {
  if (active?.control !== control) return;
  active.opened = true;
  const old = traces.findIndex(t => t.control === control);
  if (old >= 0) traces.splice(old, 1);
  traces.unshift(active); if (traces.length > 2) traces.pop();
}
export function endWheelTrace(control: string, reason: string) {
  if (active?.control !== control) return;
  append(active, 'trace-end reason=' + reason);
  active.ended = true;
  active = undefined;
}
export function traceWheelPaint(control: string, position: number, list: HTMLElement, center: HTMLElement) {
  const trace = active;
  if (!trace || trace.control !== control) return;
  trace.minPosition = Math.min(trace.minPosition ?? position, position);
  trace.maxPosition = Math.max(trace.maxPosition ?? position, position);
  trace.lastPosition = position;
  trace.counts.paint = (trace.counts.paint ?? 0) + 1;
  append(trace, 'paint position=' + position.toFixed(2));
  // Редкая проверка геометрии: не заставляем браузер пересчитывать layout каждый кадр.
  if (performance.now() - trace.lastGeometry < 150) return;
  trace.lastGeometry = performance.now();
  const box = list.getBoundingClientRect(), row = center.getBoundingClientRect();
  append(trace, 'geometry listH=' + round(box.height) + ' rowY=' + round(row.top - box.top)
    + ' rowH=' + round(row.height) + ' scrollTop=' + round(list.scrollTop)
    + ' transform=' + getComputedStyle(center).transform);
}
export function installWheelTrace() {
  if (installed) return;
  installed = true;
  const record = (event: Event) => {
    const trace = active;
    if (!trace) return;
    const target = event.target instanceof Element ? event.target : null;
    const area = target?.closest('.wheel-list') ? 'list' : target?.closest('.wheel-picker') ? 'wheel'
      : target?.closest('#ticker-button,#timeframe-button') ? 'opener' : 'other';
    let detail = '';
    if ('changedTouches' in event) {
      const e = event as TouchEvent;
      const contacts = (list: TouchList) => Array.from(list).map(t => t.identifier + ':' + round(t.clientY - trace.initialY)).join(',');
      detail = ' changed=[' + contacts(e.changedTouches) + '] touches=[' + contacts(e.touches) + ']';
    } else if ('pointerId' in event) {
      const e = event as PointerEvent;
      detail = ' pointer=' + e.pointerType + ':' + e.pointerId;
      // У capture/cancel координаты часто служебные и не отражают движение пальца.
      if (event.type === 'pointermove' || event.type === 'pointerup' || event.type === 'pointerdown') detail += ' dy=' + round(e.clientY - trace.initialY);
    }
    trace.counts[event.type] = (trace.counts[event.type] ?? 0) + 1;
    append(trace, 'raw ' + event.type + ' target=' + area + ' cancelable=' + Number(event.cancelable)
      + ' prevented=' + Number(event.defaultPrevented) + detail);
  };
  for (const type of ['touchstart','touchmove','touchend','touchcancel','pointerdown','pointermove','pointerup','pointercancel','gotpointercapture','lostpointercapture','contextmenu','click','focusin','focusout']) {
    window.addEventListener(type, record, { capture: true, passive: true });
  }
  document.addEventListener('visibilitychange', () => { if (active) append(active, 'visibility=' + document.visibilityState); });
}
export function wheelTraceReport() {
  return ['wheel-trace-v2', 'build=' + __BUILD_TIME__,
    ...traces.flatMap(t => [t.control + ' dropped=' + t.dropped + ' ended=' + Number(t.ended),
      'summary counts=' + JSON.stringify(t.counts) + ' position=' + [t.minPosition,t.maxPosition,t.lastPosition].map(v => v === undefined ? '-' : round(v)).join('/'),
      ...t.rows]), ...(traces.length ? [] : ['Нет записанного удержания.'])].join('\n');
}
