import type { Instrument } from '../data/instruments';

import { findInstrument } from '../data/instruments';

function priceRule(ticker?: string) {
  const step = findInstrument(ticker)?.tickSize;
  if (step == null || !Number.isFinite(step) || step <= 0) return undefined;
  const [mantissa, exponent = '0'] = String(step).toLowerCase().split('e');
  const decimals = Math.max(0, (mantissa.split('.')[1] ?? '').length - Number(exponent));
  return { step, decimals };
}

export function priceStep(ticker?: Instrument['ticker']): number | undefined {
  return priceRule(ticker)?.step;
}

export function createPriceLabelFormatter(ticker?: Instrument['ticker']) {
  const rule = priceRule(ticker);
  const precision = rule ? { maximumFractionDigits: rule.decimals } : { maximumSignificantDigits: 8 };
  const price = new Intl.NumberFormat('ru-RU', precision);
  const delta = new Intl.NumberFormat('ru-RU', { ...precision, signDisplay: 'exceptZero' });

  return (value: number, signed = false): string => {
    const rounded = rule ? Math.sign(value) * Math.round(Math.abs(value) / rule.step) * rule.step : value;
    return (signed ? delta : price).format(rounded === 0 ? 0 : rounded);
  };
}
