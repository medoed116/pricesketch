import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const minute = 60_000;
const nominal = 15;
const gapWarning = 2 * nominal;
const sampleSize = 30;

function timestamp(value, now) {
  const time = typeof value === 'string' ? Date.parse(value) : NaN;
  if (!Number.isFinite(time) || time > now) throw new Error('invalid timestamp');
  return time;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}
const minutes = ms => Math.round(ms / minute * 10) / 10;

export function summarizeSchedule(payload, now) {
  if (!Array.isArray(payload?.workflow_runs)) throw new Error('invalid runs');
  const byId = new Map();
  for (const run of payload.workflow_runs) {
    if (run.event !== 'schedule' || run.head_branch !== 'main') continue;
    if (!Number.isSafeInteger(run.id) || run.id <= 0) throw new Error('invalid run id');
    const created = timestamp(run.created_at, now);
    const started = run.run_started_at == null ? null : timestamp(run.run_started_at, now);
    if (started !== null && started < created) throw new Error('invalid start time');
    const item = { id: run.id, created, started, status: run.status, conclusion: run.conclusion };
    if (byId.has(run.id) && JSON.stringify(byId.get(run.id)) !== JSON.stringify(item)) throw new Error('inconsistent duplicate run');
    byId.set(run.id, item);
  }
  const runs = [...byId.values()].sort((a, b) => b.created - a.created || b.id - a.id).slice(0, sampleSize);
  // Штатный перерыв с 21:01 до 04:01 UTC заменяет 27 ночных слотов.
  // Убираем из разрыва только плановую паузу. Пропуски до и после неё остаются видны.
  const gaps = runs.slice(1).map((run, i) => {
    const end = runs[i].created;
    const day = 1440 * minute;
    const morning = 241 * minute;
    const nights = Math.floor((end - morning) / day) - Math.floor((run.created - morning) / day);
    return Math.max(0, (end - run.created) / minute - nights * (420 - nominal));
  });
  const queue = runs.filter(run => run.started !== null).map(run => (run.started - run.created) / minute);
  const last = runs[0];
  return {
    status: 'ok',
    sample: runs.length, nominalMinutes: nominal, gapWarningMinutes: gapWarning,
    latestCreatedAt: last ? new Date(last.created).toISOString() : null,
    latestAgeMinutes: last ? minutes(now - last.created) : null,
    medianGapMinutes: median(gaps), maxGapMinutes: gaps.length ? Math.max(...gaps) : null,
    observedGapsOverThreshold: gaps.filter(gap => gap > gapWarning).length,
    medianCreatedToStartMinutes: median(queue),
    completed: runs.filter(run => run.status === 'completed').length,
    successful: runs.filter(run => run.status === 'completed' && run.conclusion === 'success').length,
  };
}

export function summarizeSnapshot(payload, now) {
  const built = timestamp(payload?.builtAt, now);
  if (!Array.isArray(payload.stale) || !Array.isArray(payload.incomplete)) throw new Error('invalid report');
  return {
    status: 'ok', builtAt: new Date(built).toISOString(), ageMinutes: minutes(now - built),
    staleInstruments: payload.stale.length, incompleteInstruments: payload.incomplete.length,
  };
}

async function observe(url, headers, summarize, now, fetcher) {
  try {
    const response = await fetcher(url, { headers, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10_000) });
    if (!response.ok) return { status: 'unavailable', reason: 'HTTP ' + response.status };
    return summarize(await response.json(), now);
  } catch {
    // Не выводим URL, заголовки и необработанные исключения: среди них могут быть данные авторизации.
    return { status: 'unavailable', reason: 'network or invalid response' };
  }
}

export async function collectScheduleHealth({ token, now = Date.now(), fetcher = fetch }) {
  const [schedule, snapshot] = await Promise.all([
    observe('https://api.github.com/repos/medoed116/pricesketch/actions/workflows/pages.yml/runs?branch=main&event=schedule&per_page=30',
      { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      summarizeSchedule, now, fetcher),
    observe('https://medoed116.github.io/pricesketch/data/data-report.json',
      {}, summarizeSnapshot, now, fetcher),
  ]);
  return { observedAt: new Date(now).toISOString(), schedule, snapshot };
}

function display(value) {
  return value === null ? 'нет данных' : typeof value === 'number' ? String(Math.round(value * 10) / 10) : value;
}

export function formatSummary({ schedule, snapshot }) {
  const lines = ['### Контроль обновления MOEX (до текущего сбора)'];
  if (schedule.status === 'ok') {
    lines.push(
      '- Наблюдаемые запуски по расписанию: ' + schedule.sample,
      '- Возраст последнего запуска, мин: ' + display(schedule.latestAgeMinutes),
      '- Медианный / максимальный интервал, мин: ' + display(schedule.medianGapMinutes) + ' / ' + display(schedule.maxGapMinutes),
      '- Интервалы более ' + schedule.gapWarningMinutes + ' мин: ' + schedule.observedGapsOverThreshold,
      '- Медиана от создания до старта, мин: ' + display(schedule.medianCreatedToStartMinutes),
      '- Успешные / завершённые: ' + schedule.successful + ' / ' + schedule.completed,
    );
  } else lines.push('- История запусков недоступна: ' + schedule.reason);
  if (snapshot.status === 'ok') {
    lines.push('- Возраст опубликованного снимка, мин: ' + snapshot.ageMinutes,
      '- Устаревшие / неполные инструменты: ' + snapshot.staleInstruments + ' / ' + snapshot.incompleteInstruments);
  } else lines.push('- Опубликованный снимок недоступен: ' + snapshot.reason);
  lines.push('Интервалы рассчитаны по времени создания записей GitHub с вычетом плановой ночной паузы. Возраст снимка — от начала сбора, не от последней сделки. Это наблюдения, не доказательство пропущенных запусков или закрытия биржи.');
  return lines.join('\n') + '\n';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await collectScheduleHealth({ token: process.env.GITHUB_TOKEN });
  await mkdir('reports', { recursive: true });
  await writeFile('reports/pages-schedule-health.json', JSON.stringify(result, null, 2));
  const summary = formatSummary(result);
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, summary);
}
