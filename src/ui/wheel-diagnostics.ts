// Временная диагностика iOS PWA. Только память вкладки, без сети и LocalStorage.
type GestureTrace = { control: string; start: number; rows: string[]; dropped: number };
const traces: GestureTrace[] = [];
let active: GestureTrace | undefined;
let initialY = 0;
let installed = false;
const round = (v: number) => Math.round(v * 100) / 100;

function append(trace: GestureTrace, message: string) {
  const line = Math.round(performance.now() - trace.start) + 'ms ' + message;
  // Начало и последние события сохраняются даже при длительном движении.
  if (trace.rows.length >= 100) { trace.rows.splice(20, 1); trace.dropped++; }
  trace.rows.push(line);
}
export function wheelTrace(control: string, message: string) {
  const trace = traces.find(t => t.control === control);
  if (trace) append(trace, message);
}
export function startWheelTrace(control: string, element: HTMLElement, y: number) {
  initialY = y;
  const trace: GestureTrace = { control, start: performance.now(), rows: [], dropped: 0 };
  const old = traces.findIndex(t => t.control === control);
  if (old >= 0) traces.splice(old, 1);
  traces.unshift(trace); if (traces.length > 2) traces.pop();
  active = trace;
  append(trace, 'start standalone=' + Boolean((navigator as Navigator & { standalone?: boolean }).standalone)
    + ' display=' + matchMedia('(display-mode: standalone)').matches
    + ' touchAction=' + getComputedStyle(element).touchAction
    + ' callout=' + getComputedStyle(element).getPropertyValue('-webkit-touch-callout')
    + ' viewport=' + innerWidth + 'x' + innerHeight
    + ' visual=' + round(visualViewport?.height ?? innerHeight));
}
export function installWheelTrace() {
  if (installed) return;
  installed = true;
  const record = (event: Event) => {
    const trace = active;
    if (!trace || performance.now() - trace.start > 20000) return;
    const target = event.target instanceof Element ? event.target : null;
    const area = target?.closest('.wheel-list') ? 'list' : target?.closest('.wheel-picker') ? 'wheel'
      : target?.closest('#ticker-button,#timeframe-button') ? 'opener' : 'other';
    let detail = '';
    if ('changedTouches' in event) {
      const e = event as TouchEvent;
      const contacts = (list: TouchList) => Array.from(list).map(t => t.identifier + ':' + round(t.clientY - initialY)).join(',');
      detail = ' changed=[' + contacts(e.changedTouches) + '] touches=[' + contacts(e.touches) + ']';
    } else if ('pointerId' in event) {
      const e = event as PointerEvent;
      detail = ' pointer=' + e.pointerType + ':' + e.pointerId + ' dy=' + round(e.clientY - initialY);
    }
    append(trace, 'raw ' + event.type + ' target=' + area + ' cancelable=' + Number(event.cancelable)
      + ' prevented=' + Number(event.defaultPrevented) + detail);
  };
  for (const type of ['touchstart','touchmove','touchend','touchcancel','pointerdown','pointermove','pointerup','pointercancel','gotpointercapture','lostpointercapture','contextmenu','click','focusin','focusout']) {
    window.addEventListener(type, record, { capture: true, passive: true });
  }
  document.addEventListener('visibilitychange', () => { if (active) append(active, 'visibility=' + document.visibilityState); });
}
export function wheelTraceReport() {
  return ['wheel-trace-v1', 'build=' + __BUILD_TIME__,
    ...traces.flatMap(t => [t.control + ' dropped=' + t.dropped, ...t.rows]), ...(traces.length ? [] : ['Нет записанного жеста.'])].join('\n');
}
