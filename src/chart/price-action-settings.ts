import { priceActionParameters } from '../trading-intelligence/price-action/patterns';
import type { PatternKind, PriceActionOptions } from '../trading-intelligence/price-action/patterns';
import { defaultPinocchioOptions } from '../trading-intelligence/price-action/pinocchio';
import { mountPinGeometry } from './pin-geometry-settings';
export const priceActionNames: Record<PatternKind, string> = { pin: 'Pin Bar', pinocchio: 'Пиноккио Бар', inside: 'Inside Bar', outside: 'Outside Bar', railroad: 'Рельсы / Railroad Tracks', reversal: 'Reversal Bar', engulfing: 'Engulfing', 'false-breakout': 'Ложный пробой уровня' };
// Пользовательские пресеты геометрии, не авторские торговые правила.
export const pinPresets = {
    soft: { left: 2, right: 2, minTailBody: 2, maxNoseFraction: .2, bodyZoneFraction: .4 },
    balanced: { left: 2, right: 2, minTailBody: 2.5, maxNoseFraction: .1, bodyZoneFraction: .3 },
    strict: { left: 3, right: 3, minTailBody: 3, maxNoseFraction: .05, bodyZoneFraction: .25 },
} as const;
type PinPreset = keyof typeof pinPresets;
// Сдвиг десятичного порядка вместо умножения с артефактами IEEE-754.
function decimalShift(value: number, shift: number): number {
    if (!Number.isFinite(value)) return value;
    const [mantissa, exponent = '0'] = String(value).split('e');
    return Number(mantissa + 'e' + (Number(exponent) + shift));
}
export const pinFractionToPercent = (value: number) => decimalShift(value, 2);
export const pinPercentToFraction = (value: number) => decimalShift(value, -2);
export interface PaConfig {
    enabled: boolean;
    labels: boolean;
    history: boolean;
    direction: 'all' | 'bullish' | 'bearish';
    bullish: string;
    bearish: string;
    neutral: string;
    options: PriceActionOptions;
}
export const defaultPaConfig = (): PaConfig => ({ enabled: false, labels: true, history: true, direction: 'all', bullish: '#61cfaa', bearish: '#ed8294', neutral: '#d9c47d', options: {} });
export function restorePaConfig(value: unknown): PaConfig {
    const result = defaultPaConfig();
    if (!value || typeof value !== 'object')
        return result;
    const p = value as Partial<PaConfig>;
    for (const key of ['enabled', 'labels', 'history'] as const)
        if (typeof p[key] === 'boolean')
            result[key] = p[key];
    for (const key of ['bullish', 'bearish', 'neutral'] as const)
        if (typeof p[key] === 'string' && /^#[0-9a-f]{6}$/i.test(p[key]))
            result[key] = p[key]!;
    if (p.direction && ['all', 'bullish', 'bearish'].includes(p.direction))
        result.direction = p.direction;
    // Сохранённые численные настройки проверяются ядром; не заменяются догадкой при ошибке.
    if (p.options && typeof p.options === 'object' && !Array.isArray(p.options))
        result.options = p.options;
    return result;
}
export function paSettingsFields(kind: PatternKind, config: PaConfig, root: HTMLElement): () => PaConfig {
    root.replaceChildren();
    const checks = new Map<string, HTMLInputElement>(), numbers = new Map<string, HTMLInputElement>(), selects = new Map<string, HTMLSelectElement>();
    const label = (text: string, control: HTMLElement) => { const l = document.createElement('label'); l.append(document.createTextNode(text + ' '), control); root.append(l); };
    for (const [key, text] of [['labels', 'Подписи'], ['history', 'Исторические сигналы']] as const) {
        const c = document.createElement('input');
        c.type = 'checkbox';
        c.checked = config[key];
        checks.set(key, c);
        label(text, c);
    }
    for (const [key, text] of [['bullish', 'Бычьи'], ['bearish', 'Медвежьи'], ['neutral', 'Нейтральные']] as const) {
        const c = document.createElement('input');
        c.type = 'color';
        c.value = config[key];
        c.name = key;
        label(text, c);
    }
    const select = (key: string, text: string, value: string, values: string[][]) => { const c = document.createElement('select'); c.name = key; for (const [v, name] of values)
        c.add(new Option(name, v)); c.value = value; selects.set(key, c); label(text, c); };
    select('direction', 'Направление', config.direction, [['all', 'Все'], ['bullish', 'Бычьи'], ['bearish', 'Медвежьи']]);
    select('trend', 'Контекст структуры до паттерна', config.options.trend ?? 'annotate', [['annotate', 'Без фильтра'], ['with', 'По тренду'], ['against', 'Против тренда']]);
    const num = (key: string, text: string, value: number | undefined | null, min: number, max?: number) => { const c = document.createElement('input'); c.type = 'number'; c.name = key; c.step = 'any'; c.min = String(min); if (max !== undefined)
        c.max = String(max); c.value = value == null ? '' : String(value); numbers.set(key, c); label(text, c); };
    num('left', 'Pivot слева', config.options.pivot?.left ?? 2, 1);
    num('right', 'Pivot справа', config.options.pivot?.right ?? 2, 1);
    num('proximityTicks', 'Допуск S/R, тики (пусто: без фильтра)', config.options.proximityTicks, 0);
    if (kind === 'false-breakout')
        num('breakTicks', 'Минимальный прокол, тики (0: строго за уровень)', config.options.breakTicks ?? 0, 0);
    if (kind === 'pin') {
        const saved = config.options.pin;
        const initial = saved ?? pinPresets.balanced;
        select('pinPreset', 'Пресет Pin Bar', 'custom', [['custom', 'Ручной'], ['soft', 'Мягкий'], ['balanced', 'Сбалансированный'], ['strict', 'Строгий']]);
        num('minTailBody', 'Нос — минимум от тела (%)', pinFractionToPercent(initial.minTailBody), 100);
        num('maxNoseFraction', 'Хвост — максимум от свечи (%)', pinFractionToPercent(initial.maxNoseFraction), 0, 49.9999);
        num('bodyZoneFraction', 'Допустимая зона тела от края свечи (%)', pinFractionToPercent(initial.bodyZoneFraction), 0, 49.9999);
        const preset = selects.get('pinPreset')!;
        const values = (key: PinPreset): Record<string, number> => {
            const p = pinPresets[key];
            return { left: p.left, right: p.right, minTailBody: pinFractionToPercent(p.minTailBody),
                maxNoseFraction: pinFractionToPercent(p.maxNoseFraction), bodyZoneFraction: pinFractionToPercent(p.bodyZoneFraction) };
        };
        const keys = Object.keys(values('balanced'));
        const refreshPreset = () => {
            preset.value = (Object.keys(pinPresets) as PinPreset[]).find(key =>
                keys.every(field => numbers.get(field)!.value !== '' && Number(numbers.get(field)!.value) === values(key)[field])) ?? 'custom';
        };
        const refreshGeometry = mountPinGeometry(root, {
            nose: numbers.get('minTailBody')!, tail: numbers.get('maxNoseFraction')!, zone: numbers.get('bodyZoneFraction')!,
        });
        preset.onchange = () => {
            const key = preset.value;
            if (key !== 'soft' && key !== 'balanced' && key !== 'strict') return;
            for (const [field, value] of Object.entries(values(key))) numbers.get(field)!.value = String(value);
            refreshGeometry();
        };
        for (const key of keys) numbers.get(key)!.addEventListener('input', refreshPreset);
        refreshPreset();
    }
    if (kind === 'pinocchio') {
        const p = config.options.pinocchio ?? defaultPinocchioOptions();
        for (const [key, text] of [['ideal', 'Идеальное качество'], ['medium', 'Среднее качество']] as const) {
            const c = document.createElement('input'); c.type = 'checkbox'; c.name = key; c.checked = p[key]; checks.set(key, c); label(text, c);
        }
        const explanation = document.createElement('p');
        explanation.textContent = 'Идеал: тело + хвост ≤ 1/3 свечи, выступ тела левого глаза 0%, глаза до 50% носа. Правый глаз может не достигать носа. Закрытие правого глаза за хвостом обязательно. Доджи допустим. Категории не пересекаются.';
        root.append(explanation);
        const heading = document.createElement('p'); heading.textContent = 'Среднее качество — настраиваемые допуски (%)'; root.append(heading);
        for (const [key, title, min, max] of [
            ['minNoseBody', 'Нос — минимум от тела', 100, 200],
            ['maxTailFraction', 'Хвост — максимум от диапазона', 100/3, 50],
            ['maxBodyTailFraction', 'Тело + хвост — максимум от диапазона', 100/3, 99.9999],
            ['maxLeftEye', 'Левый глаз — максимум от носа', 50, 99.9999],
            ['maxRightEye', 'Правый глаз — максимум от носа', 50, 99.9999],
            ['leftBodyAllowance', 'Выступ тела левого глаза от носа', 0, 50],
            ['leftShortAllowance', 'Недостижение носа левым глазом', 0, 50],
        ] as const) num(key, title + ' (%)', pinFractionToPercent(p[key]), min, max);
    }
    if (kind === 'railroad') {
        num('minBodyFraction', 'Мин. тело/диапазон — задайте', config.options.railroad?.minBodyFraction, 0, 1);
        num('endpointTicks', 'Допуск концов тел, тики — задайте', config.options.railroad?.endpointTicks, 0);
    }
    const note = document.createElement('p');
    note.textContent = 'Формы — не готовые торговые сигналы. Контекст: подтверждённые swing pivots и предыдущая структура. Последний бар исключён.' +
        (kind === 'pin' ? ' Пресеты — пользовательские пороги, не авторские правила. Проценты вводятся числом: 30 означает 30%. Тело целиком в указанной зоне у края свечи. Настройки вступают в силу после «Применить».' :
        kind === 'railroad' ? ' Рельсы требуют явных порогов; авторские значения не угадываются.' : '');
    root.append(note);
    return () => {
        const n = (key: string, optional = false) => { const c = numbers.get(key); if (!c || c.value.trim() === '') {
            if (optional)
                return null;
            throw new RangeError('Задайте параметр: ' + key);
        } const value = Number(c.value); if (!Number.isFinite(value))
            throw new RangeError('Некорректное число: ' + key); return value; };
        const options: PriceActionOptions = { ...config.options, pivot: { left: n('left')!, right: n('right')!, scale: 'swing', equalPolicy: 'reject' }, trend: selects.get('trend')!.value as PriceActionOptions['trend'], proximityTicks: n('proximityTicks', true) };
        if (kind === 'pin') {
            const fraction = (key: 'minTailBody' | 'maxNoseFraction' | 'bodyZoneFraction') => {
                const value = n(key)!;
                const previous = config.options.pin?.[key];
                // Нет изменений поля — сохраняем исходную дробь без округления.
                return previous !== undefined && Number.isFinite(previous) && value === pinFractionToPercent(previous)
                    ? previous : pinPercentToFraction(value);
            };
            options.pin = { minTailBody: fraction('minTailBody'), maxNoseFraction: fraction('maxNoseFraction'), bodyZoneFraction: fraction('bodyZoneFraction') };
        }
        if (kind === 'pinocchio') {
            const previous = config.options.pinocchio ?? defaultPinocchioOptions();
            const fraction = (key: 'minNoseBody' | 'maxTailFraction' | 'maxBodyTailFraction' | 'maxLeftEye' | 'maxRightEye' | 'leftBodyAllowance' | 'leftShortAllowance') => {
                const value = n(key)!;
                return value === pinFractionToPercent(previous[key]) ? previous[key] : pinPercentToFraction(value);
            };
            options.pinocchio = { ideal: checks.get('ideal')!.checked, medium: checks.get('medium')!.checked,
                minNoseBody: fraction('minNoseBody'), maxTailFraction: fraction('maxTailFraction'),
                maxBodyTailFraction: fraction('maxBodyTailFraction'), maxLeftEye: fraction('maxLeftEye'), maxRightEye: fraction('maxRightEye'),
                leftBodyAllowance: fraction('leftBodyAllowance'), leftShortAllowance: fraction('leftShortAllowance') };
        }
        if (kind === 'railroad')
            options.railroad = { minBodyFraction: n('minBodyFraction')!, endpointTicks: n('endpointTicks')! };
        if (kind === 'false-breakout')
            options.breakTicks = n('breakTicks')!;
        priceActionParameters({ ...options, patterns: [kind] });
        return { ...config, options, direction: selects.get('direction')!.value as PaConfig['direction'], labels: checks.get('labels')!.checked, history: checks.get('history')!.checked, ...Object.fromEntries(['bullish', 'bearish', 'neutral'].map(k => [k, root.querySelector<HTMLInputElement>(`[name=${k}]`)!.value])) };
    };
}
