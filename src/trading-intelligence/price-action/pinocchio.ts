import type { SmcBar } from '../smc/contracts';

export type PinocchioQuality = 'ideal' | 'medium';
export interface PinocchioOptions {
    ideal: boolean;
    medium: boolean;
    minNoseBody: number;
    maxTailFraction: number;
    maxBodyTailFraction: number;
    maxLeftEye: number;
    maxRightEye: number;
    leftBodyAllowance: number;
    leftShortAllowance: number;
}
export const defaultPinocchioOptions = (): PinocchioOptions => ({
    ideal: true, medium: false, minNoseBody: 1.25, maxTailFraction: .35,
    maxBodyTailFraction: .6, maxLeftEye: .6, maxRightEye: .6,
    leftBodyAllowance: .25, leftShortAllowance: .1,
});
export function pinocchioParameters(p: PinocchioOptions): PinocchioOptions {
    if (!p || typeof p.ideal !== 'boolean' || typeof p.medium !== 'boolean')
        throw new RangeError('Пиноккио Бар: неверные категории');
    const bound = (v: number, lo: number, hi: number, exclusive = false) => {
        if (!Number.isFinite(v) || v < lo || (exclusive ? v >= hi : v > hi))
            throw new RangeError('Пиноккио Бар: недопустимая геометрия');
        return v;
    };
    return { ideal: p.ideal, medium: p.medium,
        minNoseBody: bound(p.minNoseBody, 1, 2),
        maxTailFraction: bound(p.maxTailFraction, 1/3, .5),
        maxBodyTailFraction: bound(p.maxBodyTailFraction, 1/3, 1, true),
        maxLeftEye: bound(p.maxLeftEye, .5, 1, true),
        maxRightEye: bound(p.maxRightEye, .5, 1, true),
        leftBodyAllowance: bound(p.leftBodyAllowance, 0, .5),
        leftShortAllowance: bound(p.leftShortAllowance, 0, .5),
    };
}

/** Геометрия без DOM и будущих баров. Отражение цен для bullish.
 * Флаги показа не участвуют в классификации. Вызов только для закрытой тройки. */
export function classifyPinocchio(left: SmcBar, middle: SmcBar, right: SmcBar,
    direction: 'bullish' | 'bearish', p: PinocchioOptions, e: number): PinocchioQuality | undefined {
    const bull = direction === 'bullish';
    const top = (b: SmcBar) => bull ? -Math.min(b.open, b.close) : Math.max(b.open, b.close);
    const high = (b: SmcBar) => bull ? -b.low : b.high;
    const low = (b: SmcBar) => bull ? -b.high : b.low;
    const b = top(middle), n = high(middle) - b, range = middle.high - middle.low;
    const body = Math.abs(middle.close - middle.open), tail = b - low(middle) - body;
    const l = high(left) - b, r = high(right) - b, lb = top(left) - b;
    const close = bull ? -right.close : right.close;
    if (![n, range, body, tail, l, r, lb, close].every(Number.isFinite)
        || range <= e || n <= e || close >= low(middle) - e
        || high(left) >= high(middle) - e || high(right) >= high(middle) - e)
        return;
    if (body + tail <= range / 3 + e && l > e && l <= n / 2 + e
        && lb <= e && r <= n / 2 + e) return 'ideal';
    if (n + e >= p.minNoseBody * body && tail <= p.maxTailFraction * range + e
        && body + tail <= p.maxBodyTailFraction * range + e
        && l >= -p.leftShortAllowance * n - e && l <= p.maxLeftEye * n + e
        && lb <= p.leftBodyAllowance * n + e && r <= p.maxRightEye * n + e)
        return 'medium';
}
