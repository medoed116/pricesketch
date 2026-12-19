const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const url = 'https://medoed116.github.io/pricesketch/';

(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', headless: true,
    args: ['--no-sandbox', '--ignore-certificate-errors'] });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, ignoreHTTPSErrors: true });
    const errors = [];
    const marketResponses = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => {
      if (response.url().includes('/data/market/')) marketResponses.push({ url: response.url(), status: response.status() });
    });
    const chooseTicker = async ticker => {
      await page.locator('#ticker-button').click();
      await page.locator('#ticker-query').fill(ticker);
      await page.locator(`#ticker-results [data-ticker="${ticker}"] .ticker-choice`).click();
      await page.waitForFunction(value => document.querySelector('#market-status')?.textContent.includes(value)
        || document.querySelector('#current-ticker')?.textContent === value, ticker);
    };
    const chooseFrame = async frame => {
      await page.locator('#timeframe-button').click();
      await page.locator(`[data-frame="${frame}"]`).click();
      await page.waitForFunction(value => document.querySelector('#current-timeframe')?.textContent === value, frame);
    };
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.querySelector('#market-price')?.textContent.trim() !== '—', null, { timeout: 20000 });
    const initial = { ticker: await page.locator('#current-ticker').textContent(), frame: await page.locator('#current-timeframe').textContent() };

    await chooseTicker('MMH7');
    await chooseFrame('1h');
    await page.waitForFunction(() => !document.querySelector('#market-status')?.textContent.trim()
      && document.querySelector('#market-price')?.textContent.trim() !== '—', null, { timeout: 20000 });
    const mmh7Hourly = { ticker: await page.locator('#current-ticker').textContent(), frame: await page.locator('#current-timeframe').textContent(),
      price: await page.locator('#market-price').textContent(), status: await page.locator('#market-status').textContent() };
    await chooseFrame('30m');
    await page.waitForFunction(() => !document.querySelector('#market-status')?.textContent.trim()
      && document.querySelector('#market-price')?.textContent.trim() !== '—', null, { timeout: 20000 });
    const recovered = { ticker: await page.locator('#current-ticker').textContent(), frame: await page.locator('#current-timeframe').textContent(),
      price: await page.locator('#market-price').textContent(), status: await page.locator('#market-status').textContent() };

    await page.evaluate(() => new Promise(resolve => {
      const request = indexedDB.open('replicatw.market', 1);
      request.onsuccess = () => { const tx = request.result.transaction('candles', 'readwrite');
        tx.objectStore('candles').delete('MMH7/1h'); tx.oncomplete = () => { request.result.close(); resolve(true); }; };
      request.onerror = () => resolve(false);
    }));
    await page.route('**/data/market/MMH7/1h/0.json', async route => {
      await new Promise(resolve => setTimeout(resolve, 1200));
      await route.continue();
    });
    await page.locator('#timeframe-button').click();
    await page.locator('[data-frame="1h"]').click();
    await page.waitForTimeout(100);
    await page.locator('#timeframe-button').click();
    await page.locator('[data-frame="30m"]').click();
    await page.waitForFunction(() => document.querySelector('#current-timeframe')?.textContent === '30m'
      && !document.querySelector('#market-status')?.textContent.trim(), null, { timeout: 20000 });
    await page.waitForTimeout(1400);
    assert.equal((await page.locator('#market-status').textContent()).trim(), '');
    const lateResponseIsolation = true;

    await chooseTicker('IRUS.P');
    await chooseFrame('1h');
    await page.waitForFunction(() => !document.querySelector('#market-status')?.textContent.trim()
      && document.querySelector('#market-price')?.textContent.trim() !== '—', null, { timeout: 20000 });
    await page.waitForFunction(() => new Promise(resolve => {
      const request = indexedDB.open('replicatw.market', 1);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction('candles', 'readonly');
        const keys = tx.objectStore('candles').getAllKeys();
        keys.onsuccess = () => { resolve(keys.result.includes('IRUS.P/1h')); db.close(); };
        tx.onerror = () => { db.close(); resolve(false); };
      };
      request.onerror = () => resolve(false);
    }), null, { timeout: 10000 });
    const irusp = { ticker: await page.locator('#current-ticker').textContent(), frame: await page.locator('#current-timeframe').textContent(),
      price: await page.locator('#market-price').textContent() };
    await chooseTicker('IRUS');
    await page.waitForFunction(() => !document.querySelector('#market-status')?.textContent.trim()
      && document.querySelector('#market-price')?.textContent.trim() !== '—', null, { timeout: 20000 });
    const irus = { ticker: await page.locator('#current-ticker').textContent(), frame: await page.locator('#current-timeframe').textContent(),
      price: await page.locator('#market-price').textContent() };

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.querySelector('#market-price')?.textContent.trim() !== '—', null, { timeout: 20000 });
    assert.deepEqual(errors, []);
    assert(marketResponses.some(item => item.url.includes('/MMH7/1h/0.json') && item.status === 200));
    assert(marketResponses.some(item => item.url.includes('/MMH7/30m/0.json') && item.status === 200));
    assert.equal(recovered.status, '');
    const cacheKeys = await page.evaluate(() => new Promise(resolve => {
      const request = indexedDB.open('replicatw.market', 1);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction('candles', 'readonly');
        const keys = tx.objectStore('candles').getAllKeys();
        keys.onsuccess = () => { resolve(keys.result); db.close(); };
        tx.onerror = () => { db.close(); resolve([]); };
      };
      request.onerror = () => resolve([]);
    }));
    assert(cacheKeys.includes('MMH7/30m@2') && cacheKeys.includes('IRUS.P/1h') && cacheKeys.includes('IRUS/1h'));
    const result = { browser: 'Chromium', viewport: '390x844', source: 'live GitHub Pages static snapshots', coldLoad: initial,
      mmh7Hourly, switchedTo30m: recovered, irusp1h: irusp, irus1h: irus,
      lateResponseIsolation, indexedDbCacheKeys: cacheKeys, reload: 'price loaded', marketRequests: marketResponses.length, errors };
    console.log(JSON.stringify(result, null, 2));
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
