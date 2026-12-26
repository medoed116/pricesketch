import { installWheelPicker } from './wheel-picker';
import { instruments } from '../data/instruments';
import { orderedInstruments, expirationLabel } from '../data/instrument-display';
import { installTickerOrder } from './ticker-order';
import type { Instrument } from '../data/instruments';
import type { Preferences } from '../data/market-storage';

export function installTickerSearch(preferences: Preferences, select: (instrument: Instrument) => void, save: () => void): void {
  const opener = document.querySelector<HTMLButtonElement>('#ticker-button')!;
  const dialog = document.querySelector<HTMLDialogElement>('#ticker-search')!;
  const input = document.querySelector<HTMLInputElement>('#ticker-query')!;
  const filter = document.querySelector<HTMLButtonElement>('#favorite-filter')!;
  const results = document.querySelector<HTMLUListElement>('#ticker-results')!;
  let favoritesOnly = false;
  let editing = false;
  const toolbar = document.createElement('div');
  toolbar.className = 'ticker-order-toolbar';
  const edit = document.createElement('button');
  const reset = document.createElement('button');
  edit.type = reset.type = 'button';
  edit.textContent = 'Изменить порядок';
  reset.textContent = 'Стандартный порядок';
  // Поиск и действия под прокручиваемым списком, перед нижней полосой.
  toolbar.append(filter, edit, reset);
  input.after(toolbar);
  const cancelDrag = installTickerOrder(results, preferences, save, render);
  edit.addEventListener('click', () => {
    cancelDrag();
    editing = !editing;
    favoritesOnly = false; input.value = '';
    render();
  });
  reset.addEventListener('click', () => { cancelDrag(); preferences.tickerOrder = undefined; save(); render(); });
  dialog.addEventListener('close', () => { cancelDrag(); editing = false; });

  function render(): void {
    dialog.classList.toggle('editing-order', editing);
    edit.textContent = editing ? 'Готово' : 'Изменить порядок';
    edit.setAttribute('aria-pressed', String(editing));
    input.disabled = filter.disabled = editing;
    reset.hidden = !editing;
    const query = input.value.trim().toLocaleLowerCase('ru-RU');
    filter.setAttribute('aria-pressed', String(favoritesOnly));
    const rows = orderedInstruments(preferences.tickerOrder).filter(instrument => {
      if (query) return [instrument.ticker, instrument.name, instrument.source, instrument.underlying, instrument.ticker === 'BRH7' ? 'нефть брент брэнт' : '']
        .some(value => value.toLocaleLowerCase('ru-RU').includes(query));
      return !favoritesOnly || preferences.favorites.includes(instrument.ticker);
    }).map(instrument => {
      const item = document.createElement('li');
      item.dataset.ticker = instrument.ticker;
      const choice = document.createElement('button');
      choice.type = 'button';
      choice.className = 'ticker-choice';
      if (preferences.ticker === instrument.ticker) choice.setAttribute('aria-current', 'true');

      const symbol = document.createElement('strong');
      symbol.textContent = instrument.ticker;
      const name = document.createElement('span');
      name.textContent = instrument.name;
      const details = document.createElement('span');
      const expiration = expirationLabel(instrument);
      details.className = `instrument-expiration ${expiration.tone}`;
      details.textContent = expiration.text;
      name.textContent += ` · ${instrument.category}`;
      choice.append(symbol, name, details);
      choice.disabled = editing;
      choice.addEventListener('click', () => {
        dialog.close();
        select(instrument);
      });

      const favorite = document.createElement('button');
      const starred = preferences.favorites.includes(instrument.ticker);
      favorite.type = 'button';
      favorite.className = 'favorite-button';
      favorite.dataset.ticker = instrument.ticker;
      favorite.textContent = starred ? '★' : '☆';
      favorite.setAttribute('aria-pressed', String(starred));
      favorite.setAttribute('aria-label', `${starred ? 'Убрать из избранного' : 'Добавить в избранное'} ${instrument.ticker}`);
      favorite.addEventListener('click', () => {
        preferences.favorites = starred
          ? preferences.favorites.filter(ticker => ticker !== instrument.ticker)
          : [...preferences.favorites, instrument.ticker];
        save();
        render();
        (results.querySelector<HTMLButtonElement>(`[data-ticker="${instrument.ticker}"]`) ?? filter).focus();
      });

      if (editing) {
        const handle = document.createElement('button');
        handle.type = 'button';
        handle.className = 'ticker-drag';
        handle.textContent = '☰';
        handle.setAttribute('aria-label', `Переместить ${instrument.ticker}; стрелки вверх и вниз`);
        item.append(choice, handle);
      } else item.append(choice, favorite);
      return item;
    });

    if (rows.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'ticker-empty';
      empty.textContent = query ? 'Ничего не найдено' : 'В избранном пока ничего нет';
      rows.push(empty);
    }
    results.replaceChildren(...rows);
  }

  installWheelPicker(opener, () => orderedInstruments(preferences.tickerOrder).map(i => ({ value: i.ticker, label: i.ticker })),
    () => preferences.ticker, value => select(instruments.find(i => i.ticker === value)!));
  opener.addEventListener('click', () => {
    input.value = '';
    favoritesOnly = false;
    render();
    dialog.showModal();
  });
  input.addEventListener('input', () => {
    if (input.value.trim()) favoritesOnly = false;
    render();
  });
  filter.addEventListener('click', () => {
    favoritesOnly = !favoritesOnly;
    input.value = '';
    render();
  });
}
