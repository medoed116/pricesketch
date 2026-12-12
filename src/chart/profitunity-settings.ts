import { profitunityParameters, defaultProfile } from '../trading-intelligence/profitunity/engine';
import { profitunityProfiles, supports } from '../trading-intelligence/profitunity/profiles';
import type { ProfitunityOptions, ProfitunityFamily, ProfitunityProfile } from '../trading-intelligence/profitunity/engine';
export const profitunityNames: Record<ProfitunityFamily, string> = { divergent: 'Divergent Bar — эксперимент', wise: 'Три мудреца TC2004 — эксперимент', fractals: 'Фрактальные пробои', ao: 'AO — условия', ac: 'AC — условия', zones: 'Зоны NTD1998 — эксперимент', dimensions: 'Пять измерений NTD1998', balance: 'Balance Line NTD1998 — эксперимент' };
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
const profileLabels: Record<ProfitunityProfile, string> = { tc2004: 'Trading Chaos 2004 (эксперимент)', ntd1998: 'NTD 1998 / MQL5 139 (эксперимент)', profitunity2021: 'Profitunity 2021 (distance)' };
export function profitunityFields(family: ProfitunityFamily, config: ProfitunityConfig, root: HTMLElement): () => ProfitunityConfig {
    let reader: () => ProfitunityConfig;
    function render(edit: ProfitunityConfig) {
        root.replaceChildren();
        const label = (text: string, control: HTMLElement) => { const l = document.createElement('label'); l.append(document.createTextNode(text + ' '), control); root.append(l); };
        const checks = new Map<string, HTMLInputElement>(), numbers = new Map<string, HTMLInputElement>();
        const select = document.createElement('select');
        select.name = 'profile';
        for (const profile of profitunityProfiles)
            if (supports(profile, family))
                select.add(new Option(profileLabels[profile], profile));
        let p: ReturnType<typeof profitunityParameters>;
        try {
            p = profitunityParameters({ profile: defaultProfile(family), ...edit.options, features: [] });
            if (!supports(p.profile, family))
                throw new Error('Profile mismatch');
        }
        catch {
            p = profitunityParameters({ profile: defaultProfile(family), features: [] });
            const warning = document.createElement('p');
            warning.textContent = 'Старые смешанные/некорректные параметры требуют перенастройки. Исходные значения в хранилище сохраняются до применения.';
            root.append(warning);
        }
        select.value = p.profile;
        label('Профиль версии', select);
        select.onchange = () => render({ ...edit, options: { profile: select.value as ProfitunityProfile } });
        const check = (key: string, text: string, value: boolean) => { const c = document.createElement('input'); c.type = 'checkbox'; c.name = key; c.checked = value; checks.set(key, c); label(text, c); };
        for (const [key, text] of [['labels', 'Подписи'], ['history', 'Исторические события'], ['markers', 'Маркеры'], ['showAlligator', 'Линии Alligator']] as const)
            check(key, text, edit[key]);
        if (p.profile === 'profitunity2021')
            check('showAngulation', 'Отрезок до Lips (2021)', edit.showAngulation);
        for (const key of ['bullish', 'bearish'] as const) {
            const c = document.createElement('input');
            c.type = 'color';
            c.name = key;
            c.value = edit[key];
            label(key === 'bullish' ? 'Бычьи' : 'Медвежьи', c);
        }
        const number = (key: string, text: string, value: number | null | undefined, min = 0, max?: number) => {
            const c = document.createElement('input');
            c.type = 'number';
            c.name = key;
            c.min = String(min);
            c.step = 'any';
            if (max !== undefined)
                c.max = String(max);
            c.value = value == null ? '' : String(value);
            numbers.set(key, c);
            label(text, c);
        };
        number('markerSize', 'Размер маркера, px', edit.markerSize, 2, 12);
        for (const [line, title] of [['jaw', 'Jaw'], ['teeth', 'Teeth'], ['lips', 'Lips']] as const) {
            number(line + 'Period', title + ' — период', p.gator[line].period, 1);
            number(line + 'Shift', title + ' — сдвиг вправо', p.gator[line].shift, 0);
        }
        if (family === 'divergent' || family === 'wise') {
            check('requireGator', 'Бар целиком вне Alligator', p.requireGator);
            check('requireOppositeAo', 'Противоположный AO (проектный фильтр)', p.requireOppositeAo);
            if (p.profile === 'profitunity2021') {
                check('requireSquat', 'Squat / MFI-volume (эксперимент)', p.requireSquat);
                number('minLipsDistanceTicks', 'Мин. расстояние до Lips, тики (пусто: без порога)', p.minLipsDistanceTicks);
            }
        }
        if (['fractals', 'wise', 'balance'].includes(family)) {
            if (family !== 'balance')
                check('filterFractalTeeth', 'Fractal вне Teeth на подтверждении и пробое', p.filterFractalTeeth);
            if (family !== 'balance')
                check('excludeGapBreaks', 'Исключить gap без касания', p.excludeGapBreaks);
            number('breakTicks', 'Мин. пробой уровня, тики (0: строго)', p.breakTicks);
        }
        if (family === 'wise') {
            check('strictSequence', 'I setup → пробой I → II → III', p.strictSequence);
            number('firstBreakTicks', 'Пробой сигнальной свечи I, тики', p.firstBreakTicks);
            number('setupMaxAge', 'Макс. возраст I, бары (пусто: без срока)', p.setupMaxAge, 1);
        }
        if (p.profile === 'ntd1998') {
            check('requireFractalContext', 'Только после прежнего fractal breakout', p.requireFractalContext);
            if (family === 'zones' || family === 'dimensions') {
                const cap = document.createElement('select');
                cap.name = 'zoneLimit';
                for (const [value, text] of [['6', '6 одноцветных зон'], ['8', '8 одноцветных зон'], ['none', 'Без ограничения (эксперимент)']])
                    cap.add(new Option(text, value));
                cap.value = p.zoneLimit === null ? 'none' : String(p.zoneLimit);
                label('Предел серии зон', cap);
            }
            if (family === 'balance' || family === 'dimensions')
                number('balanceLookback', 'Глубина поиска Balance Line, бары — задайте', p.balanceLookback, 1);
        }
        const note = document.createElement('p');
        note.className = 'settings-note';
        note.textContent = p.profile === 'tc2004' ? 'Экспериментальная реконструкция TC2004: I* — только появление BDB, I↑* — последующий пробой. Оригинальная угловая ангуляция остаётся открытой.' : p.profile === 'ntd1998' ? 'Эксперимент по MQL5/139, не первичный текст NTD: зоны требуют двух цветов и направленного close; Balance Line использует прежнюю зону и известные данные на open. Глубина поиска в источнике не определена, default отсутствует.' : 'Profitunity2021: подтверждена концепция расстояния до Lips; ближайший край — проектное измерение. Закрытый HSC и его полные сигналы не воспроизводятся.';
        root.append(note);
        reader = () => {
            const n = (key: string, optional = false) => {
                const c = numbers.get(key);
                if (!c || !c.value.trim()) {
                    if (optional)
                        return null;
                    throw new RangeError('Задайте ' + key);
                }
                const value = Number(c.value);
                if (!Number.isFinite(value))
                    throw new RangeError('Invalid ' + key);
                return value;
            };
            const options: ProfitunityOptions = { ...p, gator: { jaw: { period: n('jawPeriod')!, shift: n('jawShift')! }, teeth: { period: n('teethPeriod')!, shift: n('teethShift')! }, lips: { period: n('lipsPeriod')!, shift: n('lipsShift')! } } };
            for (const key of ['requireGator', 'requireOppositeAo', 'requireSquat', 'filterFractalTeeth', 'excludeGapBreaks', 'strictSequence', 'requireFractalContext'] as const)
                if (checks.has(key))
                    options[key] = checks.get(key)!.checked;
            for (const key of ['breakTicks', 'firstBreakTicks'] as const)
                if (numbers.has(key))
                    options[key] = n(key)!;
            for (const key of ['minLipsDistanceTicks', 'setupMaxAge', 'balanceLookback'] as const)
                if (numbers.has(key))
                    options[key] = n(key, true);
            const cap = root.querySelector<HTMLSelectElement>('[name=zoneLimit]');
            if (cap)
                options.zoneLimit = cap.value === 'none' ? null : Number(cap.value) as 6 | 8;
            profitunityParameters({ ...options, features: [family] });
            const markerSize = n('markerSize')!;
            if (markerSize < 2 || markerSize > 12)
                throw new RangeError('Размер 2–12px');
            return { ...edit, options, markerSize, ...Object.fromEntries(['labels', 'history', 'markers', 'showAlligator'].map(k => [k, checks.get(k)!.checked])), showAngulation: p.profile === 'profitunity2021' && (checks.get('showAngulation')?.checked ?? false), bullish: root.querySelector<HTMLInputElement>('[name=bullish]')!.value, bearish: root.querySelector<HTMLInputElement>('[name=bearish]')!.value };
        };
    }
    render(config);
    return () => reader();
}
