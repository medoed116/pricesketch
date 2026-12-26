import { test } from 'node:test';
import assert from 'node:assert/strict';
import {shouldRunFallback,checkFallback,shouldPublish} from './pages-fallback-gate.mjs';
const now=Date.parse('2026-12-24T12:04:00Z');
const run=(age,event='schedule',status='completed',conclusion='success',head_branch='main')=>({
  created_at:new Date(now-age*60000).toISOString(),event,status,conclusion,head_branch
});
test('recent successful schedule skips redundant fallback',()=>assert.equal(shouldRunFallback([run(3)],now),false));
test('queued or running scheduled run skips fallback',()=>{
  for(const status of ['queued','in_progress'])assert.equal(shouldRunFallback([run(3,'schedule',status,null)],now),false);
});
test('stale, failed, cancelled or unrelated run allows fallback',()=>{
  for(const runs of [[run(13)],[run(3,'schedule','completed','failure')],[run(3,'schedule','completed','cancelled')],[run(3,'workflow_dispatch')],[run(3,'schedule','in_progress',null,'other')],[]])
    assert.equal(shouldRunFallback(runs,now),true);
});
test('reject invalid payload',()=>assert.throws(()=>shouldRunFallback(null,now)));
test('API error does not permit unverified fallback',async()=>{
  await assert.rejects(()=>checkFallback({token:'test',now,fetcher:async()=>({ok:false,status:503})}),/503/);
});
test('API response decides whether fallback is needed',async()=>{
  const fetcher=async()=>({ok:true,json:async()=>({workflow_runs:[run(3)]})});
  assert.equal(await checkFallback({token:'test',now,fetcher}),false);
});

test('ночью ручной запуск и PR доступны, автоматические пропускаются без запросов API', async () => {
  const night = Date.parse('2027-01-02T00:16:00+03:00');
  for (const event of ['push', 'pull_request', 'workflow_dispatch']) {
    assert.equal(await shouldPublish({ event, now: night, fallbackOnly: false }), true);
  }
  for (const event of ['schedule', 'workflow_dispatch']) {
    assert.equal(await shouldPublish({ event, now: night, fallbackOnly: true }), false);
  }
});

test('последний слот пропускает задержанный cron и проверяет резерв в 00:04 МСК', async () => {
  const time = Date.parse('2027-01-01T00:04:00+03:00');
  assert.equal(await shouldPublish({ event: 'schedule', now: time }), true);
  for (const recent of [true, false]) {
    const runs = recent ? [{ ...run(3), created_at: new Date(time - 180000).toISOString() }] : [];
    const fetcher = async () => ({ ok: true, json: async () => ({ workflow_runs: runs }) });
    assert.equal(await shouldPublish({ event: 'workflow_dispatch', fallbackOnly: true,
      token: 'fixture', now: time, fetcher }), !recent);
  }
});
