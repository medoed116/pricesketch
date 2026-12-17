// Эти инструменты уже публиковались до расширения каталога в PR140.
// Для них отсутствие и свежей истории, и целого резервного снимка остаётся фатальным.
const established = new Set(['IRUS.P', 'USDRUB.P', 'GD1', 'NG1', 'IRUS', 'SBER']);
export type Recovery = { status: 'stale'; lastSuccess: string } | { status: 'incomplete' | 'unavailable' | 'fatal' };

export async function recoverMarket(ticker: string, availableFrames: number, preserve: () => Promise<string>): Promise<Recovery> {
  try {
    return { status: 'stale', lastSuccess: await preserve() };
  } catch {
    if (availableFrames > 0) return { status: 'incomplete' };
    return { status: established.has(ticker) ? 'fatal' : 'unavailable' };
  }
}
