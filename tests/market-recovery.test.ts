import { expect, test } from 'bun:test';
import { recoverMarket } from '../scripts/market-recovery';
import { instruments } from '../src/data/instruments';

const unavailable = async (): Promise<string> => { throw new Error('HTTP 503; резервного снимка нет'); };
test('отказ всех новых инструментов не блокирует обновление старых', async () => {
  const published = ['IRUS.P', 'USDRUB.P', 'GD1', 'NG1', 'IRUS', 'SBER'];
  const report = await Promise.all(instruments.filter(i => !published.includes(i.ticker))
    .map(async i => ({ ticker: i.ticker, ...await recoverMarket(i.ticker, 0, unavailable) })));
  expect(report).toHaveLength(instruments.length - published.length);
  expect(report).toContainEqual({ticker:'BRH7',status:'unavailable'});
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
test('сборщик обновляет BRH7 по всем ТФ, допускает HTTP503 для новых тикеров и блокирует выпуск при отказе старого', async () => {
  await mkdir('work', { recursive: true });
  const root = await mkdtemp(resolve('work/market-outage-'));
  try {
    for (const scenario of ['allowed','fatal','brent']) {
      const failOld = scenario === 'fatal' ? 'SBER' : '';
      const expected = ['IRUS.P','USDRUB.P','GD1','NG1','IRUS','SBER'];
      if (scenario === 'brent') expected.push('BRH7');
      const cwd = root + '/' + scenario;
      await mkdir(cwd);
      const child = Bun.spawn([process.execPath, '--preload', resolve('tests/fixtures/market-outage-preload.ts'), resolve('scripts/fetch-market.ts')],
        { cwd, env: { ...process.env, FAIL_OLD: failOld, FIXTURE_BRH7: scenario === 'brent' ? '1' : '0' }, stdout: 'pipe', stderr: 'pipe' });
      const [code, out, err] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
      expect(code, out + err).toBe(failOld ? 1 : 0);
      const report = JSON.parse(await readFile(cwd+'/dist/data/data-report.json', 'utf8'));
      const unavailable = report.incomplete.filter((r: {status:string})=>r.status==='unavailable').map((r: {ticker:string})=>r.ticker);
      expect(unavailable.sort()).toEqual(instruments.filter(i=>!expected.includes(i.ticker)).map(i=>i.ticker).sort());
      expect(report.stale).toEqual([]);
      if (failOld) expect(report.incomplete.find((r: {ticker: string}) => r.ticker === 'SBER').status).toBe('fatal');
      else for (const ticker of expected) for (const frame of timeframes) {
        const snapshot = JSON.parse(await readFile(`${cwd}/dist/data/market/${ticker}/${frame}/0.json`, 'utf8'));
        expect(snapshot.updatedAt).toBe(report.builtAt);
        expect(snapshot.candles.length).toBeGreaterThan(0);
        expect(snapshot.candles[0].close).toBe(101);
      }
      expect((await readdir(cwd+'/dist/data/market')).filter(name => name.startsWith('.previous-'))).toEqual([]);
      expect(await Bun.file(cwd+'/dist/data/market/MMH7/D/0.json').exists()).toBe(false);
    }
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('реальный сборщик: повтор 1h не маскируется несовместимым резервом v4', async () => {
  await mkdir('work', { recursive: true });
  const root = await mkdtemp(resolve('work/market-partial-'));
  try {
    const cwd = root + '/case';
    await mkdir(cwd);
    const child = Bun.spawn([process.execPath, '--preload', resolve('tests/fixtures/market-outage-preload.ts'), resolve('scripts/fetch-market.ts')],
      { cwd, env: { ...process.env, REPEAT_SBER_H1: '1' }, stdout: 'pipe', stderr: 'pipe' });
    const [code, out, err] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
    expect(code, out + err).toBe(1);
    const report = JSON.parse(await readFile(cwd+'/dist/data/data-report.json', 'utf8'));
    expect(report.stale.some((item: { ticker: string }) => item.ticker === 'SBER')).toBe(false);
    expect(report.incomplete.find((item: { ticker: string }) => item.ticker === 'SBER')?.status).toBe('incomplete');
    expect(await Bun.file(cwd+'/dist/data/market/SBER/1h/0.json').exists()).toBe(false);
    expect((await readdir(cwd+'/dist/data/market')).filter(name => name.startsWith('.previous-'))).toEqual([]);
  } finally { await rm(root, { recursive: true, force: true }); }
});
