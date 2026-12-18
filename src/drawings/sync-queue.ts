/** Сериализует асинхронные записи независимо для каждого тикера. */
export function createKeyedSerialQueue<K>() {
  const tails = new Map<K, Promise<unknown>>();
  return {
    run<T>(key: K, operation: () => Promise<T>): Promise<T> {
      const previous = tails.get(key) ?? Promise.resolve();
      const current = previous.catch(() => undefined).then(operation);
      tails.set(key, current);
      void current.finally(() => { if (tails.get(key) === current) tails.delete(key); }).catch(() => undefined);
      return current;
    },
  };
}
