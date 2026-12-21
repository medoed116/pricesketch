/** Coalesce concurrent requests; cancel only after the last consumer leaves. */
export function createRequestPool<K, V>(
  load: (key: K, signal: AbortSignal) => Promise<V>,
  timeoutMs = 10_000,
) {
  type Entry = { controller: AbortController; promise: Promise<V>; consumers: number; settled: boolean };
  const jobs = new Map<K, Entry>();
  function start(key: K): Entry {
    const controller = new AbortController();
    const entry: Entry = { controller, promise: undefined!, consumers: 0, settled: false };
    const timer = setTimeout(() => controller.abort(new DOMException('Истекло время ожидания.', 'TimeoutError')), timeoutMs);
    entry.promise = new Promise<V>((resolve, reject) => {
      const signal = controller.signal;
      const aborted = () => reject(signal.reason);
      signal.addEventListener('abort', aborted, { once: true });
      Promise.resolve().then(() => {
        if (signal.aborted) throw signal.reason;
        return load(key, signal);
      }).then(resolve, reject);
    }).finally(() => {
      clearTimeout(timer);
      entry.settled = true;
      if (jobs.get(key) === entry) jobs.delete(key);
    });
    jobs.set(key, entry);
    return entry;
  }
  function request(key: K, signal?: AbortSignal): Promise<V> {
    if (signal?.aborted) return Promise.reject(signal.reason);
    const entry = jobs.get(key) ?? start(key);
    entry.consumers++;
    return new Promise<V>((resolve, reject) => {
      let done = false;
      function release(): boolean {
        if (done) return false;
        done = true;
        signal?.removeEventListener('abort', abort);
        entry.consumers--;
        if (!entry.consumers && !entry.settled) {
          if (jobs.get(key) === entry) jobs.delete(key);
          entry.controller.abort();
        }
        return true;
      }
      function abort() { if (release()) reject(signal?.reason); }
      signal?.addEventListener('abort', abort, { once: true });
      entry.promise.then(
        value => { if (release()) resolve(value); },
        error => { if (release()) reject(error); },
      );
    });
  }
  return { request, pending: () => jobs.size };
}
