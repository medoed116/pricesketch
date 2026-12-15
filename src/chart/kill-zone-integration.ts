import type { IChartApi, ISeriesApi, UTCTimestamp } from 'lightweight-charts';
import type { MoexCandle } from '../data/moex';
import { KillZoneTask } from '../trading-intelligence/time/kill-zone-worker';
import type { KillZoneProjection } from '../trading-intelligence/time/kill-zone-projection';
import { killZoneProjectionLimits } from '../trading-intelligence/time/kill-zone-projection';
import { normalizeKillZoneProfile, researchNewYorkProfile, canonicalTimeContext } from '../trading-intelligence/time/kill-zone-profiles';
import type { KillZoneProfile } from '../trading-intelligence/time/kill-zone-profiles';
import { isHidden, onLayerChange } from '../drawings/visibility';
import { calculationWindow, calculationRangeText, calculationFailure } from './calculation-window';
import { publishCalculationWindow } from '../ui/calculation-depth';
import { KillZoneInputTracker } from './kill-zone-input';
import { readKillZoneSettings, normalizeKillZoneSettings, killZoneSettingsKey } from './kill-zone-settings';
import { drawKillZones, sessionTimeCoordinate } from './kill-zone-render';
export function mountKillZones(chart: IChartApi, series: ISeriesApi<'Candlestick'>) {
    const root = document.getElementById('indicator-group-smc')!;
    let config = readKillZoneSettings(), data: MoexCandle[] = [], symbol = '', frame = '', tick = 0, dataVersion: number | undefined, result: KillZoneProjection | undefined, refresh = () => { };
    const task = new KillZoneTask(), tracker = new KillZoneInputTracker();
    let timer: ReturnType<typeof setTimeout> | undefined;
    function cancel() { clearTimeout(timer); timer = undefined; task.cancel(); tracker.clear(); result = undefined; refresh(); publishCalculationWindow('kill-zones', 'Kill Zones'); }
    const row = document.createElement('div');
    row.className = 'indicator-row';
    row.dataset.smc = 'kill-zones';
    row.innerHTML = '<label class="indicator-choice"><input type="checkbox"><span>Kill Zones · Session Range</span></label><button type="button" class="indicator-gear" aria-label="Параметры: Kill Zones" aria-haspopup="dialog" aria-controls="kill-zone-options">⚙</button><output class="smc-status" role="status"></output>';
    const enabled = row.querySelector('input')!, status = row.querySelector('output')!;
    enabled.checked = config.enabled;
    const dialog = document.createElement('dialog');
    dialog.className = 'drawing-style menu-sheet indicator-options';
    dialog.id = 'kill-zone-options';
    dialog.setAttribute('aria-label', 'Kill Zones');
    dialog.innerHTML = '<header class="debug-heading"><h2>Kill Zones</h2><form method="dialog"><button class="debug-close" autofocus aria-label="Закрыть параметры">×</button></form></header><div class="settings-fields kz-fields"></div>';
    row.append(dialog);
    root.append(row);
    function save() {
        try {
            localStorage.setItem(killZoneSettingsKey, JSON.stringify(config));
        }
        catch {
            status.textContent = 'Настройки действуют в этой сессии; сохранить не удалось.';
        }
    }
    function run() {
        if (!config.enabled) {
            cancel();
            status.textContent = '';
            return;
        }
        if (!symbol || !tick || data.length < 2) {
            cancel();
            status.textContent = 'Нет подтверждённых данных или шага цены';
            return;
        }
        const windows = config.profile.windows.filter(w => !config.disabledWindows.includes(w.id));
        if (!windows.length) {
            cancel();
            status.textContent = 'Все окна выключены';
            return;
        }
        const window = calculationWindow(data, config.historyDepth, killZoneProjectionLimits.productionBars), range = calculationRangeText(window);
        function publish(value: KillZoneProjection) {
            const available = value.boxes.filter(b => b.high !== null && (config.current || b.status === 'ended')).length, unavailable = value.boxes.filter(b => b.range === 'unavailable').length, partial = value.boxes.filter(b => b.range === 'partial').length;
            const note = `${available} диапазонов · ${unavailable} без точных High/Low (пересечение границ) · ${partial} частичных · ${value.skippedWindows.length} DST skip`;
            status.textContent = note + ' · ' + range;
            publishCalculationWindow('kill-zones', 'Kill Zones', window, note);
            refresh();
        }
        try {
            const next = tracker.prepare(window.bars, symbol, frame, tick, { ...config.profile, windows }, Date.now() / 1000, dataVersion);
            if (!next) {
                if (result)
                    publish(result);
                return;
            }
            clearTimeout(timer);
            timer = undefined;
            result = undefined;
            refresh();
            publishCalculationWindow('kill-zones', 'Kill Zones', window);
            status.textContent = 'Расчёт… · ' + range;
            void task.run(next.input, next.profile, value => {
                result = value;
                publish(value);
                // Единственный таймер завершает current по часам даже без новых рыночных баров.
                tracker.refreshAt = value.boxes.reduce((end, b) => b.status === 'current' ? Math.min(end, b.end) : end, Infinity);
                if (Number.isFinite(tracker.refreshAt))
                    timer = setTimeout(() => { timer = undefined; run(); }, Math.max(1, tracker.refreshAt * 1000 - Date.now() + 1));
            }, error => { tracker.clear(); status.textContent = 'Отказ: ' + calculationFailure(error) + ' · ' + range; publishCalculationWindow('kill-zones', 'Kill Zones', window, 'Отказ: ' + String(error)); refresh(); });
        }
        catch (error) {
            cancel();
            status.textContent = 'Отказ: ' + calculationFailure(error) + ' · ' + range;
            publishCalculationWindow('kill-zones', 'Kill Zones', window, 'Отказ: ' + String(error));
        }
    }
    enabled.onchange = () => { config.enabled = enabled.checked; save(); run(); };
    const primitive = { attached(p: {
            requestUpdate: () => void;
        }) { refresh = p.requestUpdate; }, paneViews: () => [{ zOrder: () => 'bottom' as const, renderer: () => ({ draw(target: any) {
                        if (!config.enabled || !result || isHidden('indicators'))
                            return;
                        target.useMediaCoordinateSpace(({ context, mediaSize }: any) => drawKillZones(context, mediaSize.width, mediaSize.height, result!, config, time => {
                            return sessionTimeCoordinate(data, time, t => chart.timeScale().timeToCoordinate(t as UTCTimestamp));
                        }, price => series.priceToCoordinate(price)));
                    } }) }] };
    series.attachPrimitive(primitive);
    onLayerChange(refresh);
    row.querySelector('button')!.onclick = () => {
        const fields = dialog.querySelector<HTMLElement>('.settings-fields')!;
        fields.replaceChildren();
        const draft = structuredClone(config);
        const label = <T extends HTMLElement>(text: string, control: T, host: HTMLElement = fields) => { const l = document.createElement('label'); l.append(document.createTextNode(text), control); host.append(l); return control; };
        const select = (text: string, options: [
            string,
            string
        ][], value: string) => {
            const el = document.createElement('select');
            for (const [v, t] of options) {
                const o = document.createElement('option');
                o.value = v;
                o.textContent = t;
                el.append(o);
            }
            el.value = value;
            return label(text, el);
        };
        const input = (text: string, type: string, value: string, host = fields) => { const el = document.createElement('input'); el.type = type; el.value = value; return label(text, el, host); };
        const check = (text: string, value: boolean, host = fields) => { const el = input(text, 'checkbox', '', host); el.checked = value; return el; };
        const profileChoice = select('Профиль', [['research', 'NY wall-clock · эксперимент'], ['custom', 'Пользовательский']], draft.profile.provenance === 'custom' ? 'custom' : 'research');
        const notice = document.createElement('p');
        notice.className = 'settings-note';
        notice.textContent = 'Экспериментальные часы, не подтверждённый ICT preset. High/Low только закрытых свечей целиком внутри окна. ≈ — частичный диапазон; … — сессия идёт. Последняя свеча графика исключена. На 3h узкие окна могут не иметь достоверного диапазона.';
        fields.append(notice);
        const zone = input('IANA timezone', 'text', draft.profile.timeZone);
        const ambiguous = select('Повтор часа', [['reject', 'Отказ'], ['earlier', 'Ранняя граница'], ['later', 'Поздняя граница']], draft.profile.ambiguous ?? 'reject');
        const nonexistent = select('Отсутствующий час', [['reject', 'Отказ'], ['skip', 'Пропуск с диагностикой']], draft.profile.nonexistent ?? 'reject');
        const windowsHost = document.createElement('div');
        windowsHost.className = 'kz-windows';
        fields.append(windowsHost);
        let readers: (() => {
            window: KillZoneProfile['windows'][number];
            enabled: boolean;
            color: string;
        })[] = [];
        function renderWindows() {
            windowsHost.replaceChildren();
            readers = [];
            for (const w of draft.profile.windows) {
                const group = document.createElement('fieldset'), title = document.createElement('legend');
                title.textContent = w.label;
                group.append(title);
                windowsHost.append(group);
                const on = check('Показывать', !draft.disabledWindows.includes(w.id), group), name = input('Подпись', 'text', w.label, group), start = input('Начало', 'time', w.start, group), end = input('Конец', 'time', w.end, group), color = input('Цвет', 'color', draft.colors[w.id] ?? '#a89aba', group);
                name.maxLength = 120;
                start.step = '60';
                end.step = '60';
                const weekdays = document.createElement('div');
                weekdays.className = 'kz-weekdays';
                group.append(weekdays);
                const days = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'].map((name, d) => check(name, (w.weekdays ?? [0, 1, 2, 3, 4, 5, 6]).includes(d), weekdays));
                const read = () => ({ window: { id: w.id, label: name.value, start: start.value, end: end.value, weekdays: days.flatMap((el, d) => el.checked ? [d] : []) }, enabled: on.checked, color: color.value });
                readers.push(read);
                const remove = document.createElement('button');
                remove.type = 'button';
                remove.className = 'method-open';
                remove.textContent = 'Удалить окно';
                remove.onclick = () => { collectWindows(); draft.profile = { ...draft.profile, windows: draft.profile.windows.filter(x => x.id !== w.id) }; draft.disabledWindows = draft.disabledWindows.filter(id => id !== w.id); delete draft.colors[w.id]; profileChoice.value = 'custom'; renderWindows(); };
                group.append(remove);
            }
        }
        function collectWindows() { const values = readers.map(r => r()); draft.profile = { ...draft.profile, windows: values.map(v => v.window) }; draft.disabledWindows = values.filter(v => !v.enabled).map(v => v.window.id); draft.colors = Object.fromEntries(values.map(v => [v.window.id, v.color])); }
        profileChoice.onchange = () => {
            if (profileChoice.value === 'research') {
                draft.profile = researchNewYorkProfile();
                draft.disabledWindows = [];
                zone.value = draft.profile.timeZone;
                ambiguous.value = draft.profile.ambiguous ?? 'reject';
                nonexistent.value = draft.profile.nonexistent ?? 'reject';
                renderWindows();
            }
        };
        renderWindows();
        const add = document.createElement('button');
        add.type = 'button';
        add.className = 'method-open';
        add.textContent = 'Добавить пользовательское окно';
        add.onclick = () => {
            collectWindows();
            if (draft.profile.windows.length >= 64)
                return;
            let i = 1;
            while (draft.profile.windows.some(w => w.id === 'custom-' + i))
                i++;
            draft.profile = { ...draft.profile, windows: [...draft.profile.windows, { id: 'custom-' + i, label: 'Custom ' + i, start: '08:00', end: '09:00' }] };
            profileChoice.value = 'custom';
            renderWindows();
        };
        fields.append(add);
        const boxes = check('Session box', draft.boxes), labels = check('Подписи', draft.labels), current = check('Текущая незавершённая сессия', draft.current);
        const opacity = input('Непрозрачность 0–1', 'number', String(draft.opacity));
        opacity.min = '0';
        opacity.max = '1';
        opacity.step = '.01';
        const lines = select('High/Low', [['hidden', 'Скрыть'], ['inside', 'Внутри box'], ['extend', 'Продлить вправо']], draft.lines);
        const extension = input('Продление, минут', 'number', String(draft.extensionMinutes));
        extension.min = '0';
        extension.max = '1440';
        const lineWidth = input('Толщина линии', 'number', String(draft.lineWidth));
        lineWidth.min = '.5';
        lineWidth.max = '3';
        lineWidth.step = '.5';
        const dashed = check('Пунктир High/Low', draft.dashed), size = input('Размер подписи', 'number', String(draft.labelSize));
        size.min = '8';
        size.max = '16';
        const depth = input('История: закрытых свечей', 'number', String(draft.historyDepth));
        depth.min = '1';
        depth.max = '500';
        const note = document.createElement('p');
        note.className = 'settings-note';
        note.textContent = 'Лимит Kill Zones — 500. История графика и ручная разметка сохраняются. Данные до начала окна анализа не включены; ended означает окончание по часам, не подтверждение полноты данных.';
        fields.append(note);
        const apply = document.createElement('button');
        apply.type = 'button';
        apply.className = 'method-open';
        apply.textContent = 'Применить';
        const error = document.createElement('output');
        error.setAttribute('role', 'status');
        fields.append(apply, error);
        apply.onclick = () => {
            try {
                collectWindows();
                let profile: KillZoneProfile = { ...draft.profile, timeZone: zone.value, ambiguous: ambiguous.value as any, nonexistent: nonexistent.value as any };
                const factory = normalizeKillZoneProfile(researchNewYorkProfile());
                if (profileChoice.value === 'custom' || canonicalTimeContext(normalizeKillZoneProfile(profile)) !== canonicalTimeContext(factory))
                    profile = { ...profile, id: 'pricesketch-custom-session-range', version: '1', provenance: 'custom' };
                config = normalizeKillZoneSettings({ ...draft, profile, enabled: config.enabled, boxes: boxes.checked, labels: labels.checked, current: current.checked, opacity: Number(opacity.value), lines: lines.value as any, extensionMinutes: Number(extension.value), lineWidth: Number(lineWidth.value), dashed: dashed.checked, labelSize: Number(size.value), historyDepth: Number(depth.value) });
                save();
                dialog.close();
                run();
            }
            catch (e) {
                error.textContent = String(e);
            }
        };
        dialog.showModal();
        fields.scrollTo(0, 0);
    };
    addEventListener('pagehide', cancel);
    return { setData(bars: MoexCandle[], ticker: string | undefined, timeframe: string, step: number, version?: number) { data = bars; symbol = ticker ?? ''; frame = timeframe; tick = step; dataVersion = version; run(); } };
}
