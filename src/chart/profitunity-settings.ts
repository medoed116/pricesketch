import { profitunityParameters } from '../trading-intelligence/profitunity/engine';
import type { ProfitunityOptions, ProfitunityFamily } from '../trading-intelligence/profitunity/engine';
export const profitunityNames: Record<ProfitunityFamily, string> = { divergent: 'Divergent Bar / ангуляция', wise: 'Три мудреца — реконструкция', fractals: 'Фрактальные пробои', ao: 'AO — импульс', ac: 'AC — ускорение', zones: 'Зоны AO / AC', dimensions: 'Пять измерений — наблюдение' };
export interface ProfitunityConfig {
    enabled: boolean;
    labels: boolean;
    history: boolean;
    markers: boolean;
    showAlligator: boolean;
    showAngulation: boolean;
    bullish: string;
    bearish: string;
    markerSize: number;
    options: ProfitunityOptions;
}
export const defaultProfitunityConfig = (): ProfitunityConfig => ({ enabled: false, labels: true, history: true, markers: true, showAlligator: false, showAngulation: false, bullish: '#64d2ac', bearish: '#ed859a', markerSize: 4, options: {} });
export function restoreProfitunityConfig(value: unknown): ProfitunityConfig {
    const config = defaultProfitunityConfig();
    if (!value || typeof value !== 'object')
        return config;
    const p = value as Partial<ProfitunityConfig>;
    for (const k of ['enabled', 'labels', 'history', 'markers', 'showAlligator', 'showAngulation'] as const)
        if (typeof p[k] === 'boolean')
            config[k] = p[k];
    for (const k of ['bullish', 'bearish'] as const)
        if (typeof p[k] === 'string' && /^#[0-9a-f]{6}$/i.test(p[k]))
            config[k] = p[k]!;
    if (Number.isFinite(p.markerSize) && p.markerSize! >= 2 && p.markerSize! <= 12)
        config.markerSize = p.markerSize!;
    if (p.options && typeof p.options === 'object' && !Array.isArray(p.options))
        config.options = p.options;
    return config;
}
export function profitunityFields(family: ProfitunityFamily, config: ProfitunityConfig, root: HTMLElement): () => ProfitunityConfig {
    root.replaceChildren();
    const label = (text: string, control: HTMLElement) => { const l = document.createElement('label'); l.append(document.createTextNode(text + ' '), control); root.append(l); };
    const checks = new Map<string, HTMLInputElement>(), numbers = new Map<string, HTMLInputElement>();
    for (const [key, text] of [['labels', 'Подписи'], ['history', 'Исторические сигналы'], ['markers', 'Маркеры'], ['showAlligator', 'Линии Alligator'], ['showAngulation', 'Отрезок до Lips']] as const) {
        const c = document.createElement('input');
        c.type = 'checkbox';
        c.name = key;
        c.checked = config[key];
        label(text, c);
        checks.set(key, c);
    }
    for (const key of ['bullish', 'bearish'] as const) {
        const c = document.createElement('input');
        c.type = 'color';
        c.name = key;
        c.value = config[key];
        label(key === 'bullish' ? 'Бычьи' : 'Медвежьи', c);
    }
    const number = (key: string, text: string, value: number | undefined | null, min = 0, max?: number) => { const c = document.createElement('input'); c.type = 'number'; c.name = key; c.min = String(min); c.step = 'any'; if (max !== undefined)
        c.max = String(max); c.value = value == null ? '' : String(value); numbers.set(key, c); label(text, c); };
    number('markerSize', 'Размер маркера, px', config.markerSize, 2, 12);
    let p: ReturnType<typeof profitunityParameters>;
    try {
        p = profitunityParameters({ ...config.options, features: [family] });
    }
    catch {
        p = profitunityParameters({ features: [family] });
        const warning = document.createElement('p');
        warning.textContent = 'Сохранённые параметры некорректны. Для исправления показаны исходные значения; изменения сохранятся только после применения.';
        root.append(warning);
    }
    for (const [line, title] of [['jaw', 'Jaw'], ['teeth', 'Teeth'], ['lips', 'Lips']] as const) {
        number(line + 'Period', title + ' — период', p.gator[line].period, 1);
        number(line + 'Shift', title + ' — сдвиг вправо', p.gator[line].shift, 0);
    }
    const check = (key: 'requireGator' | 'requireOppositeAo' | 'requireSquat' | 'filterFractalTeeth' | 'excludeGapBreaks' | 'strictSequence', text: string) => { const c = document.createElement('input'); c.type = 'checkbox'; c.name = key; c.checked = p[key]; checks.set(key, c); label(text, c); };
    if (family === 'divergent' || family === 'wise') {
        check('requireGator', 'Бар целиком вне Alligator');
        check('requireOppositeAo', 'Противоположный цвет AO (проектный фильтр)');
        check('requireSquat', 'Squat / MFI-volume (платформенный фильтр)');
        number('minLipsDistanceTicks', 'Мин. расстояние до Lips, тики (пусто: без порога)', p.minLipsDistanceTicks);
    }
    if (family === 'fractals' || family === 'wise') {
        check('filterFractalTeeth', 'Fractal вне Teeth на подтверждении и пробое');
        check('excludeGapBreaks', 'Исключить gap без касания');
        number('breakTicks', 'Мин. пробой, тики (0: строго за уровень)', p.breakTicks);
    }
    if (family === 'wise') {
        check('strictSequence', 'Строго I → II → III (проектный порядок)');
        number('setupMaxAge', 'Макс. возраст контекста I, бары (пусто: без срока)', p.setupMaxAge, 1);
    }
    const note = document.createElement('p');
    note.className = 'settings-note';
    note.textContent = 'Исследовательский профиль: главы книг доступны не полностью. Три мудреца — вторичная реконструкция; ангуляция — авторское расстояние до Lips (2021), не угол TC2. Входы Balance Line не подтверждены и не генерируются. AO/AC и fractal — проверенные платформенные определения. Это аналитические события, не заявки.';
    root.append(note);
    return () => {
        const n = (key: string, optional = false) => { const c = numbers.get(key); if (!c || !c.value.trim()) {
            if (optional)
                return null;
            throw new RangeError('Задайте ' + key);
        } const v = Number(c.value); if (!Number.isFinite(v))
            throw new RangeError('Invalid ' + key); return v; };
        const gator = { jaw: { period: n('jawPeriod')!, shift: n('jawShift')! }, teeth: { period: n('teethPeriod')!, shift: n('teethShift')! }, lips: { period: n('lipsPeriod')!, shift: n('lipsShift')! } };
        const options: ProfitunityOptions = { ...p, gator };
        for (const k of ['requireGator', 'requireOppositeAo', 'requireSquat', 'filterFractalTeeth', 'excludeGapBreaks', 'strictSequence'] as const)
            if (checks.has(k))
                options[k] = checks.get(k)!.checked;
        if (numbers.has('minLipsDistanceTicks'))
            options.minLipsDistanceTicks = n('minLipsDistanceTicks', true);
        if (numbers.has('setupMaxAge'))
            options.setupMaxAge = n('setupMaxAge', true);
        if (numbers.has('breakTicks'))
            options.breakTicks = n('breakTicks')!;
        profitunityParameters({ ...options, features: [family] });
        const markerSize = n('markerSize')!;
        if (markerSize < 2 || markerSize > 12)
            throw new RangeError('Размер маркера 2–12px');
        return { ...config, options, markerSize, ...Object.fromEntries(['labels', 'history', 'markers', 'showAlligator', 'showAngulation'].map(k => [k, checks.get(k)!.checked])), bullish: root.querySelector<HTMLInputElement>('[name=bullish]')!.value, bearish: root.querySelector<HTMLInputElement>('[name=bearish]')!.value };
    };
}
