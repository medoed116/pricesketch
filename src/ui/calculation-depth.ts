import { saveIdmSnapshot } from '../chart/idm-diagnostics';
import { onDisplayTimezoneChange } from '../chart/display-time';
import { defaultCalculationDepth, maximumCalculationDepth, validateCalculationDepth, calculationRangeText } from '../chart/calculation-window';
import './calculation-depth.css';
export const calculationDepthKey = 'pricesketch.analysis-depth.v1';
let depth = defaultCalculationDepth;
try {
    const saved = JSON.parse(localStorage.getItem(calculationDepthKey) ?? 'null');
    if (saved?.version === 1)
        depth = validateCalculationDepth(saved.closedBars);
}
catch { /* Безопасная начальная глубина. */ }
const listeners = new Set<() => void>();
export const onCalculationDepthChange = (listener: () => void) => listeners.add(listener);
export const calculationDepth = () => depth;
export function mountCalculationDepth(root: HTMLElement, onChange: () => void) {
    const box = document.createElement('details');
    box.className = 'calculation-depth';
    box.innerHTML = `<summary>Глубина расчёта · <span>${depth}</span> закрытых свечей</summary><label>Глубина SMC / PA / Profitunity<input type="number" min="1" max="${maximumCalculationDepth}" step="1" value="${depth}" aria-label="Глубина расчёта"></label><button type="button">Применить глубину</button><output role="status"></output><p>Для SMC, Price Action и Profitunity по умолчанию500. Остальные индикаторы и авторские сканеры сохраняют прежний расчёт. Для каждого вычислителя действует меньший из выбранной глубины и его лимита. Для BPR, Liquidity, Dealing Range и Order Blocks доступно до3264 закрытых свечей. Прогрев EMA/ATR/Alligator занимает часть окна: при большом периоде данных может не хватить. При сдвиге окна меняется прогрев и возможен пересчёт. Старые зоны/уровни не восстанавливаются из всей истории; ноль сигналов не означает их отсутствие вне окна. История графика и разметка сохраняются.</p><a href="${import.meta.env.BASE_URL}diagnostics/" target="_blank" rel="noopener">Диагностика на iPhone</a>`;
    box.querySelector('a')!.addEventListener('click', event => {
        try { saveIdmSnapshot(); }
        catch { event.preventDefault(); box.querySelector('output')!.textContent = 'Не удалось сохранить снимок IDM для диагностики'; }
    });
    root.prepend(box);
    const input = box.querySelector('input')!, status = box.querySelector('output')!;
    const update = () => { input.value = String(depth); box.querySelector('summary span')!.textContent = String(depth); onChange(); };
    listeners.add(update);
    box.querySelector('button')!.onclick = () => {
        try {
            const next = validateCalculationDepth(Number(input.value));
            let saved = true;
            try {
                localStorage.setItem(calculationDepthKey, JSON.stringify({ version: 1, closedBars: next }));
            }
            catch {
                saved = false;
            }
            depth = next;
            status.textContent = saved ? 'Глубина сохранена.' : 'Глубина действует в этой сессии; сохранить не удалось.';
            for (const notify of listeners)
                notify();
        }
        catch (error) {
            status.textContent = String(error);
        }
    };
}
const visibleWindows = new Map<string, {
    label: string;
    window: Omit<import('../chart/calculation-window').CalculationWindow, 'bars'>;
    closed: number;
    status: string;
}>();
/** Компактная подсказка на графике; в карте нет ссылок на свечи/результаты. */
export function publishCalculationWindow(key: string, label: string, window?: import('../chart/calculation-window').CalculationWindow, status = 'Расчёт') {
    if (window) {
        const {bars,...metadata}=window;
        visibleWindows.set(key, { label, window:metadata, closed: window.closedBars, status });
    }
    else
        visibleWindows.delete(key);
    renderWindows();
}
onDisplayTimezoneChange(renderWindows);
function renderWindows(){
    const chart = document.getElementById('chart');
    if (!chart)
        return;
    // Сосед canvas: capture-обработчики ручного рисования на #chart не получают клики подсказки.
    const host=document.getElementById('chart-area')??chart.parentElement;
    if(!host)return;
    let badge = host.querySelector<HTMLDetailsElement>('.analysis-window-badge');
    if (!badge) {
        badge = document.createElement('details');
        badge.className = 'analysis-window-badge';
        badge.innerHTML = '<summary></summary><div></div>';
        host.append(badge);
    }
    badge.hidden = !visibleWindows.size;
    badge.querySelector('summary')!.textContent = 'SMC/PA/PF · окно: ' + [...new Set([...visibleWindows.values()].map(w => w.closed))].join('/') + ' закрытых' + ([...visibleWindows.values()].some(w => /Отказ|Ошибка/.test(w.status)) ? ' · есть отказ' : '');
    const items = badge.querySelector('div')!;
    items.replaceChildren();
    for (const w of visibleWindows.values()) {
        const p = document.createElement('p');
        p.textContent = w.label + ' · ' + w.status + ' · ' + calculationRangeText(w.window);
        items.append(p);
    }
}
