import type { Instrument } from '../data/instruments';
import { expirationLabel } from '../data/instrument-display';

export function specificationRows(instrument: Instrument): [string, string][] {
  const value = (number: number | null) => number === null ? 'Неизвестно' : String(number);
  return [
    ['SECID', instrument.secid ?? 'Историческая серия'],
    ['Размер лота', value(instrument.lotSize)],
    ['Шаг цены', value(instrument.tickSize)],
    ['Стоимость шага', instrument.tickValueType === 'dynamic' ? 'Ручной ввод в будущем калькуляторе'
      : instrument.tickValue === null ? 'Неизвестно' : `${instrument.tickValue} ${instrument.tickValueCurrency ?? ''}`.trim()],
    ['Экспирация', instrument.type === 'perpetual' ? '∞ · вечный контракт' : expirationLabel(instrument).text || 'Не применяется'],
    ['Источник', instrument.specificationSource],
    ['Актуальность', instrument.specificationAsOf ?? 'Дата источника неизвестна'],
  ];
}

export function installInstrumentSpecification() {
  const button = document.createElement('button');
  button.type = 'button'; button.className = 'instrument-spec-button';
  button.textContent = 'ⓘ'; button.setAttribute('aria-label', 'Спецификация инструмента');
  document.querySelector('.toolbar-market')!.append(button);
  const dialog = document.createElement('dialog');
  dialog.className = 'instrument-spec-dialog';
  dialog.setAttribute('aria-labelledby', 'instrument-spec-title');
  const title = document.createElement('h2'); title.id = 'instrument-spec-title';
  const close = document.createElement('button'); close.type = 'button'; close.className = 'debug-close'; close.textContent = '×'; close.setAttribute('aria-label', 'Закрыть');
  const list = document.createElement('dl');
  const heading = document.createElement('footer'); heading.className = 'debug-heading';
  heading.append(title, close); list.className = 'instrument-spec-content';
  dialog.append(list, heading); document.body.append(dialog);
  let current: Instrument | undefined;
  button.addEventListener('click', () => {
    if (!current) return;
    title.textContent = `${current.ticker} · ${current.name}`;
    list.replaceChildren(...specificationRows(current).flatMap(([name, value]) => {
      const term = document.createElement('dt'); term.textContent = name;
      const description = document.createElement('dd'); description.textContent = value;
      return [term, description];
    }));
    dialog.showModal();
  });
  close.addEventListener('click', () => dialog.close());
  return (instrument: Instrument) => { current = instrument; };
}
