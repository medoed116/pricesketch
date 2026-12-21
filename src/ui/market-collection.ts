const tokenKey = 'replicatw.github.actions-token';
const dispatchKey = 'replicatw.github.last-dispatch';
const dispatchUrl = 'https://api.github.com/repos/medoed116/pricesketch/actions/workflows/pages.yml/dispatches';
const cooldown = 3 * 60_000;
const waitLimit = 15 * 60_000;
const runListUrl = 'https://api.github.com/repos/medoed116/pricesketch/actions/workflows/pages.yml/runs?event=workflow_dispatch&per_page=10';
// Запрос с токеном проходит мимо перехватчика сетевых запросов для 🐞.
const dispatchFetch = window.fetch.bind(window);

function readToken(): string | null {
  try {
    return localStorage.getItem(tokenKey);
  } catch {
    return null;
  }
}

function dispatchError(status: number): string {
  switch (status) {
    case 401: return 'GitHub отклонил токен. Проверьте, что он действителен и срок его действия не истёк.';
    case 403: return 'GitHub запретил запуск. Проверьте доступ токена к pricesketch и право Actions: Read and write.';
    case 404: return 'GitHub не нашёл репозиторий или pages.yml. Проверьте, что токену доступен medoed116/pricesketch.';
    case 422: return 'GitHub не принял запрос. Проверьте ветку main и разрешён ли ручной запуск pages.yml.';
    default: return `GitHub вернул HTTP ${status}.`;
  }
}

