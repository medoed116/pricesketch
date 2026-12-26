import { installNamedTemplates, type Settings } from './named-templates';
import type { Drawing, LineStyle } from './model';
import { readStyleTemplate, saveStyleTemplate } from './style-templates';

export function quickStyle(apply: (style: Partial<LineStyle>) => void, applySettings:(settings:Settings)=>void) {
  const bar = document.getElementById('drawing-quick')!;
  const color = bar.querySelector<HTMLInputElement>('input')!;
  const width = bar.querySelector<HTMLSelectElement>('select')!;
  const template = document.querySelector<HTMLDialogElement>('#drawing-template')!;
  const load = template.querySelector<HTMLButtonElement>('[data-load]')!;
  let current: Drawing | undefined;
  const refreshNames = installNamedTemplates(template,()=>current,settings=>{
    applySettings(settings);
    template.close();
  });
  function saved() { return current ? readStyleTemplate(current.type) : undefined; }
  color.onchange = () => apply({ color: color.value });
  width.onchange = () => apply({ width: Number(width.value) });
  bar.querySelector('button')!.onclick = () => {
    load.disabled = !saved();
    template.querySelector('[role=status]')!.textContent = '';
    refreshNames();
    template.showModal();
  };
  template.querySelector<HTMLButtonElement>('[data-save]')!.onclick = () => {
    if (!current) return;
    try {
      if(!saveStyleTemplate(current.type,current.style))throw Error('save failed');
      template.close();
    } catch { template.querySelector('[role=status]')!.textContent = 'Шаблон не удалось сохранить в браузере.'; }
  };
  load.onclick = () => {
    const style = saved();
    if (style && !current?.locked) apply(style);
    template.close();
  };
  return (line?: Drawing) => {
    current = line;
    bar.hidden = !line;
    if (!line) { if (template.open) template.close(); return; }
    color.value = line.style.color;
    bar.style.setProperty('--ink', line.style.color);
    width.value = String(line.style.width);
    color.disabled = width.disabled = line.locked;
    load.disabled = line.locked || !saved();
  };
}
