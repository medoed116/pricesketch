const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');

(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    await page.goto(process.env.IDM_APP_URL || 'http://127.0.0.1:4265/pricesketch/');
    const result = await page.evaluate(async () => {
      document.body.innerHTML = '<div id="indicator-group-smc"></div>';
      localStorage.setItem('pricesketch.smc.structural-idm.v1', JSON.stringify({ enabled: true, history: true }));
      const { mountIdm } = await import('/pricesketch/src/chart/idm-integration.ts');
      const { projectIdm } = await import('/pricesketch/src/trading-intelligence/smc/idm-chart-projection.ts');
      const prices = [10,11,12,16,13,10,8,10,14,18,15,13,10,13,16,20,17,15,18,16,18,17,21,14,20];
      const bars = prices.map((price, i) => ({ time: 1735725600 + i * 60, open: price, high: price, low: price, close: price, volume: 1 }));
      const calls = [], rendered = [];
      const chart = { timeScale: () => ({ timeToCoordinate: () => 10 }) };
      let primitive;
      const series = { attachPrimitive(p) { primitive = p; p.attached({requestUpdate() {}}); }, priceToCoordinate: () => 10 };
      const controller = mountIdm(chart, series);
      const update = data => controller.setData(data, 'TEST', '1m', .1, 1);
      const reply = (call, levels) => call.worker.onmessage({ data: { id: call.id, levels } });
      window.Worker = class {
        postMessage(data) { calls.push({ ...data, worker: this }); }
        terminate() {}
      };
      update(bars.slice(0, 24));
      calls[0].worker.onerror();
      const afterFailure = calls.length;
      update(bars.slice(0, 24));
      const levels1 = projectIdm(calls[1].input, calls[1].parameters);
      reply(calls[1], levels1);
      update(bars.slice(0, 25));
      const levels2 = projectIdm(calls[2].input, calls[2].parameters);
      reply(calls[2], levels2);
      const ctx = new Proxy({}, { get: (_, k) => (...args) => { if (k === 'fillText') rendered.push(args[0]); } });
      primitive.paneViews()[0].renderer().draw({ useMediaCoordinateSpace: f => f({ context: ctx, mediaSize: { width: 300, height: 300 } }) });
      const changed = bars.slice(0, 25); changed[24] = { ...changed[24], high: 21 };
      update(changed);
      return { afterFailure, calls: calls.length, first: levels1[0], second: levels2[0], rendered };
    });
    assert.equal(result.afterFailure, 1);
    assert.equal(result.calls, 3);
    assert.equal(result.first.endTime, null);
    assert.match(result.second.endReasons, /run/);
    assert.ok(result.rendered.some(label => label.includes('run')));
    console.log('Восстановление после ошибки, закрытая и открытая свечи — OK');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
