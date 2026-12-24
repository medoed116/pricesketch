// Fallback-only GitHub workflow dispatch: skip expensive publication when native
// schedule already started successfully or is still active in this quarter-hour.
// The caller is cron-job.org; no external proxy or extra secret is required.
export function shouldRunFallback(runs, now = Date.now()) {
  if (!Array.isArray(runs)) throw new Error('Invalid workflow runs');
  for (const run of runs) {
    if (run.event !== 'schedule' || run.head_branch !== 'main') continue;
    const created = Date.parse(run.created_at);
    if (!Number.isFinite(created) || created > now) continue;
    const age = (now - created) / 60000;
    if (age > 12) continue;
    if (run.status === 'queued' || run.status === 'in_progress' ||
        (run.status === 'completed' && run.conclusion === 'success')) return false;
  }
  return true;
}
export async function checkFallback({token, fetcher=fetch, now=Date.now()}) {
  if (!token) throw new Error('Missing GITHUB_TOKEN');
  const response = await fetcher(
    'https://api.github.com/repos/medoed116/pricesketch/actions/workflows/pages.yml/runs?branch=main&event=schedule&per_page=30',
    { headers: { Authorization: 'Bearer '+token, Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'PriceSketch-fallback-check' },
      signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw new Error('GitHub API HTTP '+response.status);
  const payload=await response.json();
  return shouldRunFallback(payload.workflow_runs,now);
}
if (process.argv[1] && import.meta.url === new URL('file://'+process.argv[1]).href) {
  const shouldRun=await checkFallback({token:process.env.GITHUB_TOKEN});
  const {appendFile}=await import('node:fs/promises');
  await appendFile(process.env.GITHUB_OUTPUT, 'should_run='+(shouldRun?'true':'false')+'\n');
  console.log(shouldRun?'Fallback required: no recent healthy scheduled run':'Fallback skipped: scheduled run already healthy');
}
