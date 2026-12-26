import { validAppearance } from './appearance';
import { normaliseFibonacciLevels, validFibonacciOptions } from './fibonacci';
import { decodeStyleTemplate } from './style-templates';
import type { Drawing, DrawingTool } from './model';

// Сохраняем только оформление. Координаты, подписи, позиции и сигналы принадлежат исходному рисунку.
export function drawingSettings(line: Drawing) {
  const { degree, connectingLines, extendStart, extendEnd, appearance, levels, fibonacci } = line;
  const style = decodeStyleTemplate(line.style);
  if (!style || !validAppearance(appearance) || (levels !== undefined && !normaliseFibonacciLevels(levels))
    || (fibonacci !== undefined && !validFibonacciOptions(fibonacci))
    || (degree !== undefined && (!Number.isInteger(degree) || degree < 0 || degree > 14))
    || [connectingLines,extendStart,extendEnd].some(v => v !== undefined && typeof v !== 'boolean')) throw Error();
  const badge = line.type === 'info-line' ? { badgeAnchor:line.badgeAnchor, badgeHorizontal:line.badgeHorizontal,
    badgeVertical:line.badgeVertical } : {};
  return {style, degree, connectingLines, extendStart, extendEnd, appearance, levels, fibonacci, ...badge};
}
export type Settings = ReturnType<typeof drawingSettings>;
export function namedTemplates(type: DrawingTool) {
  const key = 'pricesketch.named.' + type;
  const entries = new Map<string,Settings>();
  for (const [name,value] of JSON.parse(localStorage.getItem(key) ?? '[]')) {
    if (typeof name === 'string') entries.set(name,drawingSettings({...value,type}));
  }
  return {entries, save: () => localStorage.setItem(key,JSON.stringify([...entries]))};
}

export function installNamedTemplates(template:HTMLElement, selected:()=>Drawing|undefined, applySettings:(settings:Settings)=>void) {
  const name = template.querySelector<HTMLInputElement>('[data-name]')!;
  const list = template.querySelector<HTMLSelectElement>('[data-list]')!;
  const button = (key:string) => template.querySelector<HTMLButtonElement>('[data-named-'+key+']')!;
  function named(action:string) {
    const current = selected();
    if (!current) return;
    const status = template.querySelector('[role=status]')!;
    try {
      const {entries, save} = namedTemplates(current.type);
      const selected = list.value;
      if (action === 'load') {
        const settings = entries.get(selected);
        if (settings && !current.locked) applySettings(settings);

        return;
      }
      if (action === 'save') {
        const label = name.value.trim();
        if (!label) { status.textContent = 'Введите название.'; return; }
        if (entries.has(label) && !confirm('Заменить шаблон «'+label+'»?')) return;
        entries.set(label,drawingSettings(current));
        save();
        status.textContent = 'Шаблон сохранён.';
      }
      if (action === 'delete' && confirm('Удалить шаблон «'+selected+'»?')) {
        entries.delete(selected);
        save();
        status.textContent = 'Шаблон удалён.';
      }
      list.replaceChildren(...[...entries.keys()].map(key => new Option(key,key)));
      if (action === 'save') list.value = name.value.trim();
      button('load').disabled = !entries.size || current.locked;
      button('delete').disabled = !entries.size;
    } catch { status.textContent = 'Не удалось прочитать или сохранить шаблоны.'; }
  }
  for (const action of ['save','load','delete']) button(action).onclick = () => named(action);
  return () => { name.value = ''; named('open'); };
}
