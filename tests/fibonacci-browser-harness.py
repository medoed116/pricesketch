import re
"""Real DOM and IndexedDB checks in disposable browser contexts; no live account or market data."""
import datetime
import json
import subprocess
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
BASE = "http://127.0.0.1:4177/pricesketch/"
URL = BASE + "tests/fibonacci-browser-harness.html"


# The isolated editor test is supplemented by a real application scenario.
TOOLS = ["fib-retracement", "fib-extension", "fib-channel", "fib-time-zones",
         "fib-fan", "fib-trend-time", "fib-circles", "fib-arcs"]
THREE = {"fib-extension", "fib-channel", "fib-trend-time"}
READ = """async () => {
  const db=await new Promise((resolve,reject)=>{
    const r=indexedDB.open('replicatw.drawings',1);
    r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
  });
  try {
    if(!db.objectStoreNames.contains('by-ticker')) return null;
    return await new Promise((resolve,reject)=>{
      const g=db.transaction('by-ticker','readonly').objectStore('by-ticker').get('GLDRUBF');
      g.onsuccess=()=>resolve(g.result||null);g.onerror=()=>reject(g.error);
    });
  } finally {db.close();}
}"""


def chart_smoke(browser, alerts=False):
    context = browser.new_context(viewport={"width": 390, "height": 844},
                                  is_mobile=True, has_touch=True, service_workers="block")
    try:
        page = context.new_page()
        page.on("pageerror", lambda error: print("chart pageerror:", error, flush=True))
        context.add_init_script("""(() => {
          if(sessionStorage.getItem('fib-chart-seeded')) return;
          sessionStorage.setItem('fib-chart-seeded','1');
          localStorage.setItem('replicatw.market.preferences',
            JSON.stringify({ticker:'GLDRUBF',timeframe:'1h',favorites:['GLDRUBF']}));
          localStorage.setItem('replicatw.drawings.magnet','off');
        })()""")
        now = int(time.time() // 3600 * 3600)
        candles = [{"time": now - (119-i)*3600, "open": 1000+i*0.1,
                    "high": 1001+i*0.1, "low": 999+i*0.1,
                    "close": 1000+i*0.1, "volume": 100} for i in range(120)]
        market = {"dataVersion": 5, "updatedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
                  "pages": 1, "lastMinute": now, "candles": candles}

        auxiliary_revision = False
        def feed(route):
            parts = route.request.url.split("/data/market/")[1].split("/")
            frame = parts[1]
            data = dict(market)
            if frame in {"5m", "15m", "30m"}:
                data["minuteGridVersion"] = 2
            if parts[0] == "SBER" and frame == "5m":
                data["pages"] = 2
                data["candles"] = [{**c, "time": now-(119-i)*300} for i,c in enumerate(candles)]
                if parts[2].startswith("1.json"):
                    data["candles"] = [{**c, "time": now-(239-i)*300} for i,c in enumerate(candles)]
                if auxiliary_revision:
                    data["updatedAt"] = (datetime.datetime.fromisoformat(market["updatedAt"])+datetime.timedelta(minutes=1)).isoformat()
                    if "/tail.json" in route.request.url:
                        data["candles"] = [data["candles"][-1], {**data["candles"][-1], "time": now+300}]
                    elif parts[2].startswith("0.json"):
                        data["candles"].append({**data["candles"][-1], "time": now+300})
            elif "/tail.json" in route.request.url:
                data["candles"] = candles[-1:]
            route.fulfill(status=200, content_type="application/json", body=json.dumps(data))

        reports = []
        def report(route):
            reports.append(route.request.url)
            route.fulfill(status=200, content_type="application/json", body=json.dumps({
                "builtAt": market["updatedAt"], "skipped": [], "stale": []}))
        page.route("**/data/data-report.json", report)
        context.route("**/data/market/manifest.json", lambda route: route.fulfill(
            status=200, content_type="application/json", body=json.dumps({"dataVersion": market["dataVersion"]})))
        context.route("**/data/market/*/*/0.json", feed)
        context.route("**/data/market/*/*/tail.json", feed)
        context.route("**/data/market/*/*/1.json", feed)

        def ready():
            page.wait_for_function("document.querySelector('#current-ticker')?.textContent === 'GLDRUBF'")
            try:
                page.wait_for_function("""() => {
                  const p=document.querySelector('#market-price')?.textContent?.trim();
                  return !!p&&p!=='—';
                }""")
            except Exception:
                print("market readiness:", page.evaluate("""() => Object.fromEntries(
                  ['current-ticker','current-timeframe','market-price','market-status'].map(
                    id=>[id,document.getElementById(id)?.textContent]))"""), flush=True)
                raise
            expect(page.locator("#drawing-toggle")).to_be_enabled(timeout=15000)

        def wait_document(expression, arg=None):
            page.wait_for_function("(async arg => {const doc=await ("+READ+")();return "+expression+";})",
                                   arg=arg, timeout=15000)

        page.goto(BASE, wait_until="domcontentloaded")
        ready()
        if alerts:
            page.locator("#drawing-toggle").click()
            page.locator("#drawing-groups").get_by_role("button", name="Ганн и Фибоначчи", exact=True).click()
            page.locator('#drawing-tool-list [data-tool="fib-channel"]').click()
            if browser.browser_type.name == "chromium":
                # При открытии панели меняется высота графика. Берём позиции трёх
                # реально нарисованных опор, а не пиксели до изменения масштаба.
                page.evaluate("""() => {
                  const proto = CanvasRenderingContext2D.prototype;
                  const moveTo = proto.moveTo, lineTo = proto.lineTo;
                  window.handles = [];
                  const commands = new WeakMap();
                  proto.moveTo = function(x,y) {
                    const previous = commands.get(this) || [];
                    // Preserve the horizontal segment before the vertical move.
                    commands.set(this, [...previous.slice(-3), {kind:'move',x,y}]);
                    return moveTo.call(this,x,y);
                  };
                  proto.lineTo = function(x,y) {
                    const previous = commands.get(this) || [];
                    const next = [...previous.slice(-3), {kind:'line',x,y}];
                    commands.set(this,next);
                    if (next.length===4 && this.canvas.closest('#chart')) {
                      const [a,b,c,d] = next;
                      // Selected drawing handles are now unfilled 12px crosshairs.
                      if (a.kind==='move' && b.kind==='line' &&
                          c.kind==='move' && d.kind==='line' &&
                          b.x-a.x===12 && b.y===a.y &&
                          c.x===a.x+6 && c.y===a.y-6 &&
                          d.x===c.x && d.y-c.y===12) {
                        const box = this.canvas.getBoundingClientRect();
                        window.handles.push({x:box.left+c.x, y:box.top+a.y});
                        if (window.handles.length>3) window.handles.shift();
                      }
                    }
                    return lineTo.call(this,x,y);
                  };
                  window.restoreArc = () => { proto.moveTo=moveTo; proto.lineTo=lineTo; };
                }""")
            box = page.locator("#chart").bounding_box()
            for x,y in [(0.30,0.45),(0.58,0.35),(0.47,0.60)]:
                page.mouse.click(box["x"]+box["width"]*x, box["y"]+box["height"]*y)
            wait_document("doc?.lines?.[0]?.type==='fib-channel'")
            if browser.browser_type.name == "chromium":
                # Настоящее сенсорное перетаскивание через Chromium DevTools.
                cdp = context.new_cdp_session(page)
                lens = page.locator("canvas.drawing-lens")
                def touch(kind, point=None):
                    cdp.send("Input.dispatchTouchEvent", {"type":kind, "touchPoints":[point] if point else []})
                def first_handle():
                    page.wait_for_function("() => window.handles.length===3")
                    return page.evaluate("""async () => {
                      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
                      return window.handles[0];
                    }""")
                start = first_handle()
                print("Touch target",start,flush=True)
                touch("touchStart",start)
                touch("touchEnd")
                page.wait_for_timeout(380)
                expect(lens).to_have_count(0)
                start = first_handle()
                touch("touchStart",start)
                expect(lens).to_be_visible()
                bounds = lens.bounding_box()
                assert bounds["y"]+bounds["height"] < start["y"] or bounds["y"] > start["y"]
                assert lens.evaluate("el=>getComputedStyle(el).pointerEvents==='none'")
                before = lens.evaluate("el=>el.toDataURL()")
                touch("touchMove",{"x":start["x"]+18, "y":start["y"]+36})
                page.wait_for_function("before=>document.querySelector('.drawing-lens')?.toDataURL()!==before",arg=before)
                touch("touchEnd")
                expect(lens).to_have_count(0)
                wait_document("doc?.undo?.length>=2")
                touch("touchStart",first_handle())
                expect(lens).to_be_visible()
                touch("touchCancel")
                expect(lens).to_have_count(0)
                page.evaluate("window.restoreArc()")
                print("PASS touch lens, motion, release and cancellation",flush=True)
            page.locator("#drawing-quick button").click()
            page.locator("#template-name").fill("Канал 1")
            page.locator("#drawing-template [data-named-save]").click()
            expect(page.locator("#template-list")).to_have_value("Канал 1")
            page.locator("#drawing-template [data-named-load]").click()
            page.locator("#drawing-alert").click()
            page.locator("#alert-level").select_option("0.618")
            page.locator("#alert-enable").click()
            wait_document("doc?.lines?.[0]?.alert?.ratio===0.618 && doc.lines[0].alert.repeat")
            page.reload(wait_until="domcontentloaded")
            ready()
            page.locator("#alerts-toggle").click()
            page.locator("#alert-list .alert-row").click()
            expect(page.locator("#drawing-alert")).to_contain_text("✓")
            # Имитируем две пропущенные минуты и повторную загрузку того же снимка.
            page.evaluate("""async now => {
              const db=await new Promise(resolve=>{const r=indexedDB.open('replicatw.drawings',1);r.onsuccess=()=>resolve(r.result)});
              const tx=db.transaction('by-ticker','readwrite'),store=tx.objectStore('by-ticker');
              const req=store.get('GLDRUBF');
              req.onsuccess=()=>{
                const doc=req.result;
                doc.lines=[{...doc.lines[0],type:'horizontal-line',points:[{time:now,price:1011}],
                  alert:{activation:'missed',enabled:true,repeat:true,since:now,afterMinute:now,frame:'1h'}}];
                store.put(doc,'GLDRUBF');
              };
              await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=reject});
              db.close();
            }""",now)
            context.route("**/data/market/GLDRUBF/1m/*.json", lambda route: route.fulfill(
                status=200,content_type="application/json",body=json.dumps({**market,
                "candles":[{**candles[-1],"time":now+offset} for offset in [0,60,120]]})))
            page.reload(wait_until="domcontentloaded")
            ready()
            expect(page.locator("#alert-notice-message > span")).to_have_count(2)
            page.reload(wait_until="domcontentloaded")
            ready()
            page.locator("#alerts-toggle").click()
            page.locator("#alert-tabs button").last.click()
            expect(page.locator("#alert-list .alert-row")).to_have_count(2)
            page.locator("#alert-list .alert-row").first.click()
            expect(page.locator("#drawing-alert")).to_contain_text("✓")
            expect(page.locator("#alert-notice")).not_to_be_visible()
            print("PASS named template, Fibonacci alert, missed minutes, deduplication and focus",flush=True)
            page.reload(wait_until="domcontentloaded")
            ready()
            page.locator("#ticker-button").click()
            for query in ["нефть","Brent","BR-3.27","BRH7"]:
                page.locator("#ticker-query").fill(query)
                expect(page.locator('li[data-ticker="BRH7"]')).to_contain_text("BR-3.27")
            page.locator('li[data-ticker="BRH7"] .ticker-choice').click()
            expect(page.locator("#current-ticker")).to_have_text("BRH7")
            expect(page.locator(".chart-expiration").first).to_contain_text("01.03.2027")
            print("PASS Brent search and selection",flush=True)
            return
        # Retired Gorynych must not mount controls in the chart or indicators menu.
        assert page.locator('.gorynych-indicator-controls').count() == 0
        # EMA is one toggle with four plotted periods; the old SMA and separate EMA toggles are gone.
        assert page.locator('#indicators .indicator-row[data-kind="EMA"]').count() == 1
        for removed in ('SMA', 'EMA20', 'EMA50', 'EMA100', 'EMA200'):
            assert page.locator(f'#indicators .indicator-row[data-kind="{removed}"]').count() == 0
        page.locator("#indicators-toggle").click()
        trend = page.locator('#indicators details.indicator-group[aria-label="Трендовые"]')
        if trend.get_attribute("open") is None:
            trend.locator(":scope > summary").click()
        ema_toggle = trend.locator('.indicator-row[data-kind="EMA"] input[type="checkbox"]')
        ema_toggle.check()
        assert page.evaluate("""() => JSON.parse(localStorage.getItem('pricesketch.indicators.enabled.v1')).EMA.enabled""")
        page.locator("#indicators > header .debug-close").click()
        page.reload(wait_until="domcontentloaded")
        ready()
        page.locator("#indicators-toggle").click()
        trend = page.locator('#indicators details.indicator-group[aria-label="Трендовые"]')
        expect(trend).to_have_attribute("open", "")
        expect(trend.locator('.indicator-row[data-kind="EMA"] input[type="checkbox"]')).to_be_checked()
        page.locator("#indicators > header .debug-close").click()
        print("PASS EMA bundle persistence and removed duplicates", flush=True)
        # The existing About disclosure retains all three attribution/license links.
        assert not reports, "Скрытый отчёт не должен загружаться при запуске"
        page.locator("#about-toggle").click()
        expect(page.locator("#data-report-status")).to_contain_text("пропущено свечей: 0")
        assert len(reports) == 1
        about = page.locator("#about-dialog")
        expect(about).to_be_visible()
        # Rare actions are grouped, collapsed initially, and individually reachable.
        service = about.locator("#about-service-tools")
        service_summary = service.locator("summary")
        expect(service_summary).to_have_text("Служебные инструменты")
        buttons = ("clear-candle-cache", "backup-export", "backup-import",
                   "moex-check-button", "debug-toggle")
        for button in buttons:
            expect(service.locator("#" + button)).not_to_be_visible()
        service_summary.click()
        for button in buttons:
            control = service.locator("#" + button)
            expect(control).to_be_visible()
            rect = control.bounding_box()
            assert rect and rect["height"] >= 43, button
        assert service.evaluate("el => el.scrollWidth <= el.clientWidth + 1")
        service.locator("#debug-toggle").click()
        debug = page.locator("#debug-panel")
        expect(debug).to_be_visible()
        debug.locator(".debug-close").click()
        expect(debug).not_to_be_visible()
        expect(about).to_be_visible()
        service_summary.click()
        for button in buttons:
            expect(service.locator("#" + button)).not_to_be_visible()
        disclosure = about.locator("#about-source-license")
        summary = disclosure.locator("summary")
        expect(summary).to_have_text("Источник данных и лицензия TradingView")
        expect(disclosure).not_to_have_attribute("open", "")
        expect(disclosure.get_by_text("TradingView Lightweight Charts™", exact=False)).not_to_be_visible()
        summary.click()
        expect(disclosure).to_have_attribute("open", "")
        expect(disclosure.get_by_text("TradingView Lightweight Charts™", exact=False)).to_be_visible()
        for label, href in (
            ("www.tradingview.com", "https://www.tradingview.com/"),
            ("Apache License 2.0", "./licenses/lightweight-charts-LICENSE.txt"),
            ("NOTICE", "./licenses/lightweight-charts-NOTICE.txt"),
        ):
            link = disclosure.get_by_role("link", name=label, exact=True)
            expect(link).to_be_visible()
            expect(link).to_have_attribute("href", href)
        summary.click()
        expect(disclosure.get_by_text("TradingView Lightweight Charts™", exact=False)).not_to_be_visible()
        about.locator(".debug-close").click()
        expect(about).not_to_be_visible()
        print("PASS About source and license disclosure", flush=True)
        # Both right-hand controls remain separately tappable and the title centered.
        for width in (320, 390, 430):
            page.set_viewport_size({"width": width, "height": 844})
            page.locator("#drawing-toggle").click()
            picker = page.locator("#drawing-picker")
            expect(picker).to_be_visible()
            layout = picker.evaluate("""dialog => {
              const rect = el => {
                const r = el.getBoundingClientRect();
                return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,
                        width:r.width,height:r.height,cx:r.x+r.width/2,cy:r.y+r.height/2};
              };
              const strip=dialog.querySelector('.debug-heading');
              const edit=dialog.querySelector('#drawing-edit-mode');
              const close=strip.querySelector('.debug-close');
              const title=strip.querySelector('h2');
              const hit=el=>{const r=rect(el);return el.contains(document.elementFromPoint(r.cx,r.cy));};
              return {strip:rect(strip),edit:rect(edit),close:rect(close),
                      title:rect(title),editHit:hit(edit),closeHit:hit(close)};
            }""")
            strip, edit, close, title = (layout[key] for key in ("strip", "edit", "close", "title"))
            assert abs(strip["height"]-43)<1, layout
            assert abs(edit["width"]-34)<1 and abs(close["width"]-34)<1, layout
            assert abs(edit["height"]-34)<1 and abs(close["height"]-34)<1, layout
            assert abs(close["left"]-edit["right"]-4)<1, layout
            assert abs(edit["cy"]-close["cy"])<1, layout
            assert abs(title["cx"]-strip["cx"])<1 and title["right"]<=edit["left"], layout
            assert title["top"]>=strip["top"] and title["bottom"]<=strip["bottom"], layout
            assert layout["editHit"] and layout["closeHit"], layout
            picker.locator(".debug-close").click()
            expect(picker).not_to_be_visible()
        page.set_viewport_size({"width": 390, "height": 844})
        print("PASS drawing picker right edit/close layout at 320, 390, 430 px", flush=True)
        for i, tool in enumerate(TOOLS):
            page.locator("#drawing-toggle").click()
            page.locator("#drawing-groups").get_by_role("button", name="Ганн и Фибоначчи", exact=True).click()
            cards = page.locator("#drawing-tool-list [data-tool]")
            assert cards.evaluate_all("els=>els.map(el=>el.dataset.tool)") == TOOLS
            page.locator(f'#drawing-tool-list [data-tool="{tool}"]').click()
            box = page.locator("#chart").bounding_box()
            assert box, "chart not visible"
            for x,y in [(0.30,0.45),(0.58,0.35)] + ([(0.47,0.60)] if tool in THREE else []):
                page.mouse.click(box["x"]+box["width"]*x, box["y"]+box["height"]*y)
            wait_document("doc?.lines?.length===arg[0]&&doc.lines.at(-1)?.type===arg[1]", [i+1,tool])
            record = page.evaluate(READ)["lines"][-1]
            assert len(record["points"]) == (3 if tool in THREE else 2)
            if tool == "fib-retracement":
                page.locator("#drawing-menu").click()
                panel = page.locator("#drawing-presets")
                page.locator("#drawing-levels").fill("0\n0.5\n1")
                panel.get_by_role("button",name="Сохранить как…").click()
                panel.locator("[data-name]").fill("Мои три уровня")
                panel.locator("[data-named-save]").click()
                expect(panel.locator("[role=status]")).to_contain_text("Шаблон сохранён")
                page.locator("#drawing-levels-default").click()
                panel.get_by_role("button",name="Выбрать шаблон").click()
                expect(panel.locator("select")).to_have_value("Мои три уровня")
                panel.locator("[data-named-load]").click()
                wait_document("JSON.stringify(doc?.lines[0].levels)==='[0,0.5,1]'")
                assert page.evaluate(READ)["lines"][0]["points"] == record["points"]
                page.locator("#drawing-close").click()
                print("PASS retracement template from pending levels and unchanged anchors",flush=True)
        # Verify the normal chart settings dialog writes to the selected drawing.
        page.locator("#drawing-menu").click()
        expect(page.locator("#drawing-style")).to_be_visible()
        page.locator("#drawing-levels").fill("0.5\\n1\\n1.618")
        page.locator("#drawing-levels-save").click()
        wait_document("JSON.stringify(doc?.lines?.at(-1)?.levels)===JSON.stringify([0.5,1,1.618])")
        page.locator("#drawing-close").click()
        snapshot = page.evaluate(READ)
        page.locator("#drawing-undo").click()
        wait_document("doc?.lines?.at(-1)?.levels===undefined")
        page.locator("#drawing-redo").click()
        wait_document("JSON.stringify(doc?.lines?.at(-1)?.levels)===JSON.stringify([0.5,1,1.618])")
        page.reload(wait_until="domcontentloaded")
        ready()
        wait_document("doc?.lines?.length===8")
        assert page.evaluate(READ) == snapshot, "drawing document changed on reload"
        print("PASS application chart: eight catalog tools, anchor placement, levels, undo/redo, reload", flush=True)
        # New split-screen shell: original application chart is kept alive.
        def choose_layout(layout):
            page.locator("#workspace-layout-button").click()
            page.locator(f'#workspace-layout-options button[data-layout="{layout}"]').click()
            expect(page.locator("#chart-workspace")).to_have_attribute("data-layout", layout)

        def pane_ready(pane, ticker, frame):
            element = page.locator(f'.workspace-pane[data-pane="{pane}"]')
            expect(element).to_have_attribute("data-phase", "ready", timeout=15000)
            expect(element).to_have_attribute("data-ticker", ticker)
            expect(element).to_have_attribute("data-timeframe", frame)
            assert element.locator("canvas").count() > 0
            return element

        expect(page.locator("#workspace-layout-button")).to_be_enabled()
        choose_layout("three-top")
        b = pane_ready("b", "GLDRUBF", "1h")
        pane_ready("c", "GLDRUBF", "1h")

        def check_split_geometry():
            geometry = page.locator("#chart-workspace").evaluate("""host => {
              const bounds=host.getBoundingClientRect();
              const cells=[...host.children];
              const rects=cells.map(el=>el.getBoundingClientRect());
              const within=(r,b)=>r.left>=b.left-1&&r.right<=b.right+1&&r.top>=b.top-1&&r.bottom<=b.bottom+1;
              const disjoint=(a,b)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)<=1 ||
                Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)<=1;
              const buttons=[...host.querySelectorAll('.workspace-pane-head button')];
              const hit=el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));};
              const expectedAreas={'two-rows':'"a" "b"','two-columns':'"a b"','three-rows':'"a" "b" "c"','three-columns':'"a b c"','three-top':'"a a" "b c"','three-left':'"a b" "a c"'};
              const computed=getComputedStyle(host).gridTemplateAreas;
              return {ok:computed===expectedAreas[host.dataset.layout]&&bounds.width>0&&bounds.height>0&&rects.every(r=>r.width>0&&r.height>0&&within(r,bounds))&&
                rects.every((r,i)=>rects.slice(i+1).every(other=>disjoint(r,other)))&&
                within(host.querySelector('#chart').getBoundingClientRect(),rects[0])&&buttons.every(hit),
                layout:host.dataset.layout,areas:computed,bounds:bounds.toJSON(),rects:rects.map(r=>r.toJSON()),hits:buttons.map(hit)};
            }""")
            assert geometry["ok"], geometry

        check_split_geometry()
        b.locator(".workspace-pane-settings").click()
        page.locator("#workspace-pane-ticker").select_option("SBER")
        page.locator("#workspace-pane-timeframe").select_option("5m")
        page.locator("#workspace-pane-mode").select_option("line")
        page.locator("#workspace-pane-form button[type=submit]").click()
        b = pane_ready("b", "SBER", "5m")
        expect(b).to_have_attribute("data-mode", "line")
        pane_ready("c", "GLDRUBF", "1h")
        expect(page.locator("#current-ticker")).to_have_text("GLDRUBF")
        expect(page.locator("#current-timeframe")).to_have_text("1h")
        # A/B/C use one bottom toolbar, routed by explicit active slot.
        host = page.locator("#chart-workspace")
        expect(host).to_have_attribute("data-active", "b")
        expect(page.locator("#workspace-active-ticker")).to_have_text("B · SBER")
        expect(page.locator("#workspace-active-timeframe")).to_have_text("5m")
        expect(page.locator("#workspace-primary-controls")).not_to_be_visible()
        for control in ("drawing-toggle", "indicators-toggle", "alerts-toggle", "chart-type-button"):
            expect(page.locator("#" + control)).not_to_be_visible()
        page.locator("#indicators-toggle").evaluate("el => el.click()")
        expect(page.locator("#indicators")).not_to_be_visible()
        page.locator("#workspace-active-timeframe").click()
        expect(page.locator("#workspace-pane-title")).to_have_text("График B")
        page.locator("#workspace-pane-timeframe").select_option("3h")
        with page.expect_request(lambda req: "/data/market/SBER/3h/0.json" in req.url):
            page.locator("#workspace-pane-form button[type=submit]").click()
        b = pane_ready("b", "SBER", "3h")
        expect(page.locator("#workspace-active-timeframe")).to_have_text("3h")
        expect(page.locator("#current-timeframe")).to_have_text("1h")
        page.locator("#workspace-active-timeframe").click()
        page.locator("#workspace-pane-timeframe").select_option("5m")
        page.locator("#workspace-pane-form button[type=submit]").click()
        b = pane_ready("b", "SBER", "5m")
        page.locator("#workspace-active-type").click()
        page.locator("#workspace-pane-mode").select_option("bars")
        page.locator("#workspace-pane-form button[type=submit]").click()
        expect(b).to_have_attribute("data-mode", "bars")
        page.locator("#workspace-active-type").click()
        page.locator("#workspace-pane-mode").select_option("line")
        page.locator("#workspace-pane-form button[type=submit]").click()
        expect(b).to_have_attribute("data-mode", "line")
        page.locator(".workspace-pane[data-pane=c] .workspace-pane-chart").click()
        expect(host).to_have_attribute("data-active", "c")
        expect(page.locator("#workspace-active-ticker")).to_have_text("C · GLDRUBF")
        page.locator("#workspace-active-ticker").click()
        expect(page.locator("#workspace-pane-title")).to_have_text("График C")
        page.locator("#workspace-pane-dialog .debug-close").click()
        # One picker for A/B/C: search, hold-to-favorite and routing on C.
        page.locator('#workspace-aux-drawing').click()
        picker = page.locator('#drawing-picker')
        expect(picker).to_be_visible()
        page.locator('#drawing-search').fill('линия тренда')
        tile = page.locator('#drawing-tool-list [data-tool="trend-line"]')
        # Use the actual catalog label, independent of translation word order.
        if not tile.count():
            page.locator('#drawing-search').fill('тренд')
        expect(tile).to_be_visible()
        tile.hover()
        page.mouse.down()
        page.wait_for_timeout(650)
        page.mouse.up()
        expect(picker).to_be_visible()
        expect(tile).to_have_attribute('data-star', '')
        page.locator('#drawing-groups').get_by_role('button', name='Избранное', exact=True).click()
        expect(tile).to_be_visible()
        tile.tap()
        expect(page.locator('#workspace-active-notice')).to_contain_text('Коснитесь начала линии')
        expect(page.locator('.workspace-pane[data-pane=c] .workspace-pane-chart')).to_have_class('workspace-pane-chart workspace-drawing-placement')
        page.locator('#workspace-aux-drawing').click()
        assert page.evaluate(READ) == snapshot
        page.locator("#workspace-primary-head button").click()
        expect(host).to_have_attribute("data-active", "a")
        page.locator('#drawing-toggle').click()
        expect(picker).to_be_visible()
        expect(tile).to_have_attribute('data-star', '')
        picker.locator('.debug-close').click()
        expect(page.locator("#workspace-primary-controls #timeframe-button")).to_be_visible()
        expect(page.locator("#indicators-toggle")).to_be_visible()
        for frame in ("3h", "1h"):
            page.locator("#timeframe-button").click()
            with page.expect_request(lambda req: f"/data/market/GLDRUBF/{frame}/0.json" in req.url):
                page.locator(f'#timeframes button[data-frame="{frame}"]').click()
            expect(page.locator("#current-timeframe")).to_have_text(frame)
            expect(page.locator("#workspace-primary-head button")).to_have_text("A · GLDRUBF · " + frame)
            pane_ready("b", "SBER", "5m")
            pane_ready("c", "GLDRUBF", "1h")
            expect(b.locator(".workspace-pane-settings")).to_have_text("B · SBER · 5m")
        choose_layout("two-rows")
        b = pane_ready("b", "SBER", "5m")
        expect(b).to_have_attribute("data-bars", "120")
        canvas = b.locator(".workspace-pane-chart")
        canvas.click()
        def catalog_tool(tool):
            page.locator('#drawing-search').fill('')
            for tab in page.locator('#drawing-groups button').all():
                tab.click()
                item = page.locator(f'#drawing-tool-list button[data-tool="{tool}"]')
                if item.count():
                    item.click()
                    return
            raise AssertionError('Инструмент отсутствует в общем каталоге: '+tool)
        expect(page.locator("#workspace-aux-drawing")).to_be_visible()
        page.locator("#workspace-aux-drawing").click()
        catalog_tool('trend-line')
        expect(page.locator("#workspace-active-notice")).to_contain_text("Коснитесь начала линии")
        expect(canvas).to_have_class("workspace-pane-chart workspace-drawing-placement")
        bounds = canvas.bounding_box()
        assert bounds
        canvas.tap(position={"x":bounds["width"]*0.25,"y":bounds["height"]*0.40})
        expect(page.locator("#workspace-active-notice")).to_contain_text("Коснитесь конца линии")
        bounds = canvas.bounding_box()
        assert bounds
        canvas.tap(position={"x":bounds["width"]*0.55,"y":bounds["height"]*0.60})
        expect(page.locator("#workspace-active-notice")).to_contain_text("Рисунок сохранён", timeout=10000)
        expect(canvas).to_have_class("workspace-pane-chart")
        saved_b = page.evaluate(READ.replace("'GLDRUBF'", "'SBER'"))
        assert len(saved_b["lines"]) == 1 and saved_b["lines"][0]["type"] == "trend-line"
        assert saved_b["lines"][0]["points"][0] != saved_b["lines"][0]["points"][1]
        assert len(saved_b["undo"]) == 1
        assert page.evaluate(READ) == snapshot
        # Switching active panes cancels an unfinished placement.
        page.locator("#workspace-aux-drawing").click()
        catalog_tool('rectangle')
        canvas.click(position={"x":bounds["width"]*0.25,"y":bounds["height"]*0.40})
        expect(page.locator("#workspace-active-notice")).to_contain_text("Коснитесь противоположного угла")
        page.locator("#workspace-primary-head button").click()
        expect(canvas).to_have_class("workspace-pane-chart")
        canvas.click(position={"x":bounds["width"]*0.55,"y":bounds["height"]*0.60})
        assert page.evaluate(READ.replace("'GLDRUBF'", "'SBER'")) == saved_b
        print("PASS auxiliary drawing creation uses primary owner, shared undo and cancel", flush=True)
        # Select the midpoint of the existing trend line and drag it.
        page.locator("#workspace-aux-drawing").click()
        edit = page.locator('#drawing-edit-mode').bounding_box()
        assert edit
        page.touchscreen.tap(edit['x'] + edit['width']/2, edit['y'] + edit['height']/2)
        expect(page.locator('#drawing-picker')).not_to_be_visible()
        expect(page.locator("#workspace-active-notice")).to_contain_text("Выберите рисунок")
        assert page.evaluate(READ) == snapshot
        bounds=canvas.bounding_box()
        assert bounds
        x=bounds["x"]+bounds["width"]*0.40
        y=bounds["y"]+bounds["height"]*0.50
        page.mouse.move(x,y)
        page.mouse.down()
        page.mouse.move(x+15,y+10,steps=8)
        page.mouse.up()
        expect(page.locator("#workspace-active-notice")).to_contain_text("Изменение сохранено", timeout=10000)
        moved_b=page.evaluate(READ.replace("'GLDRUBF'", "'SBER'"))
        assert moved_b["lines"][0]["id"] == saved_b["lines"][0]["id"]
        assert moved_b["lines"][0]["points"] != saved_b["lines"][0]["points"]
        for action, expected in (("undo",saved_b["lines"]),("redo",moved_b["lines"])):
            page.locator("#workspace-aux-drawing").click()
            page.locator(f'#workspace-{action}').click()
            expect(page.locator("#workspace-active-notice")).to_contain_text("Изменение сохранено")
            assert page.evaluate(READ.replace("'GLDRUBF'", "'SBER'"))["lines"] == expected
        page.locator("#workspace-aux-drawing").click()
        page.locator('#drawing-edit-mode').click()
        expect(page.locator('#drawing-picker')).not_to_be_visible()
        expect(page.locator('#workspace-active-notice')).to_contain_text('Выберите рисунок')
        bounds=canvas.bounding_box()
        canvas.click(position={"x":bounds["width"]*0.40+15,"y":bounds["height"]*0.50+10})
        expect(page.locator("#workspace-delete-drawing")).to_be_enabled()
        page.locator("#workspace-delete-drawing").click()
        expect(page.locator("#workspace-active-notice")).to_contain_text("Изменение сохранено")
        assert page.evaluate(READ.replace("'GLDRUBF'", "'SBER'"))["lines"] == []
        assert page.evaluate(READ) == snapshot
        print("PASS auxiliary drawing move, delete, undo/redo and primary isolation", flush=True)
        # The same fixed-anchor path handles the complex tool families.
        for tool, positions in (
            ("fib-extension",[(.18,.65),(.36,.32),(.54,.52)]),
            ("channel",[(.18,.65),(.36,.42),(.54,.27)]),
            ("elliott-correction",[(.16,.35),(.30,.67),(.44,.43),(.60,.72)]),
        ):
            page.locator("#workspace-aux-drawing").click()
            catalog_tool(tool)
            for px,py in positions:
                bounds=canvas.bounding_box()
                assert bounds
                canvas.tap(position={"x":bounds["width"]*px,"y":bounds["height"]*py})
            expect(page.locator("#workspace-active-notice")).to_contain_text("Рисунок сохранён")
            document_b=page.evaluate(READ.replace("'GLDRUBF'", "'SBER'"))
            assert len(document_b["lines"]) == 1
            assert document_b["lines"][0]["type"] == tool
            assert len(document_b["lines"][0]["points"]) == len(positions)
            page.locator("#workspace-aux-drawing").click()
            page.locator('#workspace-undo').click()
            expect(page.locator("#workspace-active-notice")).to_contain_text("Изменение сохранено")
            assert page.evaluate(READ.replace("'GLDRUBF'", "'SBER'"))["lines"] == []
        assert page.evaluate(READ) == snapshot
        print("PASS auxiliary Fibonacci, channel, Elliott creation and undo", flush=True)
        def choose_aux(tool):
            page.locator("#workspace-aux-drawing").click()
            catalog_tool(tool)
        def tap_aux(px, py):
            bounds = canvas.bounding_box()
            assert bounds
            canvas.tap(position={"x":bounds["width"]*px,"y":bounds["height"]*py})
        def read_aux():
            return page.evaluate(READ.replace("'GLDRUBF'", "'SBER'"))["lines"]
        def undo_aux():
            page.locator("#workspace-aux-drawing").click()
            page.locator('#workspace-undo').click()
            expect(page.locator("#workspace-active-notice")).to_contain_text("Изменение сохранено")
            assert read_aux() == []
        # All three remaining drawing-only tools must not open actual positions.
        for kind,anchors in (("info-line",((.25,.45),(.55,.55))),
                             ("long-position",((.25,.45),(.55,.25),(.55,.68))),
                             ("short-position",((.25,.45),(.55,.68),(.55,.25)))):
            choose_aux(kind)
            for px,py in anchors:
                tap_aux(px,py)
            expect(page.locator("#workspace-active-notice")).to_contain_text("Рисунок сохранён")
            assert len(read_aux())==1 and read_aux()[0]["type"]==kind
            assert not read_aux()[0].get("positionLink")
            undo_aux()
        assert not page.evaluate("JSON.parse(localStorage.getItem('pricesketch.open-positions.v1')||'{\"data\":[]}').data.length")
        print("PASS all 46 drawing tools including unlinked risk and data drawings",flush=True)
        choose_aux("path")
        for px,py in ((.20,.32),(.32,.65),(.47,.40),(.60,.60)):
            tap_aux(px,py)
        assert read_aux() == []
        page.locator("#workspace-finish-edit").click()
        expect(page.locator("#workspace-active-notice")).to_contain_text("Рисунок сохранён")
        assert len(read_aux()) == 1 and read_aux()[0]["type"] == "path"
        assert len(read_aux()[0]["points"]) == 4
        undo_aux()
        choose_aux("brush")
        box=canvas.bounding_box()
        assert box
        page.mouse.move(box["x"]+box["width"]*.2,box["y"]+box["height"]*.4)
        page.mouse.down()
        page.mouse.move(box["x"]+box["width"]*.35,box["y"]+box["height"]*.6,steps=8)
        page.mouse.move(box["x"]+box["width"]*.55,box["y"]+box["height"]*.35,steps=8)
        page.mouse.up()
        expect(page.locator("#workspace-active-notice")).to_contain_text("Рисунок сохранён")
        assert len(read_aux()) == 1 and read_aux()[0]["type"] == "brush"
        assert len(read_aux()[0]["points"]) > 2
        undo_aux()
        choose_aux("text-note")
        tap_aux(.35,.45)
        expect(page.locator("#workspace-note-dialog")).to_be_visible()
        page.locator("#workspace-note-text").fill("Проверка текста")
        page.locator("#workspace-note-save").click()
        expect(page.locator("#workspace-active-notice")).to_contain_text("Рисунок сохранён")
        assert len(read_aux()) == 1 and read_aux()[0]["text"] == "Проверка текста"
        undo_aux()
        choose_aux("comment")
        tap_aux(.35,.45)
        expect(page.locator("#workspace-note-dialog")).to_be_visible()
        page.locator("#workspace-note-cancel").click()
        expect(page.locator("#workspace-note-dialog")).not_to_be_visible()
        expect(canvas).to_have_class("workspace-pane-chart")
        assert read_aux() == []
        assert page.evaluate(READ) == snapshot
        print("PASS auxiliary path, brush, notes and cancellation", flush=True)
        choose_aux("horizontal-line")
        tap_aux(.35,.45)
        expect(page.locator("#workspace-active-notice")).to_contain_text("Рисунок сохранён")
        original_line=read_aux()[0]
        def open_aux_style():
            page.locator("#workspace-aux-drawing").click()
            page.locator('#drawing-edit-mode').click()
            tap_aux(.35,.45)
            expect(page.locator("#workspace-edit-style")).to_be_enabled()
            page.locator("#workspace-edit-style").click()
            expect(page.locator("#workspace-style-dialog")).to_be_visible()
        open_aux_style()
        page.locator("#workspace-style-color").fill("#123456")
        page.locator("#workspace-style-width").select_option("3")
        page.locator("#workspace-style-dash").select_option("dashed")
        page.locator("#workspace-style-label").fill("Проверка стиля")
        page.locator('#workspace-style-form button[type="submit"]').click()
        expect(page.locator("#workspace-active-notice")).to_contain_text("Изменение сохранено")
        styled=read_aux()[0]
        assert styled["id"]==original_line["id"] and styled["points"]==original_line["points"]
        assert styled["style"]=={"color":"#123456","width":3,"dash":"dashed"} and styled["label"]=="Проверка стиля"
        open_aux_style()
        page.locator("#workspace-style-coordinates").click()
        expect(page.locator("#workspace-coordinates-dialog")).to_be_visible()
        price=original_line["points"][0]["price"]+0.125
        page.locator('#workspace-coordinate-fields input[type="number"]').fill(str(price))
        page.locator('#workspace-coordinates-form button[type="submit"]').click()
        expect(page.locator("#workspace-active-notice")).to_contain_text("Изменение сохранено")
        changed=read_aux()[0]
        assert changed["points"][0]["time"]==original_line["points"][0]["time"]
        assert abs(changed["points"][0]["price"]-price)<1e-9 and changed["style"]==styled["style"]
        for expected in (styled,original_line,None):
            page.locator("#workspace-aux-drawing").click()
            page.locator('#workspace-undo').click()
            expect(page.locator("#workspace-active-notice")).to_contain_text("Изменение сохранено")
            assert read_aux()==([expected] if expected else [])
        assert page.evaluate(READ)==snapshot
        print("PASS auxiliary style, exact coordinate edit and shared undo",flush=True)
        choose_aux("horizontal-line")
        tap_aux(.35,.45)
        expect(page.locator("#workspace-active-notice")).to_contain_text("Рисунок сохранён")
        open_aux_style()
        page.locator("#workspace-lock").click()
        expect(page.locator("#workspace-active-notice")).to_contain_text("Изменение сохранено")
        assert read_aux()[0]["locked"] is True
        open_aux_style()
        expect(page.locator("#workspace-style-color")).to_be_disabled()
        page.locator("#workspace-lock").click()
        expect(page.locator("#workspace-active-notice")).to_contain_text("Изменение сохранено")
        assert read_aux()[0]["locked"] is False
        open_aux_style()
        page.locator("#workspace-appearance-settings summary").click()
        page.locator("#workspace-appearance-font").select_option("14")
        page.locator("#workspace-appearance-save").click()
        expect(page.locator("#workspace-active-notice")).to_contain_text("Изменение сохранено")
        assert read_aux()[0]["appearance"]["fontSize"] == 14
        for _ in range(4):
            page.locator("#workspace-aux-drawing").click()
            page.locator('#workspace-undo').click()
            expect(page.locator("#workspace-active-notice")).to_contain_text("Изменение сохранено")
        assert read_aux() == []
        assert page.evaluate(READ)==snapshot
        print("PASS auxiliary lock/unlock, appearance and undo",flush=True)
        choose_aux("horizontal-line")
        tap_aux(.35,.45)
        expect(page.locator("#workspace-active-notice")).to_contain_text("Рисунок сохранён")
        original_template_line=read_aux()[0]
        # The primary editor's legacy storage key is shared with B/C.
        template_key="replicatw.drawing-template.horizontal-line"
        template_style={"color":"#567890","width":4,"dash":"dotted"}
        page.evaluate("([key,value])=>localStorage.setItem(key,JSON.stringify(value))",[template_key,template_style])
        open_aux_style()
        panel = page.locator("#workspace-presets")
        panel.locator('[data-mode="save"]').click()
        panel.locator('[data-name]').fill("Линия B")
        panel.locator('[data-named-save]').click()
        panel.locator('[data-mode="load"]').click()
        expect(panel.locator("select")).to_have_value("Линия B")
        page.locator("#workspace-template-settings summary").click()
        page.locator("#workspace-template-load").click()
        expect(page.locator("#workspace-active-notice")).to_contain_text("Изменение сохранено")
        assert read_aux()[0]["style"]==template_style
        assert read_aux()[0]["points"]==original_template_line["points"]
        open_aux_style()
        page.locator("#workspace-template-settings summary").click()
        page.locator("#workspace-template-save").click()
        expect(page.locator("#workspace-template-status")).to_contain_text("Шаблон сохранён")
        assert page.evaluate("key=>JSON.parse(localStorage.getItem(key))",template_key)==template_style
        page.locator("#workspace-style-dialog .debug-close").click()
        page.locator("#workspace-finish-edit").click()
        for _ in range(2):
            page.locator("#workspace-aux-drawing").click()
            page.locator('#workspace-undo').click()
            expect(page.locator("#workspace-active-notice")).to_contain_text("Изменение сохранено")
        assert read_aux()==[]
        assert page.evaluate(READ)==snapshot
        page.evaluate("key=>localStorage.removeItem(key)",template_key)
        print("PASS shared style templates, coordinates preserved and undo",flush=True)
        before_capture=page.evaluate(READ.replace("'GLDRUBF'", "'SBER'"))
        def choose_capture(kind):
            page.locator("#workspace-aux-drawing").click()
            catalog_tool(kind)
        choose_capture("capture-three")
        expect(page.locator("#workspace-active-notice")).to_contain_text("Коснитесь центральной свечи")
        tap_aux(.40,.45)
        expect(b).to_have_attribute("data-capture-count","3")
        expect(page.locator("#workspace-active-notice")).to_contain_text("OHLC · свечей: 3")
        expect(canvas).to_have_class("workspace-pane-chart")
        page.locator("#workspace-finish-edit").click()
        expect(b).not_to_have_attribute("data-capture-count","3")
        choose_capture("capture-range")
        tap_aux(.44,.45)
        expect(page.locator("#workspace-active-notice")).to_contain_text("Коснитесь последней свечи")
        tap_aux(.36,.45)
        expect(page.locator("#workspace-active-notice")).to_contain_text("OHLC · свечей:")
        assert 1 <= int(b.get_attribute("data-capture-count")) <= 20
        page.locator("#workspace-primary-head button").click()
        expect(b).not_to_have_attribute("data-capture-count",re.compile(r".+"))
        assert page.evaluate(READ.replace("'GLDRUBF'", "'SBER'")) == before_capture
        assert page.evaluate(READ) == snapshot
        print("PASS auxiliary OHLC capture, range, pane isolation and no drawing writes", flush=True)
        box = canvas.bounding_box()
        assert box
        # Drag toward older candles until the left history threshold is reached.
        for _ in range(8):
            if b.get_attribute("data-bars") == "240": break
            page.mouse.move(box["x"]+box["width"]*0.18, box["y"]+box["height"]*0.5)
            page.mouse.down()
            page.mouse.move(box["x"]+box["width"]*0.78, box["y"]+box["height"]*0.5, steps=12)
            page.mouse.up()
            page.wait_for_timeout(150)
        expect(b).to_have_attribute("data-bars", "240", timeout=10000)
        auxiliary_revision = True
        with page.expect_request(lambda req: "/data/market/SBER/5m/tail.json" in req.url):
            b.locator(".workspace-pane-refresh").click()
        pane_ready("b", "SBER", "5m")
        expect(b).to_have_attribute("data-bars", "241")
        expect(b).to_have_attribute("data-last-candle", str(now+300))
        # Verify the actual shared IndexedDB, not just renderer counters.
        cached = page.evaluate("""async () => {
          const db = await new Promise((resolve,reject)=>{
            const r=indexedDB.open('replicatw.market',1);
            r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
          });
          try {
            return await new Promise((resolve,reject)=>{
              const r=db.transaction('candles','readonly').objectStore('candles').get('SBER/5m@2');
              r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
            });
          } finally { db.close(); }
        }""")
        assert len(cached["candles"]) == 241
        assert cached["candles"][-1]["time"] == now+300
        choose_layout("single")
        choose_layout("two-rows")
        b = pane_ready("b", "SBER", "5m")
        expect(b).to_have_attribute("data-bars", "241")
        page.locator("#workspace-primary-head button").click()
        print("PASS shared IndexedDB retains deep history after auxiliary remount", flush=True)
        # Simulate application-wide collection mode without a token or GitHub call.
        with page.expect_request(lambda req: "/data/market/SBER/5m/tail.json" in req.url):
            page.evaluate("""async () => {
              const {setMarketRapid}=await import('/pricesketch/src/data/market-polling.ts');
              setMarketRapid(true);
            }""")
        pane_ready("b", "SBER", "5m")
        page.evaluate("""async () => {
          const {setMarketRapid}=await import('/pricesketch/src/data/market-polling.ts');
          setMarketRapid(false);
        }""")
        print("PASS collection refresh mode reaches visible auxiliary chart", flush=True)
        print("PASS auxiliary history prepend and tail refresh retain older candles", flush=True)
        for width, height in ((320, 844), (390, 844), (430, 844), (844, 390)):
            page.set_viewport_size({"width": width, "height": height})
            for layout in ("two-rows", "two-columns", "three-rows", "three-columns", "three-top", "three-left"):
                choose_layout(layout)
                expected = 2 if layout.startswith("two") else 3
                assert page.locator(".workspace-pane").count() == expected - 1
                check_split_geometry()
        choose_layout("single")
        expect(page.locator(".workspace-pane")).to_have_count(0)
        expect(page.locator("#workspace-primary-controls #ticker-button")).to_be_visible()
        expect(page.locator("#workspace-primary-controls #timeframe-button")).to_be_visible()
        expect(page.locator("#workspace-primary-head")).not_to_be_visible()
        expect(page.locator("#workspace-active-ticker")).not_to_be_visible()
        expect(page.locator("#chart-workspace")).to_have_attribute("data-active", "a")
        choose_layout("two-rows")
        pane_ready("b", "SBER", "5m")
        expect(page.locator('.workspace-pane[data-pane="b"]')).to_have_attribute("data-mode", "line")
        choose_layout("single")
        expect(page.locator(".workspace-pane")).to_have_count(0)
        page.set_viewport_size({"width":390,"height":844})
        assert page.evaluate(READ) == snapshot, "split-screen changed primary drawing history"
        page.locator("#drawing-toggle").click()
        expect(page.locator("#drawing-picker")).to_be_visible()
        page.locator("#drawing-picker .debug-close").click()
        print("PASS split-screen: seven layouts, independent controls, refresh, resize, cleanup, retained settings and original drawings", flush=True)
        # Exercise the actual single portfolio from an auxiliary market, not a mock controller.
        choose_layout("two-rows")
        b=pane_ready("b","SBER","5m")
        b.locator(".workspace-pane-chart").tap(position={"x":40,"y":40})
        expect(page.locator("#chart-workspace")).to_have_attribute("data-active","b")
        expect(page.locator("#workspace-positions-open")).to_be_enabled()
        page.locator("#workspace-positions-open").click()
        manager=page.locator("#position-manager")
        expect(manager).to_be_visible()
        expect(page.locator("#position-ticker")).to_have_text("SBER")
        # A real primary refresh runs while the B form is open.
        # Primary polling runs independently of the auxiliary rapid-mode broadcast.
        with page.expect_response(lambda res: "/data/market/GLDRUBF/1h/tail.json" in res.url, timeout=45000):
            pass
        page.wait_for_timeout(250)
        expect(page.locator("#position-ticker")).to_have_text("SBER")
        page.locator("#position-entry-price").fill("1000")
        page.locator("#position-qty").fill("2")
        page.locator("#position-tick-size").fill("0.01")
        page.locator("#position-tick-value").fill("0.01")
        page.locator("#position-lot-size").fill("1")
        page.locator("#position-broker-pct").fill("0")
        page.locator("#position-exchange-fee").fill("0")
        page.locator("#position-submit").click()
        expect(page.locator("#position-status")).to_contain_text("Независимая позиция сохранена",timeout=15000)
        positions_key="pricesketch.open-positions.v1"
        journal_key="pricesketch.trade-journal.v1"
        def records(key):
            return page.evaluate("key=>JSON.parse(localStorage.getItem(key)).data",key)
        opened=records(positions_key)
        assert len(opened)==1 and opened[0]["ticker"]=="SBER" and opened[0]["openLots"]==2
        assert len(page.evaluate(READ.replace("'GLDRUBF'","'SBER'"))["lines"])==1
        page.locator("#open-position-list details.position-collapsible > summary").click()
        expect(page.locator("#open-position-list details.position-collapsible")).to_have_attribute("open", "")
        page.locator("#open-position-list input[aria-label='Количество лотов для закрытия']").fill("1")
        page.locator("#open-position-list input[aria-label='Цена закрытия']").fill("1005")
        page.once("dialog",lambda d:d.accept())
        page.locator("#open-position-list .position-close-form button[type=submit]").click()
        page.wait_for_function("JSON.parse(localStorage.getItem('pricesketch.open-positions.v1')).data[0].openLots===1")
        page.wait_for_function("JSON.parse(localStorage.getItem('pricesketch.open-positions.v1')).data[0].drawingSyncStatus==='synced'")
        assert len(records(positions_key))==1 and len(records(journal_key))==1
        assert records(journal_key)[0]["netPnL"]==5
        linked=page.evaluate(READ.replace("'GLDRUBF'","'SBER'"))["lines"]
        assert len(linked)==2 and sorted(l["positionLink"]["role"] for l in linked)==["active","closed_slice"]
        manager.locator(".debug-close").click()
        expect(manager).not_to_be_visible()
        page.locator("#workspace-primary-head button").click()
        page.locator("#positions-open").click()
        page.locator('[data-position-tab="entry"]').click()
        expect(page.locator("#position-ticker")).to_have_text("GLDRUBF")
        manager.locator(".debug-close").click()
        assert page.evaluate(READ)==snapshot
        print("PASS auxiliary position manager: pinned ticker, one shared position, partial close and primary restoration",flush=True)
        # Draw, cancel the financial draft, then promote the exact existing line.
        canvas=b.locator(".workspace-pane-chart")
        canvas.tap(position={"x":40,"y":40})
        expect(page.locator("#chart-workspace")).to_have_attribute("data-active","b")
        choose_aux("info-line")
        tap_aux(.22,.32)
        tap_aux(.52,.50)
        expect(page.locator("#workspace-active-notice")).to_contain_text("Рисунок сохранён")
        original=next(l for l in read_aux() if not l.get("positionLink"))
        def choose_data_line():
            page.locator("#workspace-aux-drawing").click()
            page.locator('#drawing-edit-mode').click()
            tap_aux(.22,.32)
            expect(page.locator("#workspace-edit-finance")).to_have_text("Связать с позицией")
            page.locator("#workspace-edit-finance").click()
            expect(manager).to_be_visible()
            expect(page.locator("#position-submit")).to_have_text("Связать с линией")
            expect(page.locator("#position-ticker")).to_have_text("SBER")
            assert float(page.locator("#position-entry-price").input_value())==original["points"][0]["price"]
            assert page.locator("#position-entry-price").get_attribute("readonly") is not None
        choose_data_line()
        manager.locator(".debug-close").click()
        expect(manager).not_to_be_visible()
        assert len(records(positions_key))==1
        assert next(l for l in read_aux() if l["id"]==original["id"])==original
        choose_data_line()
        page.locator("#position-qty").fill("2")
        page.locator("#position-tick-size").fill("0.01")
        page.locator("#position-tick-value").fill("0.01")
        page.locator("#position-lot-size").fill("1")
        page.locator("#position-broker-pct").fill("0")
        page.locator("#position-exchange-fee").fill("0")
        page.locator("#position-auto-follow").uncheck()
        page.locator("#position-submit").click()
        expect(page.locator("#position-status")).to_contain_text("Позиция сохранена и связана с исходной линией",timeout=15000)
        promoted=next(l for l in read_aux() if l["id"]==original["id"])
        assert promoted["points"]==original["points"]
        assert promoted["positionLink"]["projectionOwner"]=="portfolio"
        assert len(read_aux())==3 and len(records(positions_key))==2 and len(records(journal_key))==1
        record=next(p for p in records(positions_key) if p["id"]==promoted["positionLink"]["positionId"])
        assert record["drawingId"]==original["id"] and record["openedAtTime"]==original["points"][0]["time"]
        manager.locator(".debug-close").click()
        assert page.evaluate(READ)==snapshot
        print("PASS auxiliary data line promotion, cancel, original coordinates and single portfolio record",flush=True)
        expect(manager).not_to_be_visible()
        def drag_financial(ax,ay,bx,by):
            page.locator("#workspace-aux-drawing").click()
            page.locator('#drawing-edit-mode').click()
            bounds=canvas.bounding_box()
            assert bounds
            page.mouse.move(bounds["x"]+bounds["width"]*ax,bounds["y"]+bounds["height"]*ay)
            page.mouse.down()
            page.mouse.move(bounds["x"]+bounds["width"]*bx,bounds["y"]+bounds["height"]*by,steps=8)
            page.mouse.up()
            expect(page.locator("#workspace-active-notice")).to_contain_text("Изменение сохранено",timeout=15000)
        journal_before=records(journal_key)
        drag_financial(.22,.32,.28,.38)
        first=next(l for l in read_aux() if l["id"]==original["id"])
        assert first["points"][0]!=promoted["points"][0] and first["points"][1]==promoted["points"][1]
        changed=next(p for p in records(positions_key) if p["id"]==record["id"])
        assert changed["avgEntryPrice"]==first["points"][0]["price"] and changed["openedAtTime"]==first["points"][0]["time"]
        assert changed["openLots"]==record["openLots"] and records(journal_key)==journal_before
        drag_financial(.52,.50,.60,.58)
        second=next(l for l in read_aux() if l["id"]==original["id"])
        assert second["points"][0]==first["points"][0] and second["points"][1]!=first["points"][1]
        assert second["positionLink"]["autoFollow"] is False
        after=next(p for p in records(positions_key) if p["id"]==record["id"])
        assert after["avgEntryPrice"]==changed["avgEntryPrice"] and after["openedAtTime"]==changed["openedAtTime"]
        assert after["openLots"]==changed["openLots"] and records(journal_key)==journal_before
        assert len(records(positions_key))==2 and page.evaluate(READ)==snapshot
        print("PASS linked financial entry and visual endpoint drag without duplicate trades",flush=True)
    finally:
        context.close()


def main():
    server = subprocess.Popen(
        [str(ROOT / "node_modules" / ".bin" / "vite"), "--host", "127.0.0.1",
         "--port", "4177", "--strictPort"], cwd=ROOT
    )
    try:
        for _ in range(100):
            if server.poll() is not None:
                raise RuntimeError("Vite exited")
            try:
                with urllib.request.urlopen(URL, timeout=1):
                    break
            except OSError:
                time.sleep(0.2)
        else:
            raise RuntimeError("Vite did not start")
        with sync_playwright() as pw:
            for engine in (pw.chromium, pw.webkit):
                browser = engine.launch(headless=True)
                try:
                    context = browser.new_context(viewport={"width": 390, "height": 844},
                                                  is_mobile=True, has_touch=True)
                    page = context.new_page()
                    page.on("pageerror", lambda error: print("pageerror:", error, flush=True))
                    page.goto(URL)
                    page.wait_for_selector("body[data-test]", state="attached", timeout=30000)
                    result = page.locator("#harness-result").inner_text()
                    print(engine.name + ": " + result, flush=True)
                    assert page.locator("body").get_attribute("data-test") == "pass", result
                    context.close()
                    context = browser.new_context(viewport={"width": 390, "height": 844},
                                                  is_mobile=True, has_touch=True, service_workers="block")
                    try:
                        page = context.new_page()
                        errors = []
                        page.on("pageerror", lambda error: errors.append(str(error)))
                        page.goto(BASE + "tests/chart-views-browser-harness.html")
                        page.wait_for_selector("body[data-test]", state="attached", timeout=30000)
                        result = page.locator("#harness-result").inner_text()
                        print(engine.name + ": " + result, flush=True)
                        assert page.locator("body").get_attribute("data-test") == "pass", result
                        assert not errors, errors
                    finally:
                        context.close()
                    context = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
                    try:
                        page = context.new_page()
                        page.goto(BASE + "tests/position-ui-harness.html")
                        page.wait_for_selector("body[data-test]", state="attached")
                        result = page.locator("#harness-result").inner_text()
                        print(engine.name + ": " + result, flush=True)
                        assert page.locator("body").get_attribute("data-test") == "pass", result
                    finally:
                        context.close()
                    chart_smoke(browser, alerts=True)
                    chart_smoke(browser)
                finally:
                    browser.close()
    finally:
        server.terminate()
        server.wait(timeout=15)


if __name__ == "__main__":
    main()
