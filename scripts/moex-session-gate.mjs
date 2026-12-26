// Это окно автоматического сбора, оно не определяет торговую дату или статус биржи.
export function shouldCollectAt(instant) {
  if (!(instant instanceof Date) || !Number.isFinite(instant.getTime())) throw new Error('Invalid instant');
  const minute = ((instant.getUTCHours() + 3) % 24) * 60 + instant.getUTCMinutes();
  // Все дни по МСК. Оставляем весь последний слот для задержки cron и резерва в 00:04.
  return (minute >= 1 && minute < 16) || minute >= 7 * 60 + 1;
}
