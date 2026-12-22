const { chromium } = require(process.env.PLAYWRIGHT_CORE_PATH || 'playwright-core');
const assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } }), errors = [];
    let workers = 0; page.on('worker', () => workers++); page.on('pageerror', e => errors.push(e.message));
    await page.goto('http://127.0.0.1:4233/pricesketch/tests/worker-smoke/index.html?price-action=1');
    await page.waitForFunction(() => !!window.paTest); assert.equal(workers, 0);
    const verification = await page.evaluate(() => window.paTest.verify()), results = [];
    for (const kind of ['pin', 'pinocchio', 'inside', 'outside', 'railroad', 'reversal', 'engulfing', 'false-breakout']) {
      await page.evaluate(k => window.paTest.use(k), kind);
      await page.locator(`[data-price-action="${kind}"] >button`).click();
      const dialog = page.locator('#pa-settings-' + kind);
      await dialog.locator('[name=left]').fill('1'); await dialog.locator('[name=right]').fill('1');
      if (kind === 'pin') {
        await dialog.locator('[name=pinPreset]').selectOption('strict');
        assert.equal(await dialog.locator('[name=minTailBody]').inputValue(), '300');
        assert.equal(await dialog.locator('[data-pin-range=tail]').inputValue(), '5');
        await dialog.locator('[data-pin-range=nose]').evaluate(el => { el.value = '450'; el.dispatchEvent(new Event('input', { bubbles: true })); });
        assert.equal(await dialog.locator('[name=minTailBody]').inputValue(), '450');
        assert.equal(await dialog.locator('[name=pinPreset]').inputValue(), 'custom');
        await dialog.locator('[name=left]').fill('1'); await dialog.locator('[name=right]').fill('1');
        await dialog.locator('[name=minTailBody]').fill('200');
        await dialog.locator('[name=maxNoseFraction]').fill('10');
        await dialog.locator('[name=bodyZoneFraction]').fill('25');
      }
      if (kind === 'pinocchio') {
        assert.equal(await dialog.locator('[name=ideal]').isChecked(), true);
        assert.equal(await dialog.locator('[name=medium]').isChecked(), false);
        await dialog.locator('[name=medium]').check();
      }
      if (kind === 'railroad') { await dialog.locator('[name=minBodyFraction]').fill('0.7'); await dialog.locator('[name=endpointTicks]').fill('0'); }
      await dialog.locator('.method-open').click();
      if (kind === 'pin') {
        const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('pricesketch.price-action.v1.pin')).options.pin);
        assert.deepEqual(saved, { minTailBody: 2, maxNoseFraction: .1, bodyZoneFraction: .25 });
        await page.locator('[data-price-action=pin] >button').click();
        assert.equal(await dialog.locator('[name=minTailBody]').inputValue(), '200');
        await dialog.locator('[name=pinPreset]').selectOption('soft');
        await dialog.locator('.debug-close').click();
        assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('pricesketch.price-action.v1.pin')).options.pin), saved);
      }
      await page.locator(`[data-price-action="${kind}"] >label input`).check();
      await page.waitForFunction(k => document.querySelector(`[data-price-action="${k}"] output`).textContent.includes('форм'), kind);
      const status = await page.locator(`[data-price-action="${kind}"] >output`).textContent();
      assert(status.startsWith(kind === 'false-breakout' ? '2 форм' : '1 форм'), kind + ' ' + status);
      if (kind === 'pinocchio') {
        await page.locator('[data-price-action=pinocchio] >button').click();
        await dialog.locator('[name=ideal]').uncheck();
        await dialog.locator('.method-open').click();
        await page.waitForFunction(() => document.querySelector('[data-price-action=pinocchio] >output').textContent.startsWith('0 форм'));
        await page.locator('[data-price-action=pinocchio] >button').click();
        await dialog.locator('[name=ideal]').check();
        await dialog.locator('.method-open').click();
        await page.waitForFunction(() => document.querySelector('[data-price-action=pinocchio] >output').textContent.startsWith('1 форм'));
      }
      results.push({ kind, status }); await page.locator(`[data-price-action="${kind}"] >label input`).uncheck();
    }
    await page.locator('[data-price-action=inside] >label input').check();
    await page.evaluate(() => window.paTest.rapid());
    await page.waitForFunction(() => document.querySelector('[data-price-action=inside] >output').textContent.startsWith('1 форм'));
    await page.locator('[data-price-action=inside] >label input').uncheck();
    await page.evaluate(() => window.paTest.large()); const before = workers;
    await page.locator('[data-price-action=inside] >label input').check();
    await page.waitForFunction(()=>{const t=document.querySelector('[data-price-action=inside] >output').textContent;return t.includes('форм')&&t.includes('Анализ 500 из');});assert.equal(workers,before+1);
    await page.locator('[data-price-action=inside] >label input').uncheck();
    assert.deepEqual(errors, []);
    const ui = await browser.newPage();
    await ui.route('**/*', r => new URL(r.request().url()).origin === 'http://127.0.0.1:4232' ? r.continue() : r.abort());
    await ui.goto('http://127.0.0.1:4232/pricesketch/'); await ui.waitForSelector('[data-price-action=pin]', { state: 'attached' });
    let mobileChecks = 0;
    for (const width of [320, 360, 375, 390, 414, 430]) for (const landscape of [false, true]) {
      const viewport = landscape ? { width: Math.round(width * 1.9), height: width } : { width, height: Math.round(width * 1.9) };
      await ui.setViewportSize(viewport); await ui.locator('#indicators-toggle').click();
      for (const kind of ['pin', 'pinocchio', 'inside', 'outside', 'railroad', 'reversal', 'engulfing', 'false-breakout']) {
        const gear = ui.locator(`[data-price-action="${kind}"] >button`); await gear.click();
        if (width === 320 && !landscape && kind === 'pin') await ui.screenshot({ path: '/tmp/price-action-mobile.png' });
        const bounds = await ui.locator('#pa-settings-' + kind).evaluate(e => {
          const box = e.getBoundingClientRect(), header = e.querySelector('.debug-heading').getBoundingClientRect(), fields = e.querySelector('.settings-fields').getBoundingClientRect(), close = e.querySelector('.debug-close').getBoundingClientRect();
          return { overflow: e.scrollWidth > e.clientWidth + 1, height: box.height, footer: header.top >= fields.bottom - 1, close: close.width >= 44 && close.height >= 44, touch: [...e.querySelectorAll('.pa-fields >label,.pin-geometry-control >label,.pin-geometry-control input[type=range]')].every(l => l.getBoundingClientRect().height >= 44) };
        });
        assert(!bounds.overflow); assert(bounds.height < viewport.height); assert(bounds.footer); assert(bounds.close); assert(bounds.touch);
        await ui.locator('#pa-settings-' + kind + ' .debug-close').click(); mobileChecks++;
      }
      await ui.locator('#indicators >.debug-heading .debug-close').click();
    }
    await ui.locator('#indicators-toggle').click(); await ui.locator('[data-price-action=inside] >button').click();
    await ui.locator('#pa-settings-inside [name=bullish]').fill('#123456');
    await ui.locator('#pa-settings-inside .method-open').click();
    const key = 'pricesketch.price-action.v1.inside';
    assert.equal(await ui.evaluate(k => JSON.parse(localStorage.getItem(k)).bullish, key), '#123456');
    await ui.reload(); await ui.waitForSelector('[data-price-action=inside]', { state: 'attached' });
    assert.equal(await ui.evaluate(k => JSON.parse(localStorage.getItem(k)).bullish, key), '#123456');
    console.log(JSON.stringify({ verification, results, mobileChecks, lazyWorkers: true, staleSwitch: true, boundedCalculationWindow: true, persistence: true, errors }));
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
