import { installInstrumentSpecification } from './instrument-specification';
import { expirationLabel } from '../data/instrument-display';
import type { Instrument, Timeframe } from '../data/instruments';
import type { MoexCandle } from '../data/moex';

const price = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 4 });
const delta = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 4, signDisplay: 'exceptZero' });
const percent = new Intl.NumberFormat('ru-RU', { style: 'percent', maximumFractionDigits: 2, signDisplay: 'exceptZero' });
const fields = ['open', 'high', 'low', 'close'] as const;

export type CandlePrices = Pick<MoexCandle, typeof fields[number] | 'time'>;

export function installMarketLegend() {
  const showSpecification = installInstrumentSpecification();
  const element = (id: string) => document.getElementById(id)!;
  const ticker = element('current-ticker');
  const expiry = document.createElement('small');
  element('chart-area').append(expiry);
  let current: Instrument | undefined;
  function refreshExpiration() {
    if (!current) return;
    const label = expirationLabel(current);
    expiry.className = `instrument-expiration chart-expiration ${label.tone}`;
    expiry.textContent = current.type === 'future' ? label.text : '';
    expiry.hidden = !expiry.textContent;
  }
  setInterval(refreshExpiration, 60_000);
  document.addEventListener('visibilitychange', refreshExpiration);
  const quote = element('market-price');
  const change = element('market-change');
  const legend = element('candle-legend');
  const labels = fields.map(key => ({ key, value: element(`candle-${key}`) }));

  return {
    showInstrument(instrument: Instrument): void {
      ticker.textContent = instrument.ticker;
      current = instrument;
      showSpecification(instrument);
      refreshExpiration();
    },
    showQuote(candle: CandlePrices, previous: CandlePrices | undefined, frame: Timeframe): void {
      quote.textContent = price.format(candle.close);
      change.className = !previous || candle.close === previous.close ? '' : candle.close > previous.close ? 'up' : 'down';
      change.textContent = previous ? delta.format(candle.close - previous.close) : '—';
      if (previous?.close) change.textContent += ` (${percent.format((candle.close - previous.close) / previous.close)})`;
      change.title = `Изменение к закрытию предыдущей свечи · ${frame}`;
    },
    showCandle(candle?: CandlePrices, inspected = false): void {
      legend.toggleAttribute('data-inspected', inspected);
      legend.dataset.direction = !candle || candle.close === candle.open ? 'flat' : candle.close > candle.open ? 'up' : 'down';
      for (const { key, value } of labels) value.textContent = candle ? price.format(candle[key]) : '—';
    },
  };
}
