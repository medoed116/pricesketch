import { parseLevels, fibonacciLevels, fibonacciOptions, isFibonacci, validFibonacciOptions } from './fibonacci';
import type { FibonacciOptions, FibonacciLevelStyle } from './fibonacci';
import type { Drawing } from './model';

export function installFibonacciEditor(save: (value: FibonacciOptions) => void, prefix = 'fib') {
  const root = document.getElementById(prefix + '-advanced')!;
  const optionsRoot = document.getElementById(prefix + '-options')!;
  const rowsRoot = document.getElementById(prefix + '-level-styles')!;
  const button = document.getElementById(prefix + '-options-save') as HTMLButtonElement;
  const flags = { reverse: 'Обратное направление', extendLeft: 'Продлить влево', extendRight: 'Продлить вправо',
    showTrend: 'Опорная линия', showPrices: 'Цены', showRatios: 'Коэффициенты', percent: 'Коэффициенты в процентах' } as const;
  const keys = Object.keys(flags) as (keyof typeof flags)[];
  function input(type: string, name: string) {
    const el = document.createElement('input'); el.type = type; el.setAttribute('aria-label', name); return el;
  }
  function wrap(text: string, el: HTMLInputElement) {
    const label = document.createElement('label'); label.append(text, el); return label;
  }
  const toggles = keys.map(k => input('checkbox', flags[k]));
  keys.forEach((k,i) => optionsRoot.append(wrap(flags[k], toggles[i])));
  const fill = input('range', 'Непрозрачность заливки'); fill.min = '0'; fill.max = '100'; fill.step = '1';
  const fillText = document.createElement('output');
  fill.oninput = () => { fillText.textContent = fill.value + '%'; };
  optionsRoot.append(wrap('Заливка', fill), fillText);
  const status=document.createElement('p'); status.setAttribute('role','status'); status.setAttribute('aria-live','polite');
  button.before(status);
  let last: Drawing | undefined;
  let rows: { ratio: number; visible: HTMLInputElement; own: HTMLInputElement; color: HTMLInputElement; opacity: HTMLInputElement }[] = [];
  function read() {
    if (!last || !isFibonacci(last)) return;
    if (rows.some(r=>r.opacity.value.trim()===''||!r.opacity.validity.valid||!Number.isFinite(Number(r.opacity.value)))) {
      status.textContent='Укажите прозрачность каждого уровня от 0 до 100%.';
      return;
    }
    const styles: FibonacciLevelStyle[] = rows.map(r => ({ratio:r.ratio, visible:r.visible.checked,
      color:r.own.checked ? r.color.value : undefined, opacity:Number(r.opacity.value)/100}));
    const value = { ...fibonacciOptions(last), ...Object.fromEntries(keys.map((k,i)=>[k,toggles[i].checked])),
      fillOpacity:Number(fill.value)/100, styles };
    if (!validFibonacciOptions(value)) { status.textContent='Проверьте настройки уровней.'; return; }
    return value;
  }
  button.onclick = () => {
    if (!last || last.locked) return;
    const value = read();
    if (!value) return;
    save(value);
    status.textContent='Оформление применено';
  };
  function render(line: Drawing | undefined) {
    if (!line || !isFibonacci(line)) { last = undefined; status.textContent=''; root.hidden = true; return; }
    root.hidden = false;
    if (last?.id !== line.id || last.levels !== line.levels || last.fibonacci !== line.fibonacci || last.style.color !== line.style.color) {
      status.textContent='';
      const o = fibonacciOptions(line);
      keys.forEach((k,i)=>{toggles[i].checked=o[k];});
      fill.value = String(Math.round(o.fillOpacity*100)); fillText.textContent = fill.value + '%';
      const styles = new Map(o.styles.map(s=>[s.ratio,s]));
      rows = [...new Set(fibonacciLevels(line))].map(ratio => {
        const s = styles.get(ratio);
        const visible = input('checkbox', 'Показать ' + ratio); visible.checked = s?.visible ?? true;
        const own = input('checkbox', 'Свой цвет ' + ratio); own.checked = !!s?.color;
        const color = input('color', 'Цвет ' + ratio); color.value = s?.color ?? line.style.color;
        const opacity = input('number','Непрозрачность ' + ratio); opacity.min='0'; opacity.max='100'; opacity.step='1'; opacity.value=String(Math.round((s?.opacity ?? 1)*100));
        return {ratio,visible,own,color,opacity};
      });
      rowsRoot.replaceChildren();
      const header = document.createElement('small'); header.textContent = 'Уровень · Видимость · Свой цвет · Цвет · %'; rowsRoot.append(header);
      for (const r of rows) {
        const row = document.createElement('div'); row.className='fib-level-row';
        const label = document.createElement('span'); label.textContent=String(r.ratio);
        row.append(label,r.visible,r.own,r.color,r.opacity); rowsRoot.append(row);
        r.own.onchange = () => { r.color.disabled = !!last?.locked || !r.own.checked; };
      }
    }
    last=line;
    button.disabled=fill.disabled=line.locked;
    const zones = line.type === 'fib-time-zones' || line.type === 'fib-trend-time';
    const radial = line.type === 'fib-circles' || line.type === 'fib-arcs';
    const fan = line.type === 'fib-fan';
    keys.forEach((k,i)=>{ const unused = (zones && ['extendLeft','extendRight','showPrices','percent'].includes(k)) || (fan && k === 'extendLeft') || (radial && ['extendLeft','extendRight','showPrices'].includes(k)) || (line.type==='fib-circles'&&k==='reverse'); toggles[i].disabled=line.locked||unused; toggles[i].closest('label')!.hidden=unused; });
    fill.disabled=line.locked||zones||radial; fill.closest('label')!.hidden=zones||radial; fillText.hidden=zones||radial;
    rows.forEach(r=>{ r.visible.disabled=r.own.disabled=r.opacity.disabled=line.locked; r.color.disabled=line.locked||!r.own.checked; });
  }
  function forTemplate(line:Drawing,text:string):Drawing|undefined {
    if (!isFibonacci(line)) return line;
    const levels = parseLevels(text);
    const options = read();
    if (!levels || !options) return;
    return { ...line, levels, fibonacci:{...options,styles:options.styles.filter(s=>levels.includes(s.ratio))} };
  }
  return Object.assign(render,{forTemplate});
}
