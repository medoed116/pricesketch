import type { MoexRetryPolicy } from '../src/data/moex';

// До трёх попыток прежнего запроса. Разносим повторные обращения шести сборщиков,
// не увеличивая их параллельность. Последний запрос получает ещё пять секунд.
export function createMarketRetryPolicy(
  random = Math.random,
  sleep?: (ms: number) => Promise<void>,
  onRetry?: MoexRetryPolicy['onRetry'],
  onRecovery?: MoexRetryPolicy['onRecovery'],
): MoexRetryPolicy {
  return {
    timeoutMs: attempt => attempt === 3 ? 15_000 : 10_000,
    delayMs: (attempt, retryAfterMs) => {
      // Длинный Retry-After не нарушаем: передаём ошибку штатному fallback,
      // вместо того чтобы заставлять общий сбор ждать неизвестное время.
      if (retryAfterMs !== undefined && retryAfterMs > 5000) return null;
      const base = attempt === 1 ? 500 : 1000;
      return Math.max(base + Math.floor(base * random()), retryAfterMs ?? 0);
    },
    sleep,
    onRetry,
    onRecovery,
  };
}

export const marketRetryPolicy = createMarketRetryPolicy(Math.random, undefined, ({ url, table, attempt, delayMs, reason }) =>
  console.warn(`MOEX retry ${table} ${url.pathname} start=${url.searchParams.get('start') ?? '-'} · попытка ${attempt + 1}/3 через ${delayMs} мс · ${reason}`),
  ({ url, table, attempt }) => console.log(`MOEX recovered ${table} ${url.pathname} start=${url.searchParams.get('start') ?? '-'} · попытка ${attempt}/3`));
