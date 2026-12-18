import { drawingTools } from './model';
import type { DrawingPoint, DrawingTool } from './model';
import { steps } from './placement';
import { displayDateTimeLocal, displayDateTimeToUnix, displayTimezoneTag, onDisplayTimezoneChange } from '../chart/display-time';

export const moscowInput = (time: number) => displayDateTimeLocal(time, true);
export const inputTime = (value: string) => displayDateTimeToUnix(value);
export const roundCoordinatePrice = (price: number) => Math.sign(price) * Math.round(Math.abs(price) * 100) / 100;
export const coordinatePriceInput = (price: number) => roundCoordinatePrice(price).toFixed(2);

export type CoordinateApplyResult = boolean | { ok: false; message: string };
type CoordinateSave = (points: DrawingPoint[]) => CoordinateApplyResult | Promise<CoordinateApplyResult>;

export function defaultCoordinates(kind: DrawingTool, bars: readonly { time: number; close: number }[]): DrawingPoint[] {
  return steps[kind].map((_, i) => {
    const bar = bars.at(i - steps[kind].length) ?? bars[0];
    return { time: bar.time, price: bar.close };
  });
}

export function coordinateEditor() {
  const dialog = document.querySelector<HTMLDialogElement>('#coordinate-dialog')!;
  const form = dialog.querySelector('form[data-coordinates]') as HTMLFormElement;
  const fields = form.querySelector('section')!;
  let submit: CoordinateSave | undefined;
  let submitting = false;
  const error = form.querySelector('[role=status]')!;
  onDisplayTimezoneChange(() => {
    for (const tag of fields.querySelectorAll<HTMLElement>('.coordinate-time-zone')) tag.textContent = displayTimezoneTag();
  });
  form.onsubmit = async event => {
    event.preventDefault();
    if (submitting) return;
    const points = Array.from(fields.querySelectorAll('fieldset'), row => ({
      time: Number.NaN,
      price: roundCoordinatePrice(row.querySelector<HTMLInputElement>('[type=number]')!.valueAsNumber),
    }));
    try {
      for (const [index, row] of [...fields.querySelectorAll('fieldset')].entries())
        points[index]!.time = inputTime(row.querySelector<HTMLInputElement>('[type=datetime-local]')!.value);
      if (!points.every(p => Number.isFinite(p.price) && Number.isSafeInteger(p.time))) throw new RangeError('Проверьте координаты.');
      submitting = true;
      const result = await submit?.(points);
      if (result === true) { dialog.close(); return; }
      error.textContent = result && typeof result === 'object' ? result.message : 'Координаты не сохранены.';
    } catch (failure) {
      error.textContent = failure instanceof Error ? failure.message : 'Координаты не сохранены.';
    } finally {
      submitting = false;
    }
  };
  return (tool: DrawingTool, points: readonly DrawingPoint[], save: NonNullable<typeof submit>) => {
    submit = save;
    dialog.querySelector('h2')!.textContent = drawingTools[tool] + ' · Координаты';
    fields.replaceChildren();
    error.textContent = '';
    for (let i = 0; i < points.length; i++) {
      const row = document.createElement('fieldset');
      row.innerHTML = '<legend></legend><label class="coordinate-time-label">Дата и время · <small class="coordinate-time-zone"></small><input type="datetime-local" step="1" required></label><label>Цена<input type="number" step="0.01" inputmode="decimal" required></label>';
      row.querySelector('legend')!.textContent = 'Точка ' + (i + 1);
      row.querySelector<HTMLElement>('.coordinate-time-zone')!.textContent = displayTimezoneTag();
      row.title = steps[tool][i] || '';
      row.querySelector('input')!.value = moscowInput(points[i].time);
      row.querySelectorAll('input')[1].value = coordinatePriceInput(points[i].price);
      fields.append(row);
    }
    dialog.showModal();
  };
}
