export const timeframes = ['1m', '2m', '3m', '5m', '8m', '10m', '13m', '15m', '21m', '30m', '34m', '55m', '1h', '89m', '144m', '233m', '3h', '4h', '377m', '610m', '987m', 'D', 'W', 'M'] as const;
export type Timeframe = typeof timeframes[number];
export const intradaySeconds: Partial<Record<Timeframe, number>> = {
  '1m': 60, '2m': 120, '3m': 180, '5m': 300, '8m': 480, '10m': 600, '13m': 780, '15m': 900, '21m': 1260, '30m': 1800, '34m': 2040, '55m': 3300, '1h': 3600, '89m': 5340, '144m': 8640, '233m': 13980, '3h': 10800, '4h': 14400, '377m': 22620, '610m': 36600, '987m': 59220,
};
export const minuteFrames = ['2m', '3m', '5m', '8m', '13m', '15m', '21m', '30m', '34m', '55m', '89m', '144m', '233m', '377m', '610m', '987m'] as const;
export const minuteGridVersion = 2;

export function usesMinuteGrid(frame: Timeframe): boolean {
  return minuteFrames.some(candidate => candidate === frame);
}

export const categories = ['Российские индексы', 'Российские акции', 'Валюты', 'Американские индексы и ETF', 'Драгоценные металлы', 'Промышленные металлы', 'Энергоресурсы', 'Прочие'] as const;
export interface Instrument {
  ticker: 'IRUS' | 'IRUS.P' | 'USDRUB.P' | 'GD1' | 'NG1' | 'SBER' | 'MMH7' | 'MMM7' | 'MMU7' | 'CNYRUBF' | 'GLDRUBF' | 'EDM7' | 'NAM7' | 'SFM7' | 'GDM7' | 'SVM7' | 'PTM7' | 'PDM7' | 'CEM7' | 'BRH7';
  name: string;
  source: string;
  contract: string;
  series?: string;
  secid: string | null;
  category: typeof categories[number];
  underlying: string;
  type: 'index' | 'share' | 'future' | 'perpetual' | 'continuous';
  expiration: string | null;
  lotSize: number | null;
  tickSize: number | null;
  tickValue: number | null;
  tickValueType: 'fixed' | 'dynamic' | 'unknown';
  tickValueCurrency: string | null;
  specificationSource: string;
  specificationAsOf: string | null;
}

// Пользовательские параметры сверены с ISS в GitHub Actions 17.12.2026; исходные значения сохранены.
function future(ticker: Instrument['ticker'], name: string, category: Instrument['category'], underlying: string,
  expiration: string | null, lotSize: number, tickSize: number, tickValue: number | null,
  secid: string = ticker): Instrument {
  return { ticker, name, source: `MOEX · ${secid}`, contract: secid, secid, category, underlying,
    type: expiration ? 'future' : 'perpetual', expiration, lotSize, tickSize, tickValue,
    tickValueType: tickValue === null ? 'dynamic' : 'fixed', tickValueCurrency: 'RUB',
    specificationSource: 'Данные пользователя из приложения брокера; сверка ISS: 17.12.2026', specificationAsOf: null };
}
function legacy(ticker: Instrument['ticker'], name: string, contract: string, category: Instrument['category'],
  underlying: string, type: Instrument['type'], tickSize: number, series?: string): Instrument {
  return { ticker, name, contract, ...(series ? { series } : {}), secid: series ? null : contract,
    source: `MOEX · ${series ? 'фьючерсы ' + series : contract}`, category, underlying, type,
    expiration: null, lotSize: null, tickSize, tickValue: null, tickValueType: 'unknown', tickValueCurrency: null,
    specificationSource: 'Существующие параметры приложения, main после PR #139', specificationAsOf: null };
}

export const instruments: readonly Instrument[] = [
  legacy('IRUS', 'Индекс Мосбиржи', 'IMOEX', categories[0], 'IMOEX', 'index', 0.01),
  future('IRUS.P', 'Индекс Мосбиржи', categories[0], 'IMOEX', null, 10, 0.5, 5, 'IMOEXF'),
  future('MMH7', 'MXI-3.27', categories[0], 'IMOEX', '2027-03-18', 1, 0.05, 0.5),
  future('MMM7', 'MXI-6.27', categories[0], 'IMOEX', '2027-06-17', 1, 0.05, 0.5),
  {...future('MMU7', 'MXI-9.27', categories[0], 'IMOEX', '2027-09-16', 1, 0.05, 0.5), specificationSource:'Московская Биржа, спецификация MXI-9.27 (MMU7)', specificationAsOf:'2026-12-23'},
  legacy('SBER', 'Сбербанк', 'SBER', categories[1], 'SBER', 'share', 0.01),
  future('CNYRUBF', 'CNY/RUB', categories[2], 'CNY/RUB', null, 1000, 0.001, 1),
  future('EDM7', 'ED-6.27', categories[2], 'EUR/USD', '2027-06-17', 1000, 0.0001, null),
  future('USDRUB.P', 'Доллар США / рубль', categories[2], 'USD/RUB', null, 1000, 0.01, 10, 'USDRUBF'),
  future('NAM7', 'NASD-6.27', categories[3], 'NASDAQ', '2027-06-18', 41, 1, null),
  future('SFM7', 'SPYF-6.27', categories[3], 'SPY', '2027-06-18', 1, 0.01, null),
  legacy('GD1', 'Золото', 'GD', categories[4], 'GOLD', 'continuous', 0.1, 'GOLD'),
  future('GLDRUBF', 'Золото в рублях', categories[4], 'GOLD', null, 1, 0.1, 0.1),
  future('GDM7', 'GOLD-6.27', categories[4], 'GOLD', '2027-06-18', 1, 0.1, null),
  future('PDM7', 'PLD-6.27', categories[4], 'PALLADIUM', '2027-06-18', 1, 0.01, null),
  future('PTM7', 'PLT-6.27', categories[4], 'PLATINUM', '2027-06-18', 1, 0.1, null),
  future('SVM7', 'SILV-6.27', categories[4], 'SILVER', '2027-06-18', 10, 0.01, null),
  future('CEM7', 'COPPER-6.27', categories[5], 'COPPER', '2027-06-15', 10, 1, null),
  { ...future('BRH7', 'BR-3.27', categories[6], 'BRENT', '2027-03-01', 10, 0.01, null),
    specificationSource: 'Московская биржа · BR-3.27 (BRH7) · нефть Brent', specificationAsOf: '2026-12-27' },
  legacy('NG1', 'Природный газ', 'NG', categories[6], 'NG', 'continuous', 0.001, 'NG'),
];
export const defaultFavorites = ['IRUS.P', 'USDRUB.P', 'GD1', 'NG1'] as const;
export function findInstrument(ticker: unknown): Instrument | undefined {
  return instruments.find(instrument => instrument.ticker === ticker);
}
