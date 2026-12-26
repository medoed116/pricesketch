import { describe, expect, test } from 'bun:test';
import { instruments, findInstrument, timeframes } from '../src/data/instruments';
import { expirationLabel, orderedInstruments, moveTicker } from '../src/data/instrument-display';
import { createPriceLabelFormatter, priceStep } from '../src/drawings/price-labels';

describe('Реестр инструментов и пользовательский порядок', () => {
  test('SECID уникальны, старые ID сохранены, серия не равна контракту', () => {
    const ids = instruments.flatMap(i => i.secid ? [i.secid] : []);
    expect(new Set(ids).size).toBe(ids.length);
    expect(instruments.length).toBe(20);
    expect(findInstrument('IRUS.P')?.secid).toBe('IMOEXF');
    expect(findInstrument('USDRUB.P')?.secid).toBe('USDRUBF');
    expect(findInstrument('GD1')?.series).toBe('GOLD');
    expect(findInstrument('GDM7')?.series).toBeUndefined();
    expect(timeframes.length).toBe(24);
    for (const i of instruments) if (i.tickValueType === 'dynamic') expect(i.tickValue).toBeNull();
  });
  test('старый порядок дополняется без сброса, неизвестные и дубли исключаются', () => {
    const order = orderedInstruments(['NG1', 'SBER', 'NG1', 'removed']);
    expect(order.slice(0, 2).map(i => i.ticker)).toEqual(['NG1', 'SBER']);
    expect(order.length).toBe(instruments.length);
    const moved = moveTicker(order.map(i => i.ticker), 'CEM7', 'NG1');
    expect(moved[0]).toBe('CEM7');
    expect(orderedInstruments(JSON.parse(JSON.stringify(moved))).map(i => i.ticker)).toEqual(moved);
    expect(orderedInstruments().map(i => i.ticker)).toEqual(instruments.map(i => i.ticker));
  });
  test('единый шаг цены применяется к новым и старым инструментам', () => {
    expect(priceStep('EDM7')).toBe(0.0001);
    expect(priceStep('MMH7')).toBe(0.05);
    expect(priceStep('MMU7')).toBe(0.05);
    expect(createPriceLabelFormatter('MMU7')(2299.974).replace(/\s/g, '')).toBe('2299,95');
    expect(createPriceLabelFormatter('MMH7')(123.126)).toBe('123,15');
    expect(priceStep('GD1')).toBe(0.1);
  });
});

test('экспирация: 31/30/8/7/0/-1 календарных дней и вечные', () => {
  const base = findInstrument('MMH7')!;
  for (const [date, tone, days] of [['2027-02-15', 'neutral', 31], ['2027-02-16', 'warning', 30], ['2027-03-10', 'warning', 8], ['2027-03-11', 'danger', 7], ['2027-03-18', 'danger', 0], ['2027-03-19', 'danger', -1]] as const) {
    expect(expirationLabel(base, new Date(date + 'T12:00:00Z'))).toEqual({ tone, text: `18.03.2027 · ${days < 0 ? 'Истёк' : days + ' дн.'}` });
  }
  expect(expirationLabel(base, new Date('2027-03-18T21:01:00Z')).text).toContain('Истёк');
  expect(expirationLabel({ ...findInstrument('IRUS.P')!, expiration: '2100-01-01' }).text).toBe('∞');
  expect(expirationLabel(findInstrument('GD1')!).text).toBe('');
});

test('MMU7: фиксированный шаг и стоимость для Позиций и Журнала', () => {
  const instrument=findInstrument('MMU7')!;
  expect(instrument.name).toBe('MXI-9.27');
  expect(instrument.secid).toBe('MMU7');
  expect(instrument.contract).toBe('MMU7');
  expect(instrument.series).toBeUndefined(); // Прямой FORTS SECID, не склейка серии.
  expect(instrument.type).toBe('future');
  expect(instrument.source).toContain('MMU7');
  expect(instrument.underlying).toBe('IMOEX');
  expect(instrument.expiration).toBe('2027-09-16');
  expect(instrument.lotSize).toBe(1);
  expect(instrument.tickSize).toBe(0.05);
  expect(instrument.tickValue).toBe(0.5);
  expect(instrument.tickValueType).toBe('fixed');
  expect(instrument.tickValueCurrency).toBe('RUB');
  const pointValue=instrument.tickValue!/instrument.tickSize!;
  expect(pointValue).toBe(10);
  expect((2310-2300)*pointValue*4).toBe(400);
  expect((2300-2310)*pointValue*4).toBe(-400);
});

test('BRH7 — прямой контракт Brent с переменной стоимостью шага', async () => {
  const br = findInstrument('BRH7')!;
  expect(br).toMatchObject({name:'BR-3.27', type:'future', contract:'BRH7', secid:'BRH7',
    expiration:'2027-03-01', category:'Энергоресурсы', underlying:'BRENT', lotSize:10,
    tickSize:0.01, tickValue:null, tickValueType:'dynamic', tickValueCurrency:'RUB'});
  expect(br.series).toBeUndefined();
  const {findContracts} = await import('../scripts/market-moex');
  expect(await findContracts(br)).toEqual([]);
  expect(createPriceLabelFormatter('BRH7')(72.346)).toBe('72,35');
  expect(expirationLabel(br,new Date('2027-02-28T12:00:00Z')).text).toBe('01.03.2027 · 1 дн.');
});
