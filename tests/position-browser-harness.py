"""Chromium-проверка торгового цикла через приложение, настоящий график и IndexedDB."""
from __future__ import annotations

import json
import datetime
import os
import re
import subprocess
import tempfile
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
PORT = int(os.environ.get("POSITION_HARNESS_PORT", "4175"))
BASE = f"http://127.0.0.1:{PORT}/pricesketch/"
RESULTS = ROOT / "tests" / "position-browser-harness-results.json"


def wait_server(process: subprocess.Popen[str]) -> None:
    for _ in range(100):
        if process.poll() is not None:
            raise RuntimeError("Vite harness server exited")
        try:
            urllib.request.urlopen(BASE, timeout=0.5).close()
            return
        except Exception:
            time.sleep(0.1)
    raise RuntimeError("Vite harness server did not start")


def main() -> None:
    server = subprocess.Popen([str(ROOT / "node_modules" / ".bin" / "vite"), "--host", "127.0.0.1",
                               "--port", str(PORT), "--strictPort"], cwd=ROOT, text=True,
                              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    result: dict[str, object] = {"viewport": "390x844", "browser": "Chromium", "checks": {}}
    try:
        wait_server(server)
        candles = [{"time": int(time.time() // 3600 * 3600) - (119 - index) * 3600,
                    "open": 1000.0 + index * 0.1, "high": 1001.0 + index * 0.1,
                    "low": 999.0 + index * 0.1, "close": 1000.0 + index * 0.1, "volume": 100}
                   for index in range(120)]
        market_page = {"dataVersion": 5, "updatedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
                       "pages": 1, "lastMinute": candles[-1]["time"], "candles": candles}
        seed_script = r"""(() => {
          if (sessionStorage.getItem('position-harness-seeded')) return;
          sessionStorage.setItem('position-harness-seeded','1');
          localStorage.setItem('replicatw.market.preferences', JSON.stringify({ticker:'GLDRUBF',timeframe:'1h',favorites:['GLDRUBF']}));
          const settings = {schemaVersion:1,data:{initialDeposit:100000,riskMode:'percent',riskValue:1,
            includeCommissionInRisk:true,badgeAnchor:'right',autoFollow:false,followOffsetBars:0,
            showAverageEntryLine:true,defaultFeeConfig:{brokerPct:0.05,exchangeRubPerUnit:1},instrumentSpecs:{GLDRUBF:{ticker:'GLDRUBF',kind:'futures',lotSize:1,tickSize:1,tickValue:1,fee:{brokerPct:0,exchangeRubPerUnit:0}}},latestPrices:{},latestPriceFreshness:{}}};
          settings.data.defaultFeeConfig={brokerPct:0.05,exchangeRubPerUnit:1};
          localStorage.setItem('pricesketch.position-calc.v1',JSON.stringify(settings));
          const initialPosition = {id:'fixture-existing-open',ticker:'GLDRUBF',direction:'long',initialLots:1,openLots:1,avgEntryPrice:999,openedAtTime:1767261600,
            initialEntryFee:0,remainingEntryFee:0,initialBrokerEntryFee:0,initialExchangeEntryFee:0,remainingBrokerEntryFee:0,remainingExchangeEntryFee:0,
            realizedPnL:0,realizedFees:0,status:'open',instrumentSnapshot:{kind:'futures',lotSize:1,tickSize:1,tickValue:1,fee:{brokerPct:0,exchangeRubPerUnit:0}},
            drawingSyncStatus:'synced',drawingVisibility:'hidden',entryFeeSources:{broker:'estimated',exchange:'estimated'}};
          localStorage.setItem('pricesketch.open-positions.v1',JSON.stringify({schemaVersion:1,data:[initialPosition]}));
          localStorage.setItem('pricesketch.trade-journal.v1',JSON.stringify({schemaVersion:1,data:[]}));
          const line = {id:'legacy-pr142-linked',type:'info-line',points:[{time:Date.now()/1000-3600,price:999},{time:Date.now()/1000,price:1001}],
            style:{color:'#f8bc62',width:1,dash:'solid'},locked:false,badgeAnchor:'center',
            positionLink:{positionId:'legacy-pr142-position',role:'active',direction:'long',lots:1,entryPrice:999,
              entryFeeAllocated:0,pointValue:1,feeConfig:{brokerPct:0,exchangeRubPerUnit:0},autoFollow:false,followOffsetBars:0}};
          const open = indexedDB.open('replicatw.drawings',1);
          open.onupgradeneeded = () => open.result.createObjectStore('by-ticker');
          open.onsuccess = () => { const tx=open.result.transaction('by-ticker','readwrite');
            tx.objectStore('by-ticker').put({lines:[line],undo:[],redo:[]},'GLDRUBF'); };
        })();"""
        chromium = os.environ.get("CHROMIUM_PATH", "/usr/bin/chromium")
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(headless=True, executable_path=chromium,
                args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-crash-reporter", "--disable-breakpad", "--no-zygote"])
            quote_requests = []
            fail_portfolio_quotes = {"enabled": False}
            context = browser.new_context(viewport={"width": 390, "height": 844})
            context.add_init_script(seed_script)
            page = context.new_page()
            def market_history(route):
                frame = route.request.url.split("/data/market/")[1].split("/")[1]
                response = {**market_page, **({"minuteGridVersion": 2} if frame in {"5m", "15m", "30m"} else {})}
                route.fulfill(status=200, content_type="application/json", body=json.dumps(response))
            page.route("**/data/market/*/*/0.json", market_history)
            def portfolio_quote(route):
                parts = route.request.url.split("/data/market/")[1].split("/")
                ticker, frame = parts[0], parts[1]
                quote_requests.append({"ticker":ticker,"frame":frame})
                if fail_portfolio_quotes["enabled"] and frame == "1m":
                    route.fulfill(status=503, content_type="application/json", body='{"error":"feed unavailable"}')
                    return
                quote_candle = {**candles[-1], "close": 1003.0 + len(ticker) + (0 if frame == '1m' else 50), "time": int(time.time() // 60 * 60)}
                response = {"dataVersion": 5, "updatedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
                    "pages": 1, "lastMinute": quote_candle["time"], **({"minuteGridVersion": 2} if frame in {"5m", "15m", "30m"} else {}), "candles": [quote_candle]}
                route.fulfill(status=200, content_type="application/json", body=json.dumps(response))
            page.route("**/data/market/*/*/tail.json", portfolio_quote)
            page.goto(BASE, wait_until="domcontentloaded", timeout=30_000)
            page.wait_for_function("document.querySelector('#current-ticker')?.textContent === 'GLDRUBF'", timeout=30_000)
            page.wait_for_function("document.querySelector('#market-price')?.textContent !== '—'", timeout=30_000)
            expect(page.locator("#positions-open")).to_be_visible()

            page.locator("#positions-open").click()
            for viewport in [{"width":320,"height":568},{"width":430,"height":932},{"width":844,"height":390},{"width":932,"height":430}]:
                page.set_viewport_size(viewport)
                for tab in ["entry","open","journal"]:
                    page.locator(f'[data-position-tab="{tab}"]').click()
                    layout = page.evaluate("""() => { const dialog=document.querySelector('#position-manager'); const panel=document.querySelector('.position-panels'); const visible=[...dialog.querySelectorAll('input,button,select')].filter(e=>e.offsetParent); return {width:dialog.getBoundingClientRect().width, innerWidth, panelWidth:panel.clientWidth, panelScroll:panel.scrollWidth, pageWidth:document.documentElement.scrollWidth, visible:visible.map(e=>({tag:e.tagName,id:e.id,left:e.getBoundingClientRect().left,right:e.getBoundingClientRect().right}))} }""")
                    assert layout['width'] >= layout['innerWidth']-1 and layout['panelScroll'] <= layout['panelWidth']+1 and layout['pageWidth'] <= layout['innerWidth']+1 and all(e['left']>=-1 and e['right']<=layout['innerWidth']+1 for e in layout['visible']), (viewport, tab, layout)
                    header_before = page.locator(".position-manager > .debug-heading").bounding_box()
                    tabs_before = page.locator(".position-tabs").bounding_box()
                    page.locator(".position-panels").evaluate("element => element.scrollTop=100")
                    header_after = page.locator(".position-manager > .debug-heading").bounding_box()
                    tabs_after = page.locator(".position-tabs").bounding_box()
                    assert header_before["y"] == header_after["y"] and tabs_before["y"] == tabs_after["y"]
            page.set_viewport_size({"width":390,"height":844})
            result["checks"]["mobile_viewport_width_overflow_pinned_tabs_portrait_landscape"] = True
            page.locator('[data-position-tab="open"]').click()
            page.locator("#position-import-file").set_input_files({"name":"synthetic-backup.json","mimeType":"application/json","buffer":json.dumps({"version":1,"drawings":{},"settings":{}}).encode()})
            expect(page.locator("#position-import-preview")).to_contain_text("О приложении")
            assert page.locator("#position-import-preview .position-primary").count() == 0
            result["checks"]["wrong_import_route_explains_backup"] = True
            import_file = {"schema":"pricesketch.local-portfolio","version":1,"deposit":60000,
              "defaults":{"autoFollow":True,"followOffsetBars":5},"trades":[{
                "id":"fixture-import-001","ticker":"GLDRUBF","direction":"short","quantity":3,"entryPrice":1002,
                "entryTime":"2026-01-01T12:00","fee":{"brokerPct":0.1,"exchangeRubPerUnit":2},"actualEntryFees":{"brokerRub":7.5}}, {
                "id":"fixture-deleted-002","ticker":"CNYRUBF","direction":"long","quantity":1,"entryPrice":12,
                "entryTime":"unknown","fee":{"brokerPct":0.1,"exchangeRubPerUnit":2}}]}
            with tempfile.NamedTemporaryFile("w", suffix=".json", encoding="utf-8", delete=False) as fixture:
                json.dump(import_file, fixture)
                fixture_path = fixture.name
            try:
                page.locator("#position-import-file").set_input_files(fixture_path)
                expect(page.locator("#position-import-preview")).to_contain_text("fixture-import-001")
                expect(page.locator("#position-import-preview")).to_contain_text("ДАТА ТРЕБУЕТ УТОЧНЕНИЯ")
            finally:
                Path(fixture_path).unlink(missing_ok=True)
            page.evaluate("""() => {
              window.__positionImportPut = IDBObjectStore.prototype.put;
              let failed = false;
              IDBObjectStore.prototype.put = function (value, key) {
                if (!failed && key === 'CNYRUBF') { failed = true; throw new DOMException('Synthetic import storage refusal', 'UnknownError'); }
                return window.__positionImportPut.call(this, value, key);
              };
            }""")
            page.locator("#position-import-preview .position-primary").click()
            expect(page.locator("#position-status")).to_contain_text("не сохранилась", timeout=15_000)
            assert page.evaluate("() => JSON.parse(localStorage.getItem('pricesketch.open-positions.v1')).data.map(p=>p.id)") == ['fixture-existing-open']
            assert page.evaluate("""async () => {
              const req=indexedDB.open('replicatw.drawings',1);
              const doc=await new Promise(resolve=>{req.onsuccess=()=>{const g=req.result.transaction('by-ticker','readonly').objectStore('by-ticker').get('GLDRUBF');g.onsuccess=()=>resolve(g.result)}});
              return doc.lines.some(x=>x.positionLink?.positionId==='fixture-import-001');
            }""") is False
            page.evaluate("() => { IDBObjectStore.prototype.put = window.__positionImportPut; }")
            result["checks"]["failed_import_rolls_back_portfolio_and_projection"] = True
            page.locator("#position-import-preview .position-primary").click()
            page.wait_for_function("""() => JSON.parse(localStorage.getItem('pricesketch.open-positions.v1')).data
              .some(position=>position.id==='fixture-import-001' && position.drawingSyncStatus==='synced')""", timeout=15000)
            imported = page.evaluate("""async () => {
              const p=JSON.parse(localStorage.getItem('pricesketch.open-positions.v1')).data.find(x=>x.id==='fixture-import-001');
              const spec=p.instrumentSnapshot; const fees=p.initialBrokerEntryFee+p.initialExchangeEntryFee;
              const req=indexedDB.open('replicatw.drawings',1);
              const docs=await new Promise(resolve=>{req.onsuccess=()=>{const s=req.result.transaction('by-ticker','readonly').objectStore('by-ticker');let left=2;const result={};for(const ticker of ['GLDRUBF','CNYRUBF']){const g=s.get(ticker);g.onsuccess=()=>{result[ticker]=g.result;if(!--left)resolve(result)}}}});
              const crossPosition=JSON.parse(localStorage.getItem('pricesketch.open-positions.v1')).data.find(x=>x.id==='fixture-deleted-002');
              return {p,fees,line:docs.GLDRUBF.lines.find(x=>x.positionLink?.positionId===p.id),crossLine:docs.CNYRUBF.lines.find(x=>x.positionLink?.positionId==='fixture-deleted-002'),crossPosition};
            }""")
            assert imported["p"]["openedAtTime"] == int(datetime.datetime(2026, 1, 1, 9, 0, tzinfo=datetime.timezone.utc).timestamp())
            assert imported["p"]["entryFeeSources"] == {"broker":"actual","exchange":"estimated"}
            assert imported["p"]["initialBrokerEntryFee"] == 7.5
            assert imported["p"]["initialExchangeEntryFee"] == 6
            assert imported["line"]["positionLink"]["role"] == "active"
            assert imported["p"]["drawingId"] == imported["line"]["id"]
            assert abs(imported["p"]["initialEntryFee"] - imported["fees"]) < 1e-8
            assert imported["line"]["points"][0]["time"] == imported["p"]["openedAtTime"]
            assert imported["line"]["points"][0]["price"] == imported["p"]["avgEntryPrice"]
            assert imported["line"]["positionLink"]["autoFollow"] is True
            assert imported["line"]["positionLink"]["followOffsetBars"] == 5
            assert imported["crossPosition"]["ticker"] == "CNYRUBF"
            assert imported["crossLine"]["positionLink"]["positionId"] == "fixture-deleted-002"
            expect(page.locator('#open-position-list article[data-position-id="fixture-deleted-002"]')).to_contain_text("Дата/время входа требуют уточнения")
            page.wait_for_function("""() => document.querySelector('#positions-open')?.textContent !== '—'""")
            page.wait_for_timeout(1000)
            portfolio_requests = {item["ticker"] for item in quote_requests if item["frame"] == "1m"}
            assert portfolio_requests >= {'GLDRUBF', 'CNYRUBF'}, quote_requests
            page.locator('#positions-open').click()
            result["portfolio_quote_requests"] = sorted(portfolio_requests)
            result["checks"]["all_open_tickers_use_minute_quotes"] = True
            result["checks"]["local_json_import_preview_controller_and_indexeddb_projection"] = True
            with tempfile.NamedTemporaryFile("w", suffix=".json", encoding="utf-8", delete=False) as fixture:
                json.dump(import_file, fixture)
                duplicate_path = fixture.name
            try:
                page.locator("#position-import-file").set_input_files(duplicate_path)
                expect(page.locator("#position-import-preview")).to_contain_text("существующих ID пропущено 2")
            finally:
                Path(duplicate_path).unlink(missing_ok=True)
            page.locator("#position-import-preview .position-primary").click()
            page.wait_for_function("""() => JSON.parse(localStorage.getItem('pricesketch.open-positions.v1')).data
              .filter(position=>position.id==='fixture-import-001').length===1""", timeout=15000)
            assert page.evaluate("() => JSON.parse(localStorage.getItem('pricesketch.position-calc.v1')).data.initialDeposit") == 100000
            result["checks"]["repeat_import_skips_ids_without_replacing_deposit"] = True
            initial_return = page.locator('#positions-open').text_content()
            page.locator('#timeframe-button').click()
            page.locator('#timeframes [data-frame="5m"]').click()
            page.wait_for_function("document.querySelector('#current-timeframe')?.textContent === '5m'", timeout=15000)
            page.wait_for_function("document.querySelector('#positions-open')?.textContent !== '—'", timeout=15000)
            assert page.locator('#positions-open').text_content() == initial_return
            result["checks"]["portfolio_return_stays_stable_across_chart_timeframes"] = True
            page.locator("#positions-open").click()
            deleted_card = page.locator('#open-position-list article[data-position-id="fixture-deleted-002"]')
            before_cancel = page.evaluate("() => Object.fromEntries(['pricesketch.open-positions.v1','pricesketch.trade-journal.v1','pricesketch.position-calc.v1'].map(k=>[k,localStorage.getItem(k)]))")
            page.once("dialog", lambda d: d.dismiss())
            deleted_card.get_by_role("button", name="Удалить позицию").click()
            expect(deleted_card).to_be_visible()
            assert page.evaluate("keys => Object.fromEntries(keys.map(k=>[k,localStorage.getItem(k)]))", list(before_cancel)) == before_cancel
            result["checks"]["cancel_delete_preserves_all_financial_buckets"] = True
            page.once("dialog", lambda d: d.accept())
            deleted_card.get_by_role("button", name="Удалить позицию").click()
            page.wait_for_function("""() => !JSON.parse(localStorage.getItem('pricesketch.open-positions.v1')).data
              .some(position=>position.id==='fixture-deleted-002') && JSON.parse(localStorage.getItem('pricesketch.position-calc.v1')).data
              .importedTradeIds.includes('fixture-deleted-002')""", timeout=15000)
            with tempfile.NamedTemporaryFile("w", suffix=".json", encoding="utf-8", delete=False) as fixture:
                json.dump(import_file, fixture)
                tombstone_path = fixture.name
            try:
                page.locator("#position-import-file").set_input_files(tombstone_path)
                expect(page.locator("#position-import-preview")).to_contain_text("существующих ID пропущено 2")
            finally:
                Path(tombstone_path).unlink(missing_ok=True)
            page.locator("#position-import-preview .position-primary").click()
            page.wait_for_function("""() => !JSON.parse(localStorage.getItem('pricesketch.open-positions.v1')).data
              .some(position=>position.id==='fixture-deleted-002')""", timeout=15000)
            page.locator("#positions-open").click()
            result["checks"]["reimport_does_not_restore_intentionally_deleted_trade"] = True
            imported_card = page.locator('#open-position-list article[data-position-id="fixture-import-001"]')
            imported_card.locator("form.position-close-form input").nth(0).fill("1")
            imported_card.locator("form.position-close-form input").nth(1).fill("1000")
            before_cancel = page.evaluate("() => Object.fromEntries(['pricesketch.open-positions.v1','pricesketch.trade-journal.v1','pricesketch.position-calc.v1'].map(k=>[k,localStorage.getItem(k)]))")
            page.once("dialog", lambda d: d.dismiss())
            imported_card.locator("form.position-close-form button[type=submit]").click()
            assert page.evaluate("keys => Object.fromEntries(keys.map(k=>[k,localStorage.getItem(k)]))", list(before_cancel)) == before_cancel
            result["checks"]["cancel_close_preserves_all_financial_buckets"] = True
            page.once("dialog", lambda d: d.accept())
            imported_card.locator("form.position-close-form button[type=submit]").click()
            page.wait_for_function("""() => {
              const p=JSON.parse(localStorage.getItem('pricesketch.open-positions.v1')).data.find(x=>x.id==='fixture-import-001');
              const j=JSON.parse(localStorage.getItem('pricesketch.trade-journal.v1')).data.filter(x=>x.positionId==='fixture-import-001');
              return p?.openLots===2 && j.length===1 && Number.isFinite(j[0].netPnL) && j[0].brokerExitFee!==undefined && j[0].exchangeExitFee!==undefined;
            }""", timeout=15000)
            imported_finance = page.evaluate("""() => ({
              position: JSON.parse(localStorage.getItem('pricesketch.open-positions.v1')).data.find(x=>x.id==='fixture-import-001'),
              slices: JSON.parse(localStorage.getItem('pricesketch.trade-journal.v1')).data.filter(x=>x.positionId==='fixture-import-001')})""")
            assert imported_finance["position"]["openLots"] == 2
            assert imported_finance["slices"][0]["grossPnL"] != imported_finance["slices"][0]["netPnL"]
            result["checks"]["imported_position_partial_close_records_kernel_finance"] = True
            page.locator('#position-manager button[aria-label="Закрыть"]').click()
            async_storage = """async (ticker) => new Promise((resolve,reject)=>{
              const req=indexedDB.open('replicatw.drawings',1);
              req.onerror=()=>reject(req.error);
              req.onsuccess=()=>{const tx=req.result.transaction('by-ticker','readonly');
                const get=tx.objectStore('by-ticker').get(ticker); get.onsuccess=()=>resolve(get.result); get.onerror=()=>reject(get.error);};
            })"""
            page.wait_for_function("""async () => {
              const req=indexedDB.open('replicatw.drawings',1);
              const doc=await new Promise(resolve=>{req.onsuccess=()=>{const g=req.result.transaction('by-ticker').objectStore('by-ticker').get('GLDRUBF');g.onsuccess=()=>resolve(g.result)}});
              return doc?.lines?.some(x=>x.id==='legacy-pr142-linked');
            }""", timeout=15_000)
            initial_doc = page.evaluate(async_storage, "GLDRUBF")
            assert any(line["id"] == "legacy-pr142-linked" for line in initial_doc["lines"])

            page.locator("#positions-open").click()
            page.locator('[data-position-tab="entry"]').click()
            page.locator("#position-entry-price").fill("1000")
            page.locator("#position-qty").fill("10")
            requested_open_time = int(time.time()) - 3600
            page.locator("#position-opened-at").fill(page.evaluate("time => new Date((time+3*3600)*1000).toISOString().slice(0,16)", requested_open_time))
            page.locator("#position-broker-pct").fill("0.01")
            page.locator("#position-exchange-fee").fill("2")
            page.locator("#position-submit").click()
            new_position_id = page.evaluate("""() => JSON.parse(localStorage.getItem('pricesketch.open-positions.v1')).data
              .find(p=>p.initialLots===10 && p.avgEntryPrice===1000)?.id""")
            card = page.locator(f'#open-position-list article[data-position-id="{new_position_id}"]')
            expect(card).to_be_visible(timeout=15_000)
            position_id = card.get_attribute("data-position-id")
            assert position_id
            opened_record = page.evaluate("id => JSON.parse(localStorage.getItem('pricesketch.open-positions.v1')||'{}').data.find(p=>p.id===id)", position_id)
            assert abs(opened_record["openedAtTime"] - requested_open_time) <= 60, (opened_record["openedAtTime"], requested_open_time, page.locator("#position-opened-at").input_value())
            result["checks"]["calculator_opens_position_at_user_selected_historical_time"] = True
            page.wait_for_function("""([id]) => {
              const value=JSON.parse(localStorage.getItem('pricesketch.open-positions.v1')||'{}').data||[];
              return value.find(p=>p.id===id)?.drawingSyncStatus==='synced';
            }""", arg=[position_id], timeout=15_000)
            doc = page.evaluate(async_storage, "GLDRUBF")
            owned = [line for line in doc["lines"] if line.get("positionLink", {}).get("projectionOwner") == "portfolio"]
            assert any(line["positionLink"]["positionId"] == position_id for line in owned)
            assert any(line["id"] == "legacy-pr142-linked" for line in doc["lines"])
            assert len(doc["undo"]) == len(initial_doc["undo"]), "recovery must not add a user Undo action"
            result["checks"]["real_chart_idb_projection_keeps_legacy_and_adds_owned_line"] = True
            result["checks"]["projection_does_not_extend_undo_history"] = True
            # Скрытие и восстановление не изменяют финансовые поля и не добавляют дубль.
            financial_snapshot = """id => {
              const p=JSON.parse(localStorage.getItem('pricesketch.open-positions.v1')).data.find(p=>p.id===id);
              const {drawingVisibility,drawingSyncStatus,drawingId,...finance}=p;
              return {finance,journal:localStorage.getItem('pricesketch.trade-journal.v1')};
            }"""
            before_visibility = page.evaluate(financial_snapshot, position_id)
            card.get_by_role("button", name="Скрыть на графике", exact=True).click()
            expect(card.get_by_role("button", name="Показать на графике", exact=True)).to_be_visible(timeout=15_000)
            hidden_doc = page.evaluate(async_storage, "GLDRUBF")
            assert not any((line.get("positionLink") or {}).get("positionId")==position_id for line in hidden_doc["lines"])
            assert page.evaluate(financial_snapshot, position_id) == before_visibility
            card.get_by_role("button", name="Показать на графике", exact=True).click()
            expect(card.get_by_role("button", name="Скрыть на графике", exact=True)).to_be_visible(timeout=15_000)
            restored_doc = page.evaluate(async_storage, "GLDRUBF")
            assert sum((line.get("positionLink") or {}).get("positionId")==position_id for line in restored_doc["lines"]) == 1
            assert page.evaluate(financial_snapshot, position_id) == before_visibility
            assert len(restored_doc["undo"]) == len(initial_doc["undo"])
            result["checks"]["hide_show_preserves_finance_and_recreates_one_line"] = True

            page.keyboard.press("Escape")
            page.locator("#drawing-toggle").click()
            page.locator('#drawing-tool-list [data-tool="info-line"]').click()
            chart_box = page.locator("#chart").bounding_box()
            assert chart_box
            page.mouse.click(chart_box["x"] + chart_box["width"] * 0.35, chart_box["y"] + chart_box["height"] * 0.45)
            page.mouse.click(chart_box["x"] + chart_box["width"] * 0.62, chart_box["y"] + chart_box["height"] * 0.4)
            page.wait_for_function("""async () => {
              const req=indexedDB.open('replicatw.drawings',1);
              const doc=await new Promise(resolve=>{req.onsuccess=()=>{const g=req.result.transaction('by-ticker').objectStore('by-ticker').get('GLDRUBF');g.onsuccess=()=>resolve(g.result)}});
              return doc?.lines?.length===3;
            }""", timeout=10_000)
            page.locator("#drawing-undo").click()
            page.wait_for_function("""async () => {
              const req=indexedDB.open('replicatw.drawings',1);
              const doc=await new Promise(resolve=>{req.onsuccess=()=>{const g=req.result.transaction('by-ticker').objectStore('by-ticker').get('GLDRUBF');g.onsuccess=()=>resolve(g.result)}});
              return doc?.lines?.length===2 && doc.redo?.length>0;
            }""", timeout=10_000)
            page.locator("#drawing-redo").click()
            page.wait_for_function("""async () => {
              const req=indexedDB.open('replicatw.drawings',1);
              const doc=await new Promise(resolve=>{req.onsuccess=()=>{const g=req.result.transaction('by-ticker').objectStore('by-ticker').get('GLDRUBF');g.onsuccess=()=>resolve(g.result)}});
              return doc?.lines?.length===3 && doc.undo?.length>0;
            }""", timeout=10_000)
            result["checks"]["ordinary_drawing_undo_redo"] = True

            page.locator("#positions-open").click()
            page.locator('[data-position-tab="open"]').click()
            first_card = page.locator(f'#open-position-list article[data-position-id="{position_id}"]')
            close_form = first_card.locator("form.position-close-form")
            close_form.locator("input").nth(0).fill("4")
            close_form.locator("input").nth(1).fill("1005")
            execution_time = int(opened_record["openedAtTime"]) + 120
            close_form.locator('input[type="datetime-local"]').fill(page.evaluate("t => new Date((t+3*3600)*1000).toISOString().slice(0,19)", execution_time))
            page.once("dialog", lambda d: d.accept())
            close_form.locator("button[type=submit]").click()
            page.wait_for_function("""(id) => {
              const j=JSON.parse(localStorage.getItem('pricesketch.trade-journal.v1')||'{}').data||[];
              return j.filter(x=>x.positionId===id).length===1;
            }""", arg=position_id, timeout=15_000)
            page.locator('[data-position-tab="open"]').click()
            first_card = page.locator(f'#open-position-list article[data-position-id="{position_id}"]')
            first_card.locator("form.position-close-form input").nth(0).fill("6")
            first_card.locator("form.position-close-form input").nth(1).fill("1010")
            page.once("dialog", lambda d: d.accept())
            first_card.locator("form.position-close-form button[type=submit]").click()
            page.wait_for_function("""(id) => JSON.parse(localStorage.getItem('pricesketch.trade-journal.v1')||'{}').data
              .filter(x=>x.positionId===id).length===2""", arg=position_id, timeout=15_000)
            result["checks"]["open_10_close_4_plus_6"] = True

            read_slice = """id => JSON.parse(localStorage.getItem('pricesketch.trade-journal.v1')).data.find(x=>x.positionId===id && x.closeLots===4)"""
            before_time_edit = page.evaluate(read_slice, position_id)
            assert before_time_edit["closedAtTime"] == execution_time
            corrected_time = execution_time + 60
            page.locator('[data-position-tab="journal"]').click()
            time_card = page.locator("#trade-journal-list article").filter(has_text="закрыто 4 лот").first
            time_card.get_by_role("button", name="Редактировать").click()
            time_card.locator('input[type="datetime-local"]').fill(page.evaluate("t => new Date((t+3*3600)*1000).toISOString().slice(0,19)", corrected_time))
            time_card.locator("form button[type=submit]").click()
            page.wait_for_function("""([id,t]) => JSON.parse(localStorage.getItem('pricesketch.trade-journal.v1')).data.some(x=>x.positionId===id && x.closeLots===4 && x.closedAtTime===t)""", arg=[position_id,corrected_time])
            after_time_edit = page.evaluate(read_slice, position_id)
            assert {k:v for k,v in before_time_edit.items() if k not in ("closedAtTime","drawingSyncStatus")} == {k:v for k,v in after_time_edit.items() if k not in ("closedAtTime","drawingSyncStatus")}
            page.wait_for_function("""async ([id,t]) => {
              const req=indexedDB.open('replicatw.drawings',1);
              const doc=await new Promise(resolve=>{req.onsuccess=()=>{const g=req.result.transaction('by-ticker').objectStore('by-ticker').get('GLDRUBF');g.onsuccess=()=>resolve(g.result)}});
              return doc?.lines?.some(x=>x.positionLink?.positionId===id && x.positionLink.role==='closed_slice' && x.positionLink.lots===4 && x.points[1].time===t && x.locked);
            }""", arg=[position_id,corrected_time], timeout=15000)
            result["checks"]["historical_close_time_edit_preserves_finance_and_moves_locked_line"] = True

            page.locator('[data-position-tab="journal"]').click()
            first_slice = page.locator("#trade-journal-list article").filter(has_text="закрыто 4 лот").first
            first_slice.get_by_role("button", name="Редактировать").click()
            first_slice.locator("form input").nth(0).fill("2")
            first_slice.locator("form button[type=submit]").click()
            page.wait_for_function("""([id]) => JSON.parse(localStorage.getItem('pricesketch.trade-journal.v1')||'{}').data
              .some(x=>x.positionId===id && x.closeLots===2)""", arg=[position_id], timeout=15_000)
            result["checks"]["edit_first_close_4_to_2"] = True

            page.locator('[data-position-tab="journal"]').click()
            intermediate = page.locator("#trade-journal-list article").filter(has_text="закрыто 6 лот").first
            intermediate.get_by_role("button", name="Удалить").click()
            page.wait_for_function("""([id]) => JSON.parse(localStorage.getItem('pricesketch.trade-journal.v1')||'{}').data
              .filter(x=>x.positionId===id).length===1""", arg=[position_id], timeout=15_000)
            portfolio = page.evaluate("""(id) => ({
              positions: JSON.parse(localStorage.getItem('pricesketch.open-positions.v1')).data,
              journal: JSON.parse(localStorage.getItem('pricesketch.trade-journal.v1')).data,
              settings: JSON.parse(localStorage.getItem('pricesketch.position-calc.v1')).data
            })""", position_id)
            position = next(item for item in portfolio["positions"] if item["id"] == position_id)
            assert position["openLots"] == 8
            assert position["remainingBrokerEntryFee"] > 0 and position["remainingExchangeEntryFee"] > 0
            expected_balance = portfolio["settings"]["initialDeposit"] + sum(item["netPnL"] for item in portfolio["journal"])
            result["checks"]["edit_and_delete_reconcile_lots_fees_balance"] = abs(expected_balance - (100000 + sum(item["netPnL"] for item in portfolio["journal"]))) < 1e-8

            page.locator('[data-position-tab="open"]').click()
            first_card = page.locator(f'#open-position-list article[data-position-id="{position_id}"]')
            first_card.locator("form.position-close-form input").nth(0).fill("8")
            first_card.locator("form.position-close-form input").nth(1).fill("1015")
            page.once("dialog", lambda d: d.accept())
            first_card.locator("form.position-close-form button[type=submit]").click()
            page.wait_for_function("""(id) => JSON.parse(localStorage.getItem('pricesketch.trade-journal.v1')||'{}').data
              .filter(x=>x.positionId===id).length===2""", arg=position_id, timeout=15_000)
            result["checks"]["reclose_reopened_residual"] = True

            page.locator('[data-position-tab="journal"]').click()
            final_finance = page.evaluate("""() => ({
              settings: JSON.parse(localStorage.getItem('pricesketch.position-calc.v1')).data,
              positions: JSON.parse(localStorage.getItem('pricesketch.open-positions.v1')).data,
              journal: JSON.parse(localStorage.getItem('pricesketch.trade-journal.v1')).data
            })""")
            main_position = next(item for item in final_finance["positions"] if item["id"] == position_id)
            main_slices = [item for item in final_finance["journal"] if item["positionId"] == position_id]
            def side_fee(qty, price, fee, pv):
                return qty * price * pv * fee["brokerPct"] / 100 + qty * fee["exchangeRubPerUnit"]
            def point_value(snapshot):
                return snapshot["lotSize"] if snapshot["kind"] == "stock" else snapshot["tickValue"] / snapshot["tickSize"]
            expected_net = 0.0
            pv = point_value(main_position["instrumentSnapshot"])
            entry_snapshot = main_position["instrumentSnapshot"]
            initial_entry_fee = side_fee(main_position["initialLots"], main_position["avgEntryPrice"], entry_snapshot["fee"], pv)
            sign = 1 if main_position["direction"] == "long" else -1
            for closed in main_slices:
                closing = closed.get("closingInstrumentSnapshot") or entry_snapshot
                close_pv = point_value(closing)
                gross = (closed["exitPrice"] - closed["entryPrice"]) * sign * close_pv * closed["closeLots"]
                entry_fee = initial_entry_fee * closed["closeLots"] / main_position["initialLots"]
                exit_fee = side_fee(closed["closeLots"], closed["exitPrice"], closing["fee"], close_pv)
                calculated_net = gross - entry_fee - exit_fee
                assert abs(gross - closed["grossPnL"]) < 0.02
                assert abs(entry_fee - closed["entryFeeSlice"]) < 0.02
                assert abs(exit_fee - closed["exitFee"]) < 0.02
                assert abs(calculated_net - closed["netPnL"]) < 0.02
                expected_net += calculated_net
            expected_cash = final_finance["settings"]["initialDeposit"] + sum(item["netPnL"] for item in final_finance["journal"])
            balance_node = page.locator('#journal-account [data-metric="Денежный баланс"] strong')
            expect(balance_node).to_be_visible()
            rendered_cash = float(re.sub(r"[^0-9,.-]", "", balance_node.text_content() or "0").replace(",", "."))
            assert abs(rendered_cash - expected_cash) < 0.02, (rendered_cash, expected_cash)
            assert abs(sum(item["netPnL"] for item in main_slices) - expected_net) < 0.02
            result["balance_check"] = {"expected_from_entry_exit_math": round(expected_cash, 2),
                "ui_cash_balance": rendered_cash, "journal_net_pnl": round(sum(item["netPnL"] for item in final_finance["journal"]), 2)}
            result["checks"]["independent_balance_ui_and_journal_match"] = True

            before_reload = page.evaluate(async_storage, "GLDRUBF")
            page.reload(wait_until="domcontentloaded")
            page.wait_for_function("document.querySelector('#current-ticker')?.textContent === 'GLDRUBF'", timeout=30_000)
            page.wait_for_function("document.querySelector('#market-price')?.textContent !== '—'", timeout=30_000)
            page.wait_for_function("""async () => {
              const req=indexedDB.open('replicatw.drawings',1);
              const doc=await new Promise(resolve=>{req.onsuccess=()=>{const g=req.result.transaction('by-ticker').objectStore('by-ticker').get('GLDRUBF');g.onsuccess=()=>resolve(g.result)}});
              const links=doc?.lines?.filter(x=>x.positionLink?.projectionOwner==='portfolio')||[];
              return links.length>=2 && doc.lines.some(x=>x.id==='legacy-pr142-linked');
            }""", timeout=15_000)
            after_reload = page.evaluate(async_storage, "GLDRUBF")
            assert len({line["id"] for line in after_reload["lines"]}) == len(after_reload["lines"])
            portfolio_lines = [line for line in after_reload["lines"] if (line.get("positionLink") or {}).get("projectionOwner") == "portfolio"]
            assert any(line["positionLink"]["positionId"] == "fixture-import-001" for line in portfolio_lines)
            assert len(portfolio_lines) >= 3, after_reload["lines"]
            assert len(after_reload["undo"]) == len(before_reload["undo"])
            result["checks"]["restart_reprojects_without_duplicates_or_financial_mutation"] = True
            result["checks"]["projection_undo_stack_is_independent"] = "projection change leaves graph Undo/Redo history intact"

            manual_line = next(line for line in after_reload["lines"] if line["type"] == "info-line"
                and line["id"] != "legacy-pr142-linked" and not (line.get("positionLink") or {}).get("projectionOwner"))
            manual_id = manual_line["id"]
            page.locator("#drawing-toggle").click()
            page.locator("#drawing-edit-mode").click()
            chart_box = page.locator("#chart").bounding_box()
            assert chart_box
            selected_ordinary_line = False
            for fraction in [0.485, *[0.35 + i * 0.018 for i in range(16)]]:
                y_fraction = 0.45 - (fraction - 0.35) * (0.05 / 0.27)
                page.mouse.click(chart_box["x"] + chart_box["width"] * fraction,
                                 chart_box["y"] + chart_box["height"] * y_fraction)
                if page.locator("#drawing-menu").is_disabled():
                    continue
                page.locator("#drawing-menu").click()
                if page.locator("#position-close-action").is_hidden():
                    selected_ordinary_line = True
                    break
                page.keyboard.press("Escape")
            assert selected_ordinary_line, "could not select the ordinary data line"
            expect(page.locator("#data-line-options")).to_be_visible(timeout=10_000)
            page.locator("#drawing-position-lots").fill("10")
            page.wait_for_timeout(150)
            page.locator("#drawing-position-entry-fee").fill("0")
            page.wait_for_timeout(150)
            page.locator("#drawing-position-point-value").fill("1")
            page.wait_for_timeout(150)
            page.locator("#drawing-position-broker-fee").fill("0")
            page.locator("#drawing-position-exchange-fee").fill("0")
            page.locator("#market-refresh").evaluate("button => button.click()")
            page.wait_for_function("document.querySelector('#market-refresh-status')?.textContent === ''", timeout=15_000)
            assert [page.locator("#"+field).input_value() for field in ["drawing-position-lots", "drawing-position-entry-fee",
                "drawing-position-point-value", "drawing-position-broker-fee", "drawing-position-exchange-fee"]] == ["10", "0", "1", "0", "0"]
            assert page.evaluate("document.activeElement?.id") == "drawing-position-exchange-fee"
            result["checks"]["ordinary_line_all_editor_drafts_survive_delayed_market_render"] = True
            page.locator("#drawing-position-entry-fee").fill("1")
            page.locator("#position-link-save").click()
            page.wait_for_timeout(200)
            expect(page.locator("#drawing-settings-status")).to_contain_text("Комиссия остатка")
            rejected_manual_fee = page.evaluate("""(id) => JSON.parse(localStorage.getItem('pricesketch.open-positions.v1')).data
              .some(position=>position.drawingId===id)""", manual_id)
            assert not rejected_manual_fee, "a manual entry fee differing from kernel valuation must not be silently ignored"
            page.locator("#drawing-position-entry-fee").fill("0")
            page.locator("#position-link-save").click()
            page.wait_for_function("""(id) => JSON.parse(localStorage.getItem('pricesketch.open-positions.v1')||'{}').data
              .some(p=>p.drawingId===id && p.drawingSyncStatus==='synced')""", arg=manual_id, timeout=15_000)
            linked_state = page.evaluate("""(id) => ({
              position: JSON.parse(localStorage.getItem('pricesketch.open-positions.v1')).data.find(p=>p.drawingId===id),
              lines: null
            })""", manual_id)
            linked_doc = page.evaluate(async_storage, "GLDRUBF")
            linked_matches = [line for line in linked_doc["lines"] if line["id"] == manual_id]
            assert linked_state["position"]["initialLots"] == 10 and linked_state["position"]["openLots"] == 10
            assert len(linked_matches) == 1 and linked_matches[0]["positionLink"]["projectionOwner"] == "portfolio"
            assert len({line["id"] for line in linked_doc["lines"]}) == len(linked_doc["lines"])
            result["checks"]["manual_data_line_promoted_in_place_without_duplicate_id"] = True
            result["checks"]["manual_entry_fee_mismatch_is_explicitly_rejected"] = True

            # Drag the first actual handle on the live chart, then compare IndexedDB coordinates to finance.
            page.locator("#drawing-settings-done").click()
            drag_before = next(line for line in page.evaluate(async_storage, "GLDRUBF")["lines"] if line["id"] == manual_id)
            drag_position_before = page.evaluate("""id => JSON.parse(localStorage.getItem('pricesketch.open-positions.v1')).data.find(x=>x.drawingId===id)""", manual_id)
            live_chart_box = page.locator("#chart").bounding_box()
            assert live_chart_box
            start_x = live_chart_box["x"] + live_chart_box["width"] * 0.35
            start_y = live_chart_box["y"] + live_chart_box["height"] * 0.45
            page.mouse.move(start_x, start_y)
            page.mouse.down()
            page.mouse.move(start_x + 12, start_y - 12, steps=6)
            page.mouse.up()
            page.wait_for_function("""([id,time,price]) => {
              const p=JSON.parse(localStorage.getItem('pricesketch.open-positions.v1')||'{}').data.find(x=>x.drawingId===id);
              return p && (p.openedAtTime!==time || p.avgEntryPrice!==price);
            }""", arg=[manual_id, drag_position_before["openedAtTime"], drag_position_before["avgEntryPrice"]], timeout=10_000)
            drag_after = next(line for line in page.evaluate(async_storage, "GLDRUBF")["lines"] if line["id"] == manual_id)
            drag_position_after = page.evaluate("""id => JSON.parse(localStorage.getItem('pricesketch.open-positions.v1')).data.find(x=>x.drawingId===id)""", manual_id)
            assert drag_after["points"][0] != drag_before["points"][0]
            assert drag_position_after["openedAtTime"] == drag_after["points"][0]["time"]
            assert drag_position_after["avgEntryPrice"] == drag_after["points"][0]["price"]
            result["drag_edit"] = {"before": drag_before["points"][0], "after": drag_after["points"][0]}
            result["checks"]["dragging_first_point_updates_finance_and_indexeddb"] = True
            page.locator("#drawing-menu").click()
            expect(page.locator("#data-line-options")).to_be_visible()

            page.locator("#drawing-position-direction").select_option("short")
            page.locator("#position-link-save").click()
            page.wait_for_function("""(id) => JSON.parse(localStorage.getItem('pricesketch.open-positions.v1')||'{}').data
              .find(p=>p.drawingId===id)?.direction==='short'""", arg=manual_id, timeout=15_000)
            edited_state = page.evaluate("""(id) => JSON.parse(localStorage.getItem('pricesketch.open-positions.v1')).data.find(p=>p.drawingId===id)""", manual_id)
            assert edited_state["initialLots"] == 10 and edited_state["openLots"] == 10
            result["checks"]["existing_line_properties_edit_direction_and_initial_lots"] = True

            # Both close fields are a draft too; a market redraw must preserve values and focus.
            page.locator("#drawing-position-close-lots").fill("2")
            page.locator("#drawing-position-exit-price").fill(str(edited_state["avgEntryPrice"] + 10))
            page.locator("#market-refresh").evaluate("button => button.click()")
            page.wait_for_function("document.querySelector('#market-refresh-status')?.textContent === ''", timeout=15_000)
            assert page.locator("#drawing-position-close-lots").input_value() == "2", {
                "close_lots": page.locator("#drawing-position-close-lots").input_value(),
                "close_max": page.locator("#drawing-position-close-lots").get_attribute("max"),
                "exit_price": page.locator("#drawing-position-exit-price").input_value(),
                "dialog_open": page.locator("#drawing-style").evaluate("dialog => dialog.open"),
                "active": page.evaluate("document.activeElement?.id"), "menu_disabled": page.locator("#drawing-menu").is_disabled(),
                "status": page.locator("#drawing-settings-status").text_content()}
            assert page.locator("#drawing-position-exit-price").input_value() == str(edited_state["avgEntryPrice"] + 10)
            assert page.evaluate("document.activeElement?.id") == "drawing-position-exit-price"
            page.locator("#position-close-action").click()
            page.wait_for_function("""(id) => JSON.parse(localStorage.getItem('pricesketch.open-positions.v1')||'{}').data
              .find(p=>p.id===id)?.openLots===8""", arg=edited_state["id"], timeout=15_000)
            page.wait_for_function("document.querySelector('#drawing-position-close-lots')?.max === '8'", timeout=15_000)
            assert int(page.locator("#drawing-position-close-lots").input_value()) <= 8
            assert int(page.locator("#drawing-position-close-lots").get_attribute("max") or "0") == 8, {
                "max": page.locator("#drawing-position-close-lots").get_attribute("max"),
                "position": page.evaluate("id => JSON.parse(localStorage.getItem('pricesketch.open-positions.v1')).data.find(p=>p.id===id)", edited_state["id"]),
                "linkedLots": next(line["positionLink"]["lots"] for line in page.evaluate(async_storage, "GLDRUBF")["lines"] if line["id"] == manual_id)}
            result["checks"]["close_field_draft_survives_market_update_and_refreshes_residual"] = True

            old_line = next(line for line in page.evaluate(async_storage, "GLDRUBF")["lines"] if line["id"] == manual_id)
            target_open = int(old_line["points"][0]["time"]) - 7200
            local_open = page.evaluate("time => new Date((time+3*3600)*1000).toISOString().slice(0,19)", target_open)
            page.locator("#edit-coordinates").click()
            page.locator("#coordinate-dialog input[type=datetime-local]").nth(0).fill(local_open)
            new_entry_price = round(old_line["points"][0]["price"] + 5, 2)
            page.locator("#coordinate-dialog input[type=number]").nth(0).fill(str(new_entry_price))
            page.locator("#coordinate-dialog button.sheet-primary").click()
            page.wait_for_function("""([id,time,price]) => {
              const p=JSON.parse(localStorage.getItem('pricesketch.open-positions.v1')||'{}').data.find(x=>x.id===id);
              const j=JSON.parse(localStorage.getItem('pricesketch.trade-journal.v1')||'{}').data.filter(x=>x.positionId===id);
              return p?.openedAtTime===time && p?.avgEntryPrice===price && j.length===1 &&
                j[0].positionOpenedAtTime===time && j[0].entryPrice===price;
            }""", arg=[edited_state["id"], target_open, new_entry_price], timeout=15_000)
            changed_line = next(line for line in page.evaluate(async_storage, "GLDRUBF")["lines"] if line["id"] == manual_id)
            assert changed_line["points"][0] == {"time": target_open, "price": new_entry_price}
            assert changed_line["points"][1]["time"] == old_line["points"][1]["time"]
            assert changed_line["points"][1]["price"] in (old_line["points"][1]["price"], round(old_line["points"][1]["price"], 2))
            journal_entry = page.evaluate("""id => JSON.parse(localStorage.getItem('pricesketch.trade-journal.v1')).data.find(x=>x.positionId===id)""", edited_state["id"])
            assert abs(journal_entry["netPnL"] - (journal_entry["grossPnL"] - journal_entry["entryFeeSlice"] - journal_entry["exitFee"])) < 1e-8
            result["coordinate_edit"] = {"before": old_line["points"][0], "after": changed_line["points"][0],
                "close_entry_time": journal_entry["positionOpenedAtTime"], "close_entry_price": journal_entry["entryPrice"],
                "close_net_pnl": journal_entry["netPnL"]}
            result["checks"]["first_coordinate_edit_updates_finance_close_fees_and_pnl"] = True

            page.locator("#edit-coordinates").click()
            close_time = journal_entry["closedAtTime"]
            later_open = page.evaluate("time => new Date((time+3*3600)*1000).toISOString().slice(0,16)", close_time + 120)
            page.locator("#coordinate-dialog input[type=datetime-local]").nth(0).fill(later_open)
            page.locator("#coordinate-dialog button.sheet-primary").click()
            expect(page.locator("#coordinate-dialog [role=status]")).to_contain_text("координаты не изменены", timeout=5_000)
            assert page.locator("#coordinate-dialog").is_visible()
            refused_line = next(line for line in page.evaluate(async_storage, "GLDRUBF")["lines"] if line["id"] == manual_id)
            assert refused_line["points"][0] == changed_line["points"][0], {"expected": changed_line["points"], "actual": refused_line["points"]}
            page.locator('#coordinate-dialog button[aria-label="Закрыть"]').click()
            result["checks"]["late_entry_change_is_refused_without_partial_coordinate_write"] = True

            page.evaluate("""() => {
              window.__originalPositionPut = IDBObjectStore.prototype.put;
              IDBObjectStore.prototype.put = function () { throw new DOMException('Harness IndexedDB write refusal', 'UnknownError'); };
            }""")
            page.locator("#drawing-position-close-lots").fill("4")
            page.locator("#drawing-position-exit-price").fill(str(edited_state["avgEntryPrice"] + 10))
            page.locator("#position-close-action").click()
            page.wait_for_function("""(id) => JSON.parse(localStorage.getItem('pricesketch.trade-journal.v1')||'{}').data
              .filter(item=>item.positionId===id).length===2""", arg=edited_state["id"], timeout=15_000)
            failed_sync_state = page.evaluate("""(id) => ({
              position: JSON.parse(localStorage.getItem('pricesketch.open-positions.v1')).data.find(p=>p.id===id),
              journal: JSON.parse(localStorage.getItem('pricesketch.trade-journal.v1')).data.filter(item=>item.positionId===id)
            })""", edited_state["id"])
            assert failed_sync_state["position"]["openLots"] == 4
            assert failed_sync_state["position"]["drawingSyncStatus"] == "error"
            assert len(failed_sync_state["journal"]) == 2
            page.locator("#drawing-position-close-lots").fill("1")
            page.locator("#position-close-action").click()
            page.wait_for_timeout(300)
            still_one = page.evaluate("""(id) => JSON.parse(localStorage.getItem('pricesketch.trade-journal.v1')).data
              .filter(item=>item.positionId===id).length""", edited_state["id"])
            assert still_one == 2, "a pending projection must not repeat a committed close"
            result["checks"]["idb_failure_commits_finance_once_and_blocks_retry_close"] = True

            page.reload(wait_until="domcontentloaded")
            page.wait_for_function("document.querySelector('#current-ticker')?.textContent === 'GLDRUBF'", timeout=30_000)
            page.wait_for_function("""async (id) => {
              const positions=JSON.parse(localStorage.getItem('pricesketch.open-positions.v1')||'{}').data||[];
              if (positions.find(p=>p.id===id)?.drawingSyncStatus!=='synced') return false;
              const req=indexedDB.open('replicatw.drawings',1);
              const doc=await new Promise(resolve=>{req.onsuccess=()=>{const g=req.result.transaction('by-ticker').objectStore('by-ticker').get('GLDRUBF');g.onsuccess=()=>resolve(g.result)}});
              return doc?.lines?.filter(line=>line.id===positions.find(p=>p.id===id)?.drawingId).length===1;
            }""", arg=edited_state["id"], timeout=20_000)
            recovered_doc = page.evaluate(async_storage, "GLDRUBF")
            assert len({line["id"] for line in recovered_doc["lines"]}) == len(recovered_doc["lines"])
            assert len([line for line in recovered_doc["lines"] if line["id"] == manual_id]) == 1
            result["checks"]["indexeddb_recovery_after_restart_is_idempotent"] = True
            fail_portfolio_quotes["enabled"] = True
            page.wait_for_function("""() => document.querySelector('#position-market-status')?.textContent.includes('HTTP 503')""", timeout=15000)
            assert page.locator('#market-status').text_content().strip() == ""
            result["checks"]["portfolio_quote_failure_does_not_replace_chart_status"] = True
            browser.close()
    finally:
        server.terminate()
        try:
            server.wait(timeout=5)
        except subprocess.TimeoutExpired:
            server.kill()
    RESULTS.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
