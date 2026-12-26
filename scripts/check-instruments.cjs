const assert = require('node:assert/strict');
const { chromium, devices } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ ...devices['iPhone 13'], defaultBrowserType: undefined });
    const errors = [], requests = [];
    page.on('pageerror', e => errors.push(String(e)));
    // Только проверочный стенд: фикстуры не попадают в публикацию рыночных данных.
    await page.route('**/data/market/*/*/*.json', route => {
      const match = route.request().url().match(/market\/([^/]+)\/([^/]+)\//);
      if (match) requests.push(match.slice(1).join('/'));
      return route.fulfill({ json: { dataVersion: 5, minuteGridVersion: 2, updatedAt: new Date().toISOString(), pages: 1,
        candles: Array.from({ length: 100 }, (_, i) => ({ time: 1760000400 + i * 86400, open: 100+i, high: 102+i, low: 99+i, close: 101+i, volume: 10 })) } });
    });
    await page.goto(process.env.INSTRUMENT_APP_URL || 'http://localhost:4265/pricesketch/');
    await page.locator('.ticker-order-toolbar').waitFor({ state: 'attached' });
    const oldDrawing = { lines: [{ id: 'saved-line', type: 'horizontal-line', points: [{ time: 1760000400, price: 101 }], style: { color: '#f8bc62', width: 1, dash: 'solid' }, locked: false }], undo: [], redo: [] };
    await page.evaluate(async document => {
      const storage = await import('/pricesketch/src/storage/drawings.ts');
      await storage.saveDrawings('GD1', document);
      localStorage.setItem('replicatw.drawings.magnet', 'weak');
    }, oldDrawing);
    await page.locator('#ticker-button').click();
    const standard = await page.locator('#ticker-results > li').evaluateAll(rows => rows.map(row => row.dataset.ticker));
    assert.equal(standard.length, 20);
    assert(standard.includes('MMU7') && standard.includes('BRH7'));
    assert.match(await page.locator('li[data-ticker="IRUS.P"]').innerText(), /∞/);
    await page.getByRole('button', { name: 'Изменить порядок', exact: true }).click();
    await page.waitForTimeout(300);
    const a = await page.locator('li[data-ticker="IRUS"] .ticker-drag').boundingBox();
    const list = await page.locator('#ticker-results').boundingBox();
    const b = { x: a.x, width: a.width, y: list.y + list.height - 12, height: 0 };
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: a.x+a.width/2, y: a.y+a.height/2 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: b.x+b.width/2, y: b.y+b.height/2 }] });
    await page.waitForTimeout(600);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    let saved = await page.evaluate(() => JSON.parse(localStorage.getItem('replicatw.market.preferences')));
    assert.ok(saved.tickerOrder.indexOf('IRUS') > saved.tickerOrder.indexOf('SBER'));
    assert.equal(new Set(saved.tickerOrder).size, standard.length);
    assert.equal(saved.ticker, 'IRUS.P');
    assert.deepEqual(saved.favorites, ['IRUS.P','USDRUB.P','GD1','NG1']);
    // Проверяем сохранение частичного порядка при добавлении инструментов.
    await page.evaluate(() => {
      const key = 'replicatw.market.preferences';
      const state = JSON.parse(localStorage.getItem(key));
      state.tickerOrder = ['NG1', 'SBER']; localStorage.setItem(key, JSON.stringify(state));
    });
    await page.reload(); await page.locator('.ticker-order-toolbar').waitFor({ state: 'attached' }); await page.locator('#ticker-button').click();
    assert.equal(await page.locator('#ticker-results > li').first().getAttribute('data-ticker'), 'NG1');
    assert.equal(await page.locator('#ticker-results > li').count(), standard.length);
    await page.getByRole('button', { name: 'Изменить порядок', exact: true }).click();
    await page.getByRole('button', { name: 'Стандартный порядок', exact: true }).click();
    assert.deepEqual(await page.locator('#ticker-results > li').evaluateAll(rows => rows.map(row => row.dataset.ticker)), standard);
    await page.getByRole('button', { name: 'Готово', exact: true }).click();
    for (const ticker of ['MMH7', 'MMM7', 'CNYRUBF', 'GLDRUBF', 'EDM7', 'NAM7', 'SFM7', 'GDM7', 'SVM7', 'PTM7', 'PDM7', 'BRH7', 'CEM7']) {
      if (!await page.locator('#ticker-search').isVisible()) await page.locator('#ticker-button').click();
      await page.locator(`li[data-ticker="${ticker}"] .ticker-choice`).click();
      await page.waitForFunction(t => document.querySelector('#current-ticker')?.textContent === t, ticker);
      for (const frame of ['1m','5m','10m','15m','30m','1h','3h','4h','D','W','M']) {
        await page.locator('#timeframe-button').click();
        await page.locator(`[data-frame="${frame}"]`).click();
        await page.waitForFunction(f => document.querySelector('#timeframe-button')?.textContent.includes(f), frame);
      }
    }
    assert.match(await page.locator('.chart-expiration').innerText(), /15.06.2027/);
    await page.getByRole('button', { name: 'Спецификация инструмента', exact: true }).click();
    assert.match(await page.locator('.instrument-spec-dialog').innerText(), /Ручной ввод в будущем калькуляторе/);
    assert.match(await page.locator('.instrument-spec-dialog').innerText(), /Данные пользователя/);
    if (process.env.SPEC_SCREENSHOT) await page.screenshot({ path: process.env.SPEC_SCREENSHOT });
    await page.locator('.instrument-spec-dialog').getByRole('button', { name: 'Закрыть' }).click();
    const preserved = await page.evaluate(async () => {
      const storage = await import('/pricesketch/src/storage/drawings.ts');
      return { document: await storage.readDrawings('GD1'), magnet: localStorage.getItem('replicatw.drawings.magnet') };
    });
    assert.deepEqual(preserved.document, oldDrawing);
    assert.equal(preserved.magnet, 'weak');
    assert.ok(requests.every(value => !value.startsWith('IMOEXF/')));
    assert.deepEqual(errors, []);
    console.log('Мобильный Chromium: touch drag, порядок после reload, новые тикеры, сброс, 13 × 11 переключений — OK (фикстуры).');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
