import { debugEntryLimit, getDebugEntries, onDebugEntry, recordDebugEntry } from '../debug-log';
import type { DebugEntry } from '../debug-log';
import { wheelTraceReport } from './wheel-diagnostics';
import { describeError, installNetworkLog } from './network-log';

const clock = new Intl.DateTimeFormat('ru-RU', { timeStyle: 'medium' });

function renderEntry({ kind, message, time }: DebugEntry): HTMLLIElement {
  const row = document.createElement('li');
  row.className = `debug-entry debug-${kind}`;
  const meta = document.createElement('p');
  meta.className = 'debug-entry-meta';
  meta.textContent = `${clock.format(time)} · ${kind === 'error' ? 'Ошибка' : 'Сеть'}`;
  const detail = document.createElement('p');
  detail.className = 'debug-entry-message';
  detail.textContent = message;
  row.append(meta, detail);
  return row;
}

export function installDebugPanel(): void {
  const trigger = document.querySelector<HTMLButtonElement>('#debug-toggle')!;
  const panel = document.querySelector<HTMLDialogElement>('#debug-panel')!;
  const list = document.querySelector<HTMLOListElement>('#debug-entries')!;
  const empty = document.querySelector<HTMLParagraphElement>('#debug-empty')!;
  const trace = document.createElement('details');
  trace.className = 'wheel-trace';
  const summary = document.createElement('summary'); summary.textContent = 'Диагностика жестов тикеров и таймфреймов';
  const output = document.createElement('textarea'); output.readOnly = true; output.rows = 10; output.setAttribute('aria-label', 'Журнал жестов');
  const copy = document.createElement('button'); copy.type = 'button'; copy.textContent = 'Скопировать журнал жестов';
  copy.onclick = async () => { output.value = wheelTraceReport(); try { await navigator.clipboard.writeText(output.value); copy.textContent = 'Скопировано'; } catch { output.focus(); output.select(); copy.textContent = 'Скопируйте выделенный текст'; } };
  trace.append(summary, copy, output); list.before(trace);
  onDebugEntry((entry) => {
    if (panel.open) {
      empty.hidden = true;
      list.prepend(renderEntry(entry));
      if (list.children.length > debugEntryLimit) list.lastElementChild?.remove();
    }
  });

  trigger.addEventListener('click', () => {
    output.value = wheelTraceReport(); copy.textContent = 'Скопировать журнал жестов';
    const entries = getDebugEntries();
    list.replaceChildren(...entries.map(renderEntry));
    list.scrollTop = 0;
    empty.hidden = entries.length > 0;
    panel.showModal();
  });

  const previous = window.onerror;
  window.onerror = (...args) => {
    const [message, source, line, column] = args;
    const location = source ? ` (${source}:${line ?? 0}:${column ?? 0})` : '';
    recordDebugEntry('error', `${typeof message === 'string' ? message : message.type}${location}`);
    return previous?.apply(window, args);
  };

  window.addEventListener('unhandledrejection', (event) => {
    recordDebugEntry('error', `Промис без обработчика · ${describeError(event.reason)}`);
  });

  installNetworkLog((message) => recordDebugEntry('network', message));
}
