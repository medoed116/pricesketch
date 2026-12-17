import { findInstrument, instruments } from './instruments';
import type { Instrument } from './instruments';
import { getMoscowDate } from './moscow-time';

export function orderedInstruments(order?: readonly string[]): Instrument[] {
  const tickers = [...new Set([...(order ?? []), ...instruments.map(item => item.ticker)])];
  return tickers.map(findInstrument).filter((item): item is Instrument => !!item);
}

export function moveTicker(order: readonly string[] | undefined, ticker: string, target: string): string[] {
  const result: string[] = orderedInstruments(order).map(item => item.ticker);
  const from = result.indexOf(ticker), to = result.indexOf(target);
  if (from >= 0 && to >= 0) result.splice(to, 0, ...result.splice(from, 1));
  return result;
}

export function expirationLabel(instrument: Instrument, now = new Date()): { text: string; tone: string } {
  if (instrument.type === 'perpetual') return { text: '∞', tone: 'neutral' };
  if (instrument.type !== 'future' || !instrument.expiration || instrument.expiration === '2100-01-01') return { text: '', tone: 'neutral' };
  // Календарные дни биржи, независимо от локальной зоны телефона и переходов DST.
  const days = Math.round((Date.parse(instrument.expiration) - Date.parse(getMoscowDate(now))) / 86400000);
  const date = instrument.expiration.split('-').reverse().join('.');
  return { text: `${date} · ${days < 0 ? 'Истёк' : days + ' дн.'}`, tone: days <= 7 ? 'danger' : days <= 30 ? 'warning' : 'neutral' };
}