export function installMarketCollection(currentSnapshot: () => string | undefined, setRapid: (value: boolean) => void) {
  const form = document.querySelector<HTMLFormElement>('#github-token-form')!;
  const input = document.querySelector<HTMLInputElement>('#github-token')!;
  const tokenState = document.querySelector<HTMLElement>('#github-token-state')!;
  const remove = document.querySelector<HTMLButtonElement>('#github-token-remove')!;
  const start = document.querySelector<HTMLButtonElement>('#market-collect')!;
  const status = document.querySelector<HTMLElement>('#market-collection-status')!;
  let countdownTimer: number | undefined;
  let sending = false;
  let waiting: { baseline: number; started: number; timer: number; poll: number; runId?: number } | undefined;

  function render(): void {
    const available = Boolean(readToken());
    tokenState.textContent = available ? 'Токен сохранён' : 'Токен не задан';
    remove.hidden = start.hidden = !available;
    let remaining = 0;
    try {
      remaining = Math.max(0, Number(localStorage.getItem(dispatchKey)) + cooldown - Date.now());
    } catch {
      // Проверка доступности хранилища выполняется при запуске сбора.
    }
    const seconds = Math.ceil(remaining / 1000);
    start.disabled = sending || waiting !== undefined || seconds > 0;
    start.textContent = waiting ? 'Сборка выполняется…' : sending ? 'Запускаем сборку…'
      : seconds > 0 ? `Повторно через ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
      : 'Собрать свежие данные';
    if (countdownTimer !== undefined) window.clearTimeout(countdownTimer);
    countdownTimer = available && seconds > 0 ? window.setTimeout(render, 1000) : undefined;
  }

  function finish(message: string): void {
    if (waiting) {
      window.clearTimeout(waiting.timer);
      window.clearInterval(waiting.poll);
    }
    waiting = undefined;
    setRapid(false);
    status.textContent = message;
    render();
  }

  async function checkRun(): Promise<void> {
    const state = waiting;
    const token = readToken();
    if (!state || !token) return;
    try {
      const response = await dispatchFetch(runListUrl, {
        credentials: 'omit',
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) return;
      const payload = await response.json() as { workflow_runs?: Array<{ id: number; created_at: string; status: string; conclusion: string | null; html_url: string }> };
      if (waiting !== state) return;
      const run = payload.workflow_runs?.find(item => state.runId ? item.id === state.runId : Date.parse(item.created_at) >= state.started - 30_000);
      if (!run) return;
      state.runId = run.id;
      if (run.status !== 'completed') {
        status.textContent = 'GitHub Actions: сборка выполняется. Ожидаем публикацию данных…';
      } else if (run.conclusion !== 'success') {
        finish(`Сборка GitHub Actions завершилась: ${run.conclusion ?? 'ошибка'}. Данные не опубликованы. Проверьте Actions, запуск #${run.id}.`);
      } else {
        status.textContent = 'GitHub Actions завершилась успешно. Ожидаем появления опубликованного снимка…';
      }
    } catch {
      // A transient GitHub API/network error must not leave the UI stuck indefinitely.
    }
  }

  function observeSnapshot(updatedAt: string): void {
    if (waiting && Date.parse(updatedAt) > waiting.baseline) finish('Свежие данные опубликованы.');
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    const value = input.value.trim();
    input.value = '';
    if (!value.startsWith('github_pat_') || /\s/.test(value)) {
      status.textContent = 'Введите fine-grained токен GitHub.';
      return;
    }
    try {
      localStorage.setItem(tokenKey, value);
      status.textContent = 'Токен сохранён в этом браузере.';
    } catch {
      status.textContent = 'Браузер не разрешил сохранить токен.';
    }
    render();
  });

  remove.addEventListener('click', () => {
    input.value = '';
    try {
      localStorage.removeItem(tokenKey);
      status.textContent = 'Токен удалён из браузера.';
    } catch {
      status.textContent = 'Браузер не разрешил удалить токен.';
    }
    render();
  });

  function reserveDispatch(): boolean {
    try {
      const now = Date.now();
      const remaining = Number(localStorage.getItem(dispatchKey)) + cooldown - now;
      if (remaining > 0) {
        status.textContent = `Повторный запуск доступен через ${Math.ceil(remaining / 1000)} с.`;
        return false;
      }
      localStorage.setItem(dispatchKey, String(now));
      return true;
    } catch {
      status.textContent = 'Не удалось проверить время предыдущего запуска.';
      return false;
    }
  }

  start.addEventListener('click', async () => {
    const token = readToken();
    if (sending || waiting || !token) return;
    sending = true;
    render();
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(new DOMException('Истекло время ожидания.', 'TimeoutError')), 15_000);
    try {
      const reserved = navigator.locks ? await navigator.locks.request(dispatchKey, reserveDispatch) : reserveDispatch();
      if (!reserved) return;
      const snapshot = currentSnapshot();
      const baseline = snapshot ? Date.parse(snapshot) : Date.now();
      status.textContent = 'Запускаем сборку GitHub Actions…';
      const response = await dispatchFetch(dispatchUrl, {
        method: 'POST',
        credentials: 'omit',
        redirect: 'error',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
          'Content-Type': 'application/json',
          'X-GitHub-Api-Version': '2022-11-28',
        },
        body: JSON.stringify({ ref: 'main' }),
        signal: controller.signal,
      });
      if (response.status !== 204) {
        status.textContent = dispatchError(response.status);
        return;
      }
      waiting = { baseline, started: Date.now(), timer: window.setTimeout(() => {
        finish('За 15 минут новый снимок не появился. Проверьте запуск во вкладке Actions на GitHub.');
      }, waitLimit), poll: window.setInterval(() => { void checkRun(); }, 15_000) };
      void checkRun();
      status.textContent = 'Запрос принят GitHub. Проверяем состояние Actions и публикацию снимка…';
      setRapid(true);
      const latest = currentSnapshot();
      if (latest) observeSnapshot(latest);
    } catch {
      status.textContent = 'Не удалось получить ответ GitHub. Проверьте сеть и статус запуска во вкладке Actions.';
    } finally {
      window.clearTimeout(timer);
      sending = false;
      render();
    }
  });

  window.addEventListener('storage', event => {
    if (event.key === tokenKey || event.key === dispatchKey || event.key === null) render();
  });
  render();
  return { observeSnapshot, isWaiting: () => waiting !== undefined };
}
