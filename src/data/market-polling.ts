const interval = 30_000;
const rapidInterval = 15_000;
const maxDelay = 300_000;
const requestTimeout = 10_000;

type Poll = (signal: AbortSignal) => Promise<void>;

// Publication collection is application-wide, not a selection or pane setting.
let marketRapid = false;
const rapidListeners = new Set<(value: boolean) => void>();
export function setMarketRapid(value: boolean): void {
  if (marketRapid === value) return;
  marketRapid = value;
  for (const listener of rapidListeners) listener(value);
}
export function subscribeMarketRapid(listener: (value: boolean) => void): () => void {
  rapidListeners.add(listener);
  listener(marketRapid);
  return () => { rapidListeners.delete(listener); };
}

export function createMarketPoller(onError: (error: unknown) => void, timeoutMs = requestTimeout) {
  let task: Poll | undefined;
  let rapid = false;
  let suspended = false;
  let disposed = false;
  let timer: number | undefined;
  let running: AbortController | undefined;
  let delay = interval;
  let retryAt = 0;
  let rerunImmediately = false;

  function cancel(): void {
    window.clearTimeout(timer);
    const previous = running;
    running = undefined;
    rerunImmediately = false;
    previous?.abort();
  }

  function schedule(wait: number): void {
    if (!task || document.hidden || suspended || disposed) return;
    timer = window.setTimeout(() => {
      if (task && !document.hidden && !suspended && !disposed) void run(task);
    }, wait);
  }

  async function run(poll: Poll): Promise<void> {
    const started = Date.now();
    const controller = new AbortController();
    running = controller;
    let timedOut = false;
    const timeout = window.setTimeout(() => {
      timedOut = true;
      controller.abort(new DOMException('Истекло время ожидания.', 'TimeoutError'));
    }, timeoutMs);
    try {
      await poll(controller.signal);
      if (running !== controller) return;
      delay = interval;
      retryAt = 0;
    } catch (error) {
      if (running !== controller) return;
      if (!rapid) {
        delay = Math.min(delay * 2, maxDelay);
        retryAt = Date.now() + delay;
      }
      onError(timedOut ? new Error('Истекло время ожидания.') : error);
    } finally {
      window.clearTimeout(timeout);
      if (running === controller) {
        running = undefined;
        const immediate = rerunImmediately;
        rerunImmediately = false;
        schedule(immediate ? 0 : rapid ? Math.max(0, rapidInterval - (Date.now() - started)) : delay);
      }
    }
  }

  function onVisibility(): void {
    cancel();
    if (!document.hidden) schedule(Math.max(0, retryAt - Date.now()));
  }
  document.addEventListener('visibilitychange', onVisibility);

  return {
    checkNow(): void {
      if (disposed || suspended) return;
      if (running) { rerunImmediately = true; return; }
      window.clearTimeout(timer);
      schedule(0);
    },
    setTask(next?: Poll, immediate = false): void {
      if (disposed) return;
      cancel();
      delay = interval;
      retryAt = 0;
      task = next;
      schedule(immediate ? 0 : rapid ? rapidInterval : interval);
    },
    setRapid(value: boolean): void {
      if (disposed) return;
      rapid = value;
      delay = interval;
      retryAt = 0;
      window.clearTimeout(timer);
      if (!running) schedule(rapid ? rapidInterval : interval);
    },
    suspend(): void {
      suspended = true;
      cancel();
    },
    resume(): void {
      if (disposed || !suspended) return;
      suspended = false;
      schedule(0);
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      task = undefined;
      cancel();
      document.removeEventListener('visibilitychange', onVisibility);
    },
  };
}
