import { mkdir, writeFile, appendFile } from 'node:fs/promises';
const results = [];
// Без повторов: ровно один старый и один новый инструмент до массового аудита.
for (const secid of ['IMOEXF', 'MMH7']) {
  const url = `https://iss.moex.com/iss/engines/futures/markets/forts/securities/${secid}/candles.json?iss.meta=off&interval=24&from=2026-01-01`;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
    const payload = response.ok ? await response.json() : null;
    results.push({ secid, url, status: response.status, valid: Array.isArray(payload?.candles?.data) });
  } catch (error) { results.push({ secid, url, status: null, valid: false, error: String(error) }); }
}
const ready = results.every(row => row.status === 200 && row.valid);
await mkdir('reports/market-dry-run', { recursive: true });
await writeFile('reports/market-dry-run/probe.json', JSON.stringify({ checkedAt: new Date().toISOString(), ready, results }, null, 2));
console.log(JSON.stringify({ ready, results }));
if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `ready=${ready}\n`);
if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY,
  `## MOEX ISS\n${results.map(row => `- ${row.secid}: HTTP ${row.status ?? 'network error'}`).join('\n')}\n\n${ready ? 'Контроль доступен; запускается аудит и пробная сборка.' : 'BLOCKED: массовые запросы и сборка данных пропущены.'}\n`);
