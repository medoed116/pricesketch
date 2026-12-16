const assert = require('node:assert/strict');
const { chromium, devices } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const prices = require('../tests/fixtures/smc-validation/idm-prices.json');

const testSymbol = process.env.IDM_TEST_SYMBOL || 'SBER';

async function check() {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ ...devices['iPhone 13'], defaultBrowserType: undefined });
    const url = process.env.IDM_APP_URL || 'http://localhost:4265/pricesketch/';
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    let revision = 0;
    await page.route('**/*', route => {
      const u = new URL(route.request().url());
      if (u.origin !== new URL(url).origin) return route.abort();
      const parts = u.pathname.match(/data\/market\/([^/]+)\/([^/]+)\/(0|tail)\.json$/);
      if (!parts) return route.continue();
      const [, symbol, frame] = parts;
      const source = [...prices];
      if (frame === '1m') source.push(symbol === testSymbol ? 19 : 14);
      source.push(20);
      const bars = source.map((v,i) => {
        const price = symbol === testSymbol ? 40-v : v;
        return { time: 1735725600 + i * 86400, open:price, high:symbol === testSymbol && i === prices.length ? 23.5 : price+(i===source.length-1 ? revision : 0),
          low:price, close:price, volume:1 };
      });
      if (symbol === testSymbol && frame === '1m') {
        // Интервал 30 секунд делает границу минутной свечи неизвестной.
        const last = bars.at(-1);
        bars.push({ ...last, time:last.time+30 }, { ...last, time:last.time+90 });
      }
      return route.fulfill({ json: { candles:bars, pages:1, dataVersion:3, minuteGridVersion:2,
        updatedAt:new Date(1760000000000+revision*1000).toISOString() } });
    });
    await page.addInitScript(() => {
      const log = window.idmProbe = { requests:[], levels:[], released:0, labels:[], layering:[], pivotRequests:0 };
      window.Worker = class extends Worker {
        postMessage(data,...rest) {
          if (data.adapter === 'pivots') log.pivotRequests++;
          if (data.parameters?.swingLeft) {
            this.idm = true;
            log.requests.push([data.input.symbol,data.input.timeframe]);
            this.addEventListener('message', e => log.levels.push(e.data.levels));
          }
          super.postMessage(data,...rest);
        }
        terminate() { if (this.idm) log.released++; super.terminate(); }
      };
      // Проверяем порядок слоёв: линия IDM → свечи → подпись на верхнем canvas.
      const drawing = {order:0, line:0, candle:0, candleZ:0};
      const stroke = CanvasRenderingContext2D.prototype.stroke;
      CanvasRenderingContext2D.prototype.stroke = function(...args) {
        if (this.getLineDash().join(',') === '1,3' && ['#36c8a5','#ef7083','#8b919c'].includes(this.strokeStyle)) {
          const state = drawing; state.line = ++state.order;
        }
        return stroke.apply(this,args);
      };
      const fillRect = CanvasRenderingContext2D.prototype.fillRect;
      CanvasRenderingContext2D.prototype.fillRect = function(...args) {
        if (['#36c8a5','#ef7083'].includes(this.fillStyle)) {
          const state = drawing; state.candle = ++state.order; state.candleZ = Number(this.canvas.style.zIndex);
        }
        return fillRect.apply(this,args);
      };
      const fillText = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function(text,...args) {
        if (text === 'IDM' || text === 'IDM sweep' || text === 'IDM run') {
          log.labels.push(text);
          const state = drawing;
          if (this.getLineDash().join(',') === '1,3') log.layering.push({...state, label:++state.order, labelZ:Number(this.canvas.style.zIndex)});
        }
        return fillText.call(this,text,...args);
      };
    });
    await page.goto(url);
    const row = page.locator('[data-smc="structural-idm"]'), toggle = row.locator('> label input');
    const menu = page.locator('#indicators-toggle'), close = page.locator('#indicators > header .debug-close');
    await row.waitFor({state:'attached'});
    await menu.click(); assert.equal(await toggle.isChecked(),false);
    await toggle.check();
    await page.locator('[data-smc="pivots"] > label input').check();
    await page.waitForFunction(() => document.querySelector('[data-smc="pivots"] output')?.textContent.includes('объектов'));
    await page.waitForFunction(() => window.idmProbe.levels[0]?.[0]?.endTime === null);
    await row.locator('> button').click();
    await page.getByLabel('Стиль линии').selectOption('dotted');
    await page.getByLabel('Исторические уровни').check();
    await page.locator('#idm-options').getByText('Применить',{exact:true}).click();
    await close.click();
    await page.waitForFunction(() => window.idmProbe.labels.includes('IDM'));
    const area = await page.locator('#chart').boundingBox();
    const x = area.x+area.width/2, y=area.y+area.height/2;
    await page.mouse.move(x,y); await page.mouse.wheel(0,-150);
    await page.mouse.down(); await page.mouse.move(x-50,y,{steps:10}); await page.mouse.up();
    const beforeTail = await page.evaluate(()=>window.idmProbe.pivotRequests);
    revision++;
    await page.locator('#market-refresh').evaluate(el=>el.click());
    await page.waitForFunction(count => window.idmProbe.pivotRequests > count, beforeTail);
    assert.equal(await page.evaluate(()=>window.idmProbe.requests.length),1);
    await page.locator('#timeframe-button').click(); await page.locator('[data-frame="1m"]').click();
    await page.waitForFunction(() => window.idmProbe.levels.at(-1)?.[0]?.endReasons.includes('run'));
    await page.waitForFunction(() => window.idmProbe.labels.some(t=>t.includes('run')));
    await page.locator('#ticker-button').click();
    await page.locator('.ticker-choice').filter({hasText:testSymbol}).click();
    await page.waitForFunction(() => window.idmProbe.levels.at(-1)?.[0]?.direction==='bearish');
    await page.waitForFunction(() => window.idmProbe.labels.includes('IDM sweep'));
    const state = await page.evaluate(()=>window.idmProbe);
    assert.deepEqual(state.requests,[['IRUS.P','1h'],['IRUS.P','1m'],[testSymbol,'1m']]);
    assert.equal(state.released,3);
    assert.ok(state.layering.length > 0);
    assert.ok(state.layering.every(s=>s.line > 0 && s.line < s.candle && s.candle < s.label && s.candleZ < s.labelZ),
      'Подписи должны рисоваться после свечей: ' + JSON.stringify(state.layering.filter(s=>!(s.line > 0 && s.line < s.candle && s.candle < s.label && s.candleZ < s.labelZ))));
    await page.reload(); await row.waitFor({state:'attached'}); await menu.click(); assert.equal(await toggle.isChecked(),true);
    await row.locator('> button').click();
    assert.equal(await page.getByLabel('Стиль линии').inputValue(),'dotted');
    await page.locator('#idm-options button.debug-close').click();
    await page.locator('#indicator-group-smc .calculation-depth summary').click();
    const popup = page.waitForEvent('popup');
    await page.locator('#indicator-group-smc .calculation-depth a').click();
    const diagnostics = await popup;
    await diagnostics.locator('summary').filter({hasText:'Structural IDM'}).click();
    const snapshot = JSON.parse(await diagnostics.locator('#idm-report').inputValue());
    assert.equal(snapshot.symbol,testSymbol);
    assert.equal(snapshot.timeframe,'1m');
    assert.equal(snapshot.error,null);
    assert.deepEqual([snapshot.settings.bullColor,snapshot.settings.bearColor,snapshot.settings.historyColor],
      ['#36c8a5','#ef7083','#8b919c']);
    assert.equal(snapshot.conflicts.length,1);
    assert.deepEqual(snapshot.segments.map(s=>[s.bars,s.historyOnly]),[[prices.length+1,true],[1,false]]);
    assert.equal(snapshot.window.closedBars,snapshot.window.totalClosed-1);
    assert.equal(snapshot.primary,null);
    assert.ok(snapshot.taken[0].endTime <= snapshot.segments[0].to);
    assert.equal(snapshot.taken[0].endReasons,'sweep');
    assert.deepEqual(snapshot.rendered.lines,[snapshot.taken[0].id]);
    assert.deepEqual(errors,[]);
    console.log('Chromium · iPhone 13 viewport · BOS/run, pan/zoom, открытый бар, стиль, TF, тикер, SMC, сохранение — OK');
  } finally { await browser.close(); }
}
check().catch(e=>{console.error(e);process.exitCode=1;});
