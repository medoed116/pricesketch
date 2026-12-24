// Optional independent fallback scheduler for PriceSketch.
// Deploy as a Cloudflare Worker with a secret GITHUB_TOKEN (Actions: write).
// It runs three minutes after the native GitHub schedule, never from the phone.
const owner = 'medoed116';
const repository = 'pricesketch';
const workflow = 'pages.yml';
const maxRecentMinutes = 12;

export function shouldDispatch(runs, now = Date.now()) {
  if (!Array.isArray(runs)) throw new Error('Invalid GitHub runs payload');
  const recent = runs.some(run => {
    if (run.head_branch !== 'main') return false;
    const time = Date.parse(run.created_at);
    if (!Number.isFinite(time) || time > now) return false;
    const age = (now - time) / 60000;
    if (age > maxRecentMinutes) return false;
    return run.status === 'queued' || run.status === 'in_progress' ||
      (run.status === 'completed' && run.conclusion === 'success');
  });
  return !recent;
}

export async function runFallback(token, now = Date.now(), fetcher = fetch) {
  if (!token) throw new Error('GITHUB_TOKEN secret is required');
  const base = `https://api.github.com/repos/${owner}/${repository}/actions/workflows/${workflow}`;
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'pricesketch-external-scheduler'
  };
  const result = await fetcher(`${base}/runs?branch=main&per_page=30`, {
    headers, signal: AbortSignal.timeout(12000)
  });
  if (!result.ok) throw new Error(`GitHub runs status ${result.status}`);
  const payload = await result.json();
  if (!shouldDispatch(payload.workflow_runs, now)) return 'already-running-or-fresh';
  const dispatched = await fetcher(`${base}/dispatches`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ref: 'main', inputs: { force_rebuild: 'false' } }),
    signal: AbortSignal.timeout(12000)
  });
  if (dispatched.status !== 204) throw new Error(`GitHub dispatch status ${dispatched.status}`);
  return 'dispatched';
}

export default {
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(runFallback(env.GITHUB_TOKEN).then(result => console.log('PriceSketch:', result)));
  }
};
