import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shouldDispatch, runFallback } from './cloudflare-worker.mjs';
const now = Date.parse('2026-12-24T12:04:00Z');
const run = (minutes, status, conclusion = null, head_branch = 'main') => ({
  created_at: new Date(now - minutes * 60000).toISOString(),
  head_branch, status, conclusion
});
test('recent success or active run prevents duplicate dispatch', () => {
  for (const item of [run(3, 'queued'), run(3, 'in_progress'), run(3, 'completed', 'success')])
    assert.equal(shouldDispatch([item], now), false);
});
test('failed, old, or other-branch runs allow fallback', () => {
  for (const item of [run(3, 'completed', 'failure'), run(18, 'completed', 'success'), run(3, 'in_progress', null, 'other')])
    assert.equal(shouldDispatch([item], now), true);
});
test('invalid run payload fails closed', () => {
  assert.throws(() => shouldDispatch(null, now));
});
test('fallback dispatches once and uses no force rebuild', async () => {
  const requests = [];
  const fetcher = async (url, options) => {
    requests.push({ url, options });
    if (url.includes('/runs?')) return { ok: true, json: async () => ({ workflow_runs: [] }) };
    return { status: 204 };
  };
  assert.equal(await runFallback('fake-test-token', now, fetcher), 'dispatched');
  assert.equal(requests.length, 2);
  assert.equal(requests[1].options.method, 'POST');
  assert.deepEqual(JSON.parse(requests[1].options.body), { ref: 'main', inputs: { force_rebuild: 'false' } });
});
test('fallback skips dispatch on recent successful run', async () => {
  let count = 0;
  const fetcher = async () => {
    count++;
    return { ok: true, json: async () => ({ workflow_runs: [run(3, 'completed', 'success')] }) };
  };
  assert.equal(await runFallback('fake-test-token', now, fetcher), 'already-running-or-fresh');
  assert.equal(count, 1);
});
test('GitHub API failures do not trigger blind dispatch', async () => {
  await assert.rejects(() => runFallback('fake-test-token', now, async () => ({ ok: false, status: 503 })), /503/);
});
