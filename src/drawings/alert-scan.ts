import { findInstrument, type Instrument } from '../data/instruments';
import { loadMarketPage } from '../data/market';
import { alertFrame, extendAlertHistory, loadAlertScale } from './alert-history';
import { alertBounds, alertCursor, prepareAlert, type AlertEvent } from './alert-rules';
import type { Drawing } from './model';

export async function scanAlerts(ticker: Instrument['ticker'], lines: readonly Drawing[], signal: AbortSignal, hooks: {
  publication?:string;
  snapshot(time: number, stamp: string): void;
  alreadyChecked?(stamp: string): boolean;
  cursor(line: Drawing): number | undefined;
  remember(line: Drawing, time: number): void;
  active(line: Drawing): boolean;
  fire(line: Drawing, event: AlertEvent): void;
}) {
  const instrument = findInstrument(ticker)!;
  const tail = await loadMarketPage(instrument, '1m', 'tail', signal, 'no-store');
  signal.throwIfAborted();
  const last = tail.candles.at(-1)!.time;
  hooks.snapshot(last, tail.updatedAt);
  if (hooks.alreadyChecked?.(tail.updatedAt)) return;
  const candidates = lines.map(line => {
    const cursor = hooks.cursor(line);
    const after = alertCursor(line.alert!, last, cursor);
    hooks.remember(line, after);
    return { line, after, frame: alertFrame(line) };
  }).filter(({ line, after }) => {
    if (after >= last) return false;
    const [start, end] = alertBounds(line);
    return end >= after + 60 && start < last + 60;
  });

  if (!candidates.length) return;
  const earliest = Math.min(...candidates.map(({ after }) => after));
  let candles = tail.candles;
  if (candles[0].time > earliest) {
    const first = await loadMarketPage(instrument, '1m', 0, signal, 'no-store', tail.dataVersion);
    if (first.updatedAt !== tail.updatedAt || first.dataVersion !== tail.dataVersion) throw Error('Снимок изменился');
    candles = await extendAlertHistory(instrument, '1m', first, earliest, signal);
  }
  signal.throwIfAborted();

  // Для минутной шкалы повторно используем уже загруженные свечи, если они покрывают все опоры.
  const frames = [...new Set(candidates.map(({ frame }) => frame).filter(frame => frame !== undefined))];
  const scales = new Map(frames.map(frame => [frame, loadAlertScale(
    instrument, frame, candidates.filter(candidate => candidate.frame === frame).map(({ line }) => line), signal, tail, earliest, candles,
  )]));
  // Ошибка загрузки шкалы одного графика не блокирует горизонтальные уровни и остальные таймфреймы.
  const results = await Promise.allSettled(candidates.map(async ({ line, after, frame }) => {
    const scale = frame ? await scales.get(frame) : undefined;
    if (signal.aborted || !hooks.active(line)) return;
    const evaluate = prepareAlert(line,scale);
    let processed = 0;
    for (const [index, candle] of candles.entries()) {
      if (++processed % 512 === 0 && typeof document !== "undefined") {
        await new Promise(resolve => setTimeout(resolve, 0));
        if (signal.aborted || !hooks.active(line)) return;
      }
      if (candle.time <= after) continue;
      const result = evaluate(candle,candles[index - 1]);
      if (result) {
        hooks.fire(line, result);
        if (!line.alert?.repeat) break;
      }
    }
    // Последнюю минуту проверяем снова, если биржа дополнит её сделками.
    hooks.remember(line, candles.at(-2)?.time ?? after);
  }));
  if (results.some(result => result.status === 'rejected')) throw new Error('Шкала оповещения недоступна');
}
