import { mkdir, writeFile, readdir, stat } from 'node:fs/promises';
const started = Date.now();
const commands = [['bun', 'run', 'build'], ['bun', 'scripts/fetch-moex.ts'], ['bun', 'scripts/fetch-market.ts'], ['bun', 'scripts/verify-market-frames.ts']];
const steps = [];
for (const command of commands) {
  const before = Date.now();
  const process = Bun.spawn(command, { stdout: 'inherit', stderr: 'inherit' });
  const exitCode = await process.exited;
  steps.push({ command: command.join(' '), exitCode, seconds: (Date.now() - before) / 1000 });
  if (exitCode) break;
}
async function size(path: string): Promise<number> {
  try {
    const info = await stat(path);
    if (!info.isDirectory()) return info.size;
    return (await Promise.all((await readdir(path)).map(name => size(`${path}/${name}`)))).reduce((a,b) => a+b, 0);
  } catch { return 0; }
}
await mkdir('reports/market-dry-run', { recursive: true });
await writeFile('reports/market-dry-run/build.json', JSON.stringify({ startedAt: new Date(started).toISOString(),
  seconds: (Date.now()-started)/1000, steps, dataBytes: await size('dist/data'), marketBytes: await size('dist/data/market') }, null, 2));
if (steps.some(step => step.exitCode)) process.exitCode = 1;
