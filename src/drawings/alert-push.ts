import type { Drawing } from './model';
import { instruments, type Instrument } from '../data/instruments';

type Config = { origin: string; secret: string; web?:boolean; telegram?:boolean };
const key = 'pricesketch.push.v1';

export function installAlertPush(documents: Map<Instrument['ticker'], readonly Drawing[]>, active: (line: Drawing) => boolean) {
  const status = document.querySelector<HTMLElement>('#push-status')!;
  const url = document.querySelector<HTMLInputElement>('#push-url')!;
  const token = document.querySelector<HTMLInputElement>('#push-token')!;
  const enable = document.querySelector<HTMLButtonElement>('#push-enable')!;
  const disable = document.querySelector<HTMLButtonElement>('#push-disable')!;
  const web = document.querySelector<HTMLInputElement>('#push-web')!;
  const telegram = document.querySelector<HTMLInputElement>('#push-telegram')!;
  let config: Config | undefined;
  try { config = JSON.parse(localStorage.getItem(key) || 'null') ?? undefined; } catch { /* Только местные сигналы. */ }
  let retry: number | undefined;
  let synced = '', running = false, dirty = false;
  function controls() {
    url.hidden = token.hidden = enable.hidden = !!config;
    disable.hidden = !config;
    telegram.disabled = web.disabled = !!config;
    web.checked = config?.web ?? true;
    telegram.checked = !!config?.telegram;
    status.textContent = config ? 'Проверяем связь с сервером…' : 'Фоновые уведомления выключены.';
  }
  controls();
  async function request({origin, secret}: Config, path: string, body?: string, method = body ? 'POST' : 'GET') {
    const response = await fetch(origin + path, { method, body, redirect: 'error', keepalive: !!body && body.length < 16000,
      headers: { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(15000) });
    if (method === 'DELETE' && response.status === 410) return {};
    if (!response.ok) throw Error('Сервер вернул HTTP ' + response.status);
    return response.json();
  }
  async function sync() {
    if (!config || documents.size !== instruments.length) return;
    if (running) { dirty = true; return; }
    const rules = [...documents].flatMap(([ticker, lines]) => lines.filter(active).map(line => ({
      ticker, line: { type: line.type, points: line.points.map(({time, price}) => ({time, price})),
        extendStart: line.extendStart, extendEnd: line.extendEnd, levels:line.levels, fibonacci:line.fibonacci, alert: line.alert }
    })));
    const body = JSON.stringify(rules);
    if (body === synced) return;
    const current = config;
    running = true;
    status.textContent = 'Передаём изменения…';
    try {
      await request(current, '/rules', body);
      if (config !== current) return;
      window.clearTimeout(retry);
      synced = body;
      document.getElementById('alerts-toggle')!.classList.remove('push-offline');
      status.textContent = 'Правил на сервере: ' + rules.length + '.';
    } catch {
      synced = '';
      if (config === current) {
        window.clearTimeout(retry);
        retry = window.setTimeout(sync, 60000);
      }
      if (config === current) document.getElementById('alerts-toggle')!.classList.add('push-offline');
      if (config === current) status.textContent = 'Связь не подтверждена. На сервере могут оставаться старые правила.';
    } finally {
      running = false;
      if (dirty) { dirty = false; void sync(); }
    }
  }
  enable.onclick = async () => {
    if (!web.checked && !telegram.checked) {
      status.textContent = 'Выберите канал уведомлений.';
      return;
    }
    if (web.checked && !('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window)) {
      status.textContent = 'На iPhone откройте приложение с экрана «Домой». Нужна iOS 16.4 или новее.';
      return;
    }
    enable.disabled = web.disabled = telegram.disabled = true;
    try {
      const address = new URL(url.value.trim());
      if (address.protocol !== 'https:' || !token.value.trim()) throw Error();
      const admin = { origin: address.origin, secret: token.value.trim() };
      if (web.checked && await Notification.requestPermission() !== 'granted') {
        status.textContent = 'Разрешите уведомления в настройках устройства.';
        return;
      }
      status.textContent = 'Подключаем устройство…';
      let subscription;
      if (web.checked) {
        const { key: publicKey } = await request(admin, '/key');
        await navigator.serviceWorker.register(import.meta.env.BASE_URL + 'alert-worker.js');
        const registration = await navigator.serviceWorker.ready;
        subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
      }
      const { secret } = await request(admin, '/register', JSON.stringify({subscription,telegram:telegram.checked}));
      const device = { origin: admin.origin, secret, web:web.checked, telegram:telegram.checked };
      localStorage.setItem(key, JSON.stringify(device));
      config = device;
      synced = '';
      controls();
      await sync();
    } catch {
      status.textContent = 'Подключение не удалось. Проверьте адрес, ключ, разрешения и настройки бота на сервере.';
    } finally { enable.disabled = false; web.disabled = telegram.disabled = !!config; token.value = ''; }
  };
  disable.onclick = async () => {
    if (!config) return;
    disable.disabled = true;
    try {
      await request(config, '/rules', undefined, 'DELETE');
      if (config.web !== false && navigator.serviceWorker) {
        const registration = await navigator.serviceWorker.getRegistration(import.meta.env.BASE_URL);
        const subscription = await registration?.pushManager?.getSubscription();
        await subscription?.unsubscribe();
      }

      status.textContent = 'Фоновые уведомления выключены.';
    } catch {
      status.textContent = 'Сервер не подтвердил удаление. Проверьте разрешения и повторите отключение.';
      disable.disabled = false;
      return;
    }
    localStorage.removeItem(key);
    config = undefined;
    document.getElementById('alerts-toggle')!.classList.remove('push-offline');
    disable.disabled = false;
    controls();
  };
  async function health() {
    if (!config || running || document.hidden) return;
    const current = config;
    try {
      const result = await request(current, '/rules');
      if (current !== config || running) return;
      if (!synced) { await sync(); return; }
      status.textContent = 'Правил на сервере: ' + result.count + '.';
      document.getElementById('alerts-toggle')!.classList.remove('push-offline');
    } catch {
      if (current !== config) return;
      status.textContent = 'Сервер недоступен. Фоновая доставка не подтверждена. Проверка в приложении продолжается.';
      document.getElementById('alerts-toggle')!.classList.add('push-offline');
    }
  }
  document.getElementById('alert-options')!.addEventListener('click', () => void health());
  document.addEventListener('visibilitychange', () => void health());
  const open = () => {
    if (!document.querySelector<HTMLDialogElement>('#alerts-dialog')?.open) document.getElementById('alerts-toggle')?.click();
  };
  navigator.serviceWorker?.addEventListener('message', event => { if (event.data === 'open-alerts') open(); });
  if (location.hash === '#alerts') {
    const button = document.querySelector<HTMLButtonElement>('#alerts-toggle')!;
    if (!button.disabled) window.setTimeout(open, 0);
    else {
      const observer = new MutationObserver(() => {
        if (!button.disabled) { observer.disconnect(); open(); }
      });
      observer.observe(button, { attributes: true, attributeFilter: ['disabled'] });
    }
  }
  window.addEventListener('online', () => void sync());
  return sync;
}
