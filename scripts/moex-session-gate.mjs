// Fixed daily collection window, Moscow time (UTC+3, no DST).
// No exchange calendar: weekends and holidays are deliberately treated like weekdays.
export function shouldCollectAt(instant) {
  if (!(instant instanceof Date) || !Number.isFinite(instant.getTime())) throw new Error('Invalid instant');
  const msk = new Date(instant.getTime() + 3 * 60 * 60 * 1000);
  const minuteOfDay = msk.getUTCHours() * 60 + msk.getUTCMinutes();
  // Include a final post-session run at 00:01 MSK.
  return minuteOfDay === 1 || minuteOfDay >= 7 * 60 + 1;
}
if (process.argv[1] && import.meta.url === new URL('file://' + process.argv[1]).href) {
  const { appendFile } = await import('node:fs/promises');
  const allowed = shouldCollectAt(new Date());
  if (!allowed) await appendFile('/tmp/pricesketch-market-closed', 'outside daily collection window\n');
  console.log(allowed ? 'Daily collection window: allowed' : 'Deep night: automatic collection skipped');
}
