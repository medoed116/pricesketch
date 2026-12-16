import { normalizeIdmSettings, type IdmSettings } from './idm-settings';
import type { IdmParameters } from '../trading-intelligence/smc/idm-chart-contract';

export function mountIdmSettings(row: HTMLElement, current: () => IdmSettings, apply: (s: IdmSettings) => void) {
  const dialog = document.createElement('dialog');
  dialog.id = 'idm-options';
  dialog.className = 'drawing-style menu-sheet indicator-options';
  dialog.setAttribute('aria-label', 'Structural IDM');
  dialog.innerHTML = '<header class="debug-heading"><h2>Structural IDM</h2><form method="dialog"><button class="debug-close" aria-label="Закрыть параметры">×</button></form></header><form class="settings-fields kz-fields"></form>';
  row.append(dialog);
  row.querySelector('button')!.onclick = () => {
    const draft = structuredClone(current());
    const fields = dialog.querySelector<HTMLFormElement>('.settings-fields')!;
    fields.replaceChildren();
    const readers: (() => void)[] = [];
    function field(caption: string, control: HTMLElement) {
      const label = document.createElement('label');
      label.append(caption, control); fields.append(label);
    }
    const numeric = (caption: string, value: number | null, min: number, step: string, read: (v: number | null) => void, optional = false) => {
      const el = document.createElement('input');
      el.type = 'number'; el.min = String(min); el.step = step; el.required = !optional;
      el.value = value === null ? '' : String(value);
      field(caption, el);
      readers.push(() => read(el.value === '' ? null : el.valueAsNumber));
    };
    const names: Record<keyof IdmParameters, string> = {
      swingLeft: 'Swing слева', swingRight: 'Swing справа', internalLeft: 'Internal слева', internalRight: 'Internal справа',
      penetrationTicks: 'Проникновение, тиков', sweepReturnTicks: 'Возврат sweep, тиков', runTicks: 'Пробой run, тиков',
      maxAgeBars: 'Срок после BOS, баров (пусто — без ограничения)',
    };
    for (const k of Object.keys(names) as (keyof IdmParameters)[]) {
      const ticks = k.endsWith('Ticks');
      numeric(names[k], draft.parameters[k], ticks ? 0 : 1, ticks ? 'any' : '1', v => {
        if (k === 'maxAgeBars') draft.parameters[k] = v;
        else draft.parameters[k] = v!;
      }, k === 'maxAgeBars');
    }
    const flags = { bullish: 'Bullish', bearish: 'Bearish', active: 'Активные уровни', history: 'Исторические уровни (снятые)', inactive: 'Неактуальные неснятые уровни', labels: 'Подписи' };
    for (const k of Object.keys(flags) as (keyof typeof flags)[]) {
      const el = document.createElement('input');
      el.type = 'checkbox'; el.checked = draft[k]; field(flags[k], el);
      readers.push(() => { draft[k] = el.checked; });
    }
    for (const k of ['bullColor','bearColor','historyColor','inactiveColor'] as const) {
      const el = document.createElement('input');
      el.type = 'color'; el.value = draft[k]; field({ bullColor: 'Цвет bullish', bearColor: 'Цвет bearish', historyColor: 'Цвет снятых', inactiveColor: 'Цвет неактуальных' }[k], el);
      readers.push(() => { draft[k] = el.value; });
    }
    numeric('Толщина линии, px (1–4)', draft.width, 1, '1', v => { draft.width = v!; });
    const style = document.createElement('select');
    for (const [k, text] of Object.entries({ solid: 'Сплошная', dashed: 'Штриховая', dotted: 'Точечная' }))
      style.add(new Option(text, k));
    style.value = draft.style; field('Стиль линии', style);
    const note = document.createElement('p'), submit = document.createElement('button'), error = document.createElement('output');
    note.className = 'settings-note';
    note.textContent = 'Цена исходного pivot. Линия начинается на подтверждающем BOS. Круг — sweep, треугольник — run. До 500 закрытых свечей.';
    submit.textContent = 'Применить'; submit.className = 'method-open';
    fields.append(note, submit, error);
    fields.onsubmit = event => {
      event.preventDefault();
      try {
        readers.forEach(read => read());
        draft.style = style.value as IdmSettings['style'];
        apply(normalizeIdmSettings(draft));
        dialog.close();
      } catch (e) { error.textContent = String(e); }
    };
    dialog.showModal();
    fields.scrollTo(0, 0);
  };
}
