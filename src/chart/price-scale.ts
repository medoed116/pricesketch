import type { IChartApi } from 'lightweight-charts';

export function installPriceScaleControls(chart: IChartApi) {
  const element = chart.chartElement();
  const scale = chart.priceScale('right');
  const lifetime = new AbortController();
  const { signal } = lifetime;
  let drawing = false;
  let axisTouch: number | undefined;
  let axisMouse = false;

  function onAxis(x: number, y: number): boolean {
    const { top, right } = element.getBoundingClientRect();
    const width = scale.width();
    return width > 0 && x >= right - width && x < right && y >= top && y < top + chart.paneSize().height;
  }

  function sync(): void {
    if (signal.aborted) return;
    const auto = scale.options().autoScale;
    chart.applyOptions({ handleScroll: {
      horzTouchDrag: !drawing,
      pressedMouseMove: !drawing,
      vertTouchDrag: axisTouch !== undefined || (!drawing && !auto),
    } });
  }

  element.addEventListener('touchstart', event => {
    const touch = event.touches[0];
    if (event.touches.length !== 1 || !onAxis(touch.clientX, touch.clientY)) return;
    // Lightweight Charts использует один флаг для вертикального жеста на шкале и в области свечей.
    axisTouch = touch.identifier;
    sync();
  }, { capture: true, passive: true, signal });

  function endTouch(event: TouchEvent): void {
    if (axisTouch === undefined || Array.from(event.touches).some(touch => touch.identifier === axisTouch)) return;
    axisTouch = undefined;
    sync();
  }

  // Библиотека завершает жест и обрабатывает двойное касание на documentElement.
  window.addEventListener('touchend', endTouch, { passive: true, signal });
  window.addEventListener('touchcancel', endTouch, { passive: true, signal });
  element.addEventListener('mousedown', event => {
    axisMouse = event.button === 0 && onAxis(event.clientX, event.clientY);
  }, { signal });
  window.addEventListener('mouseup', event => {
    if (!axisMouse || event.button !== 0) return;
    axisMouse = false;
    sync();
  }, { signal });
  window.addEventListener('blur', () => {
    if (axisTouch === undefined && !axisMouse) return;
    axisTouch = undefined;
    axisMouse = false;
    sync();
  }, { signal });


  return {
    dispose(): void { lifetime.abort(); },
    setDrawingMode(enabled: boolean): void {
      drawing = enabled;
      sync();
    },
    showMarket(reset: boolean): void {
      if (!signal.aborted && reset && !scale.options().autoScale) {
        scale.setAutoScale(true);
        sync();
      }
    },
  };
}
