import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectScheduleHealth, summarizeSchedule, summarizeSnapshot, formatSummary } from './pages-schedule.mjs';
const now = Date.parse('2026-12-22T12:00:00Z');
const date = min => new Date(now - min * 60000).toISOString();
const run = (id, min, extra = {}) => ({ id, created_at: date(min), run_started_at: date(min - 1), head_branch: 'main', event: 'schedule', status: 'completed', conclusion: 'success', ...extra });
test('различает интервал между запусками и ожидание старта, сортирует и исключает дубли', () => {
  const result = summarizeSchedule({ workflow_runs: [run(1, 80), run(3, 5), run(2, 15), run(2, 15), run(4, 1, { event: 'push' })] }, now);
  assert.equal(result.sample, 3);
  assert.equal(result.latestAgeMinutes, 5);
  assert.equal(result.medianGapMinutes, 37.5);
  assert.equal(result.maxGapMinutes, 65);
  assert.equal(result.observedGapsOverThreshold, 1);
  assert.equal(result.medianCreatedToStartMinutes, 1);
});
test('нулевая или единственная запись не изображает корректное расписание', () => {
  for (const workflow_runs of [[], [run(1, 5)]]) {
    const result = summarizeSchedule({ workflow_runs }, now);
    assert.equal(result.maxGapMinutes, null);
    assert.equal(result.medianGapMinutes, null);
  }
});
test('будущие, неверные и противоречивые даты не используются', () => {
  for (const workflow_runs of [[run(1, -5)], [run(1, 5, { created_at: 'bad' })], [run(1, 5), run(1, 8)], [run(1, 5, { run_started_at: date(9) })]]) {
    assert.throws(() => summarizeSchedule({ workflow_runs }, now));
  }
});
test('возраст снимка и статус инструментов отделены от возраста запуска', () => {
  assert.deepEqual(summarizeSnapshot({ builtAt: date(30), stale: [{}], incomplete: [] }, now), { status: 'ok', builtAt: date(30), ageMinutes: 30, staleInstruments: 1, incompleteInstruments: 0 });
  assert.throws(() => summarizeSnapshot({ builtAt: date(-5), stale: [], incomplete: [] }, now));
});
test('недоступность одного источника не мешает наблюдению второго; токен только GitHub API', async () => {
  const calls = [];
  const result = await collectScheduleHealth({ token: 'fixture-token', now, fetcher: async (url, options) => {
    calls.push([url, options.headers]);
    if (url.startsWith('https://api.github.com/')) return { ok: false, status: 403 };
    return { ok: true, json: async () => ({ builtAt: date(20), stale: [], incomplete: [] }) };
  } });
  assert.equal(result.schedule.status, 'unavailable');
  assert.equal(result.snapshot.ageMinutes, 20);
  assert.equal(calls[0][1].Authorization, 'Bearer fixture-token');
  assert.equal(calls[1][1].Authorization, undefined);
  assert.doesNotMatch(JSON.stringify(result), /fixture-token/);
  assert.match(formatSummary(result), /недоступна: HTTP 403/);
});

test('пауза 00:01–07:01 МСК не даёт ложной тревоги и не скрывает пропуск утром', () => {
  const at = time => Date.parse('2027-01-01T' + time + ':00+03:00');
  const recorded = (id, time) => run(id, 1, { created_at: new Date(at(time)).toISOString(), run_started_at: null });
  for (const [time, expected] of [['07:01', 15], ['07:46', 60]]) {
    const result = summarizeSchedule({ workflow_runs: [recorded(1, '00:01'), recorded(2, time)] }, at('08:00'));
    assert.equal(result.maxGapMinutes, expected);
    assert.equal(result.observedGapsOverThreshold, expected > 30 ? 1 : 0);
  }
});
