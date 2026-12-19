import { expect, test } from 'bun:test';
import { recoverMarket } from '../scripts/market-recovery';
import { instruments } from '../src/data/instruments';

const unavailable = async (): Promise<string> => { throw new Error('HTTP 503; резервного снимка нет'); };
test('отказ всех новых инструментов не блокирует обновление старых', async () => {
  const published = ['IRUS.P', 'USDRUB.P', 'GD1', 'NG1', 'IRUS', 'SBER'];
  const report = await Promise.all(instruments.filter(i => !published.includes(i.ticker))
    .map(async i => ({ ticker: i.ticker, ...await recoverMarket(i.ticker, 0, unavailable) })));
  expect(report).toHaveLength(12);
  expect(report.every(item => item.status === 'unavailable')).toBe(true);
  expect([...published, ...report.filter(r => r.status === 'fatal').map(r => r.ticker)]).toEqual(published);
});
test('старые инструменты без свежей и резервной истории остаются фатальными', async () => {
  for (const ticker of ['IRUS.P', 'USDRUB.P', 'GD1', 'NG1', 'IRUS', 'SBER']) {
    expect(await recoverMarket(ticker, 0, unavailable)).toEqual({ status: 'fatal' });
  }
});
test('целый резерв предпочтительнее частичной истории и для новых инструментов', async () => {
  for (const ticker of ['SBER', 'MMH7']) for (const count of [0, 3]) {
    expect(await recoverMarket(ticker, count, async () => '2026-12-01T12:00:00Z'))
      .toEqual({ status: 'stale', lastSuccess: '2026-12-01T12:00:00Z' });
  }
});
test('частичный свежий снимок явно incomplete, ошибка резервирования не становится stale', async () => {
  for (const ticker of ['SBER', 'MMH7']) {
    expect(await recoverMarket(ticker, 3, unavailable)).toEqual({ status: 'incomplete' });
    expect(await recoverMarket(ticker, 0, async () => { throw new Error('Повреждён резерв'); }))
      .toEqual({ status: ticker === 'SBER' ? 'fatal' : 'unavailable' });
  }
});

import { mkdir, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { timeframes } from '../src/data/instruments';
test('реальный сборщик: новые HTTP503, старые обновлены по 11 TF; отказ старого блокирует выпуск', async () => {
  await mkdir('work', { recursive: true });
  const root = await mkdtemp(resolve('work/market-outage-'));
  try {
    for (const failOld of ['', 'SBER']) {
      const cwd = root + (failOld ? '/fatal' : '/allowed');
      await mkdir(cwd);
      const child = Bun.spawn([process.execPath, '--preload', resolve('tests/fixtures/market-outage-preload.ts'), resolve('scripts/fetch-market.ts')],
        { cwd, env: { ...process.env, FAIL_OLD: failOld }, stdout: 'pipe', stderr: 'pipe' });
      const [code, out, err] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
      expect(code, out + err).toBe(failOld ? 1 : 0);
      const report = JSON.parse(await readFile(cwd+'/dist/data/data-report.json', 'utf8'));
      expect(report.incomplete.filter((r: {status: string}) => r.status === 'unavailable')).toHaveLength(12);
      expect(report.stale).toEqual([]);
      if (failOld) expect(report.incomplete.find((r: {ticker: string}) => r.ticker === 'SBER').status).toBe('fatal');
      else for (const ticker of ['IRUS.P','USDRUB.P','GD1','NG1','IRUS','SBER']) for (const frame of timeframes) {
        const snapshot = JSON.parse(await readFile(`${cwd}/dist/data/market/${ticker}/${frame}/0.json`, 'utf8'));
        expect(snapshot.updatedAt).toBe(report.builtAt);
        expect(snapshot.candles).toHaveLength(1);
        expect(snapshot.candles[0].close).toBe(101);
      }
      expect((await readdir(cwd+'/dist/data/market')).filter(name => name.startsWith('.previous-'))).toEqual([]);
      expect(await Bun.file(cwd+'/dist/data/market/MMH7/D/0.json').exists()).toBe(false);
    }
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('реальный сборщик: повтор 1h и нулевая минутная полнота сохраняют полный fallback', async () => {
  await mkdir('work', { recursive: true });
  const root = await mkdtemp(resolve('work/market-partial-'));
  try {
    const cwd = root + '/case';
    await mkdir(cwd);
    const child = Bun.spawn([process.execPath, '--preload', resolve('tests/fixtures/market-outage-preload.ts'), resolve('scripts/fetch-market.ts')],
      { cwd, env: { ...process.env, REPEAT_SBER_H1: '1' }, stdout: 'pipe', stderr: 'pipe' });
    const [code, out, err] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
    expect(code, out + err).toBe(0);
    const report = JSON.parse(await readFile(cwd+'/dist/data/data-report.json', 'utf8'));
    expect(report.stale.find((item: { ticker: string }) => item.ticker === 'SBER')?.lastSuccess).toBe('2026-12-01T12:00:00.000Z');
    for (const frame of timeframes) {
      const snapshot = JSON.parse(await readFile(`${cwd}/dist/data/market/SBER/${frame}/0.json`, 'utf8'));
      expect(snapshot.dataVersion).toBe(5);
      expect(snapshot.updatedAt).toBe('2026-12-01T12:00:00.000Z');
      expect(snapshot.candles).toEqual([{ time: 1796126400, open: 90, high: 95, low: 85, close: 90, volume: 900 }]);
    }
    expect((await readdir(cwd+'/dist/data/market')).filter(name => name.startsWith('.previous-'))).toEqual([]);
  } finally { await rm(root, { recursive: true, force: true }); }
});
