import { installAlertPush } from './alert-push';
import { alertTitle, hasEvent, recordEvent } from './alert-list';
import { releaseAlertWorker, scanInBackground } from './alert-worker-client';
import { createMarketPoller } from '../data/market-polling';
import { createPriceLabelFormatter } from './price-labels';
import { supportsAlert } from './alert-rules';
import { installAlertSound } from './alert-sound';
import type { AlertEvent } from './alert-rules';
import type { Drawing } from './model';
import type { Instrument } from '../data/instruments';

type Ticker = Instrument['ticker'];
type Fire = AlertEvent & { activation: string };
type Cursor = { time: number; activation: string };
const storageKey = 'replicatw.drawing-alerts.fired';
const cursorKey = 'replicatw.drawing-alerts.cursor';
const timeLabel = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const moscow = (time: number) => timeLabel.format(time * 1000) + ' МСК';

function read<T>(key: string): Record<string, T> {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '{}') ?? {};
  } catch {
    return {};
  }
}

function save(key: string, value: object): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Результат проверки остаётся доступен в этом сеансе.
  }
}

export function installDrawingAlerts(onUpdate: () => void) {
  const documents = new Map<Ticker, readonly Drawing[]>();
  const latest = new Map<Ticker, number>();
  const migrated = new Set<string>();
  const publications = new Map<Ticker,string>();
  const checked = new Map<Ticker, number>();
  const failures = new Set<Ticker>();
  const seen = read<Cursor>(cursorKey);
  const fired = read<Fire>(storageKey);
  const notice = document.querySelector<HTMLElement>('#alert-notice')!;
  const message = document.querySelector<HTMLElement>('#alert-notice-message')!;
  const sound = installAlertSound();
  const checkButton = document.querySelector<HTMLButtonElement>('#alerts-check')!;
  const poll = createMarketPoller(() => {
    for (const [ticker,lines] of documents) if (lines.some(isActive)) failures.add(ticker);
    onUpdate();
  }, 120_000);
  const syncPush = installAlertPush(documents, isActive);
  let watching = false;
  let cursorsChanged = false, eventsChanged = false;

  function isActive(line: Drawing): boolean {
    return !!line.alert?.enabled && (!!line.alert.repeat || fired[line.id]?.activation !== line.alert.activation);
  }

  function snapshot(ticker: Ticker, time?: number): void {
    if (time !== undefined && time > (latest.get(ticker) ?? -Infinity)) latest.set(ticker, time);
  }

  function fire(ticker: Ticker, line: Drawing, result: AlertEvent): void {
    if (!isActive(line)) return;
    const previous = fired[line.id];
    if (previous?.activation === line.alert!.activation && previous.time >= result.time) return;
    eventsChanged = true;
    fired[line.id] = { ...result, activation: line.alert!.activation };
    const activation = eventKey(line, fired[line.id]);
    if (hasEvent(activation)) return;
    recordEvent({ ticker, title: alertTitle({ ticker, line }), ...result, activation, lineId:line.id, frame:line.alert!.frame });
    sound.signal();
    const price = createPriceLabelFormatter(ticker)(result.price);
    const entry = document.createElement('span');
    entry.textContent = `${line.label ? ticker + " · " : ""}${alertTitle({ticker,line})} · ${price} · ${moscow(result.time)}`;
    message.append(entry);
    notice.hidden = false;
  }

  function remember(line: Drawing, time: number): void {
    const activation = line.alert!.activation;
    if (seen[line.id]?.activation === activation && seen[line.id].time >= time) return;
    seen[line.id] = { activation, time };
    cursorsChanged = true;
  }

  async function checkTicker(ticker: Ticker, lines: readonly Drawing[], signal: AbortSignal): Promise<void> {
    let publication = '';
    await scanInBackground(ticker, lines, signal, {
      publication:publications.get(ticker),
      snapshot(time, stamp) { snapshot(ticker,time); publication = stamp; },
      alreadyChecked: stamp => publications.get(ticker) === stamp,
      cursor: line => seen[line.id]?.activation === line.alert!.activation ? seen[line.id].time : undefined,
      remember,
      active: line => !!documents.get(ticker)?.includes(line) && isActive(line),
      fire: (line, result) => fire(ticker, line, result),
    });
    if (!signal.aborted && lines.every(line => documents.get(ticker)?.includes(line))) publications.set(ticker,publication);
  }

  function eventKey(line:Drawing,event:Fire) {
    return event.activation + (line.alert?.repeat ? '.' + event.time : '');
  }

  async function check(signal: AbortSignal): Promise<void> {
    await Promise.all([...documents].map(async ([ticker, lines]) => {
      const active = lines.filter(isActive);
      if (!active.length) return;
      try {
        await checkTicker(ticker, active, signal);
        if (signal.aborted) return;
        checked.set(ticker, Date.now() / 1000);
        failures.delete(ticker);
      } catch {
        if (!signal.aborted) failures.add(ticker);
      }
    }));
    if (eventsChanged) save(storageKey, fired);
    if (cursorsChanged) {
      save(cursorKey, seen);
      cursorsChanged = false;
    }
    if (!signal.aborted) {
      if (eventsChanged) watch();
      if (eventsChanged || document.querySelector('#alerts-dialog[open], #alert-editor[open]')) onUpdate();
      eventsChanged = false;
    }
  }

  function watch(): void {
    void syncPush();
    const next = [...documents.values()].some(lines => lines.some(isActive));
    checkButton.disabled = !next;
    if (next === watching) return;
    watching = next;
    poll.setTask(next ? check : undefined, true);
    if (!next) releaseAlertWorker();
  }

  window.addEventListener('storage', event => {
    if (event.key !== storageKey) return;
    Object.assign(fired, read<Fire>(storageKey));
    watch();
    onUpdate();
  });
  for (const event of ['pageshow', 'online']) window.addEventListener(event, poll.checkNow);
  checkButton.addEventListener('click', poll.checkNow);
  document.querySelector('#alert-notice-dismiss')!.addEventListener('click', () => {
    notice.hidden = true;
    message.replaceChildren();
  });

  return {
    rows: () => [...documents].flatMap(([ticker, lines]) => lines.map(line => ({ ticker, line }))),
    snapshot,
    checkNow: poll.checkNow,
    latestMinute: (ticker?: Ticker) => ticker && latest.get(ticker),
    update(ticker: Ticker, lines: readonly Drawing[]): void {
      for (const line of lines) {
        const event = fired[line.id];
        if (event && line.alert && line.alert.activation === event.activation && !migrated.has(event.activation)) {
          migrated.add(event.activation);
          const activation = eventKey(line,event);
          if (!hasEvent(activation)) recordEvent({ ticker, title: alertTitle({ ticker, line }), ...event, activation, lineId:line.id, frame:line.alert.frame });
        }
      }
      const next = lines.filter(line => line.alert && supportsAlert(line));
      const old = documents.get(ticker);
      if (old && old.length === next.length && next.every((line,i)=>line === old[i])) return;
      publications.delete(ticker);
      documents.set(ticker,next);
      watch();
      poll.checkNow();
    },
    unlockSound: sound.unlock,
    feed(ticker?: Ticker): string {
      if (!ticker) return '';
      if (failures.has(ticker)) return 'Не все данные для оповещений доступны. Проверка повторится.';
      const last = latest.get(ticker);
      if (last === undefined) return 'Ожидаем минутные свечи.';
      const time = checked.get(ticker);
      return 'Последняя минута ' + moscow(last) + (time === undefined ? '' : ' · проверено ' + moscow(time));
    },
    status(line: Drawing): string {
      const last = fired[line.id];
      if (isActive(line)) return 'Включено';
      if (last && last.activation === line.alert?.activation) return 'Сработало · ' + moscow(last.time);
      return 'Выключено';
    },
  };
}
