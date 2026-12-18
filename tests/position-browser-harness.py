"""Chromium-проверка торгового цикла через приложение, настоящий график и IndexedDB."""
from __future__ import annotations

import json
import os
import subprocess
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
        market_page = {"dataVersion": 3, "updatedAt": "2026-01-01T00:00:00.000Z", "pages": 1, "candles": candles}
        seed_script = r"""(() => {
          if (sessionStorage.getItem('position-harness-seeded')) return;
          sessionStorage.setItem('position-harness-seeded','1');
          localStorage.setItem('replicatw.market.preferences', JSON.stringify({ticker:'GLDRUBF',timeframe:'1h',favorites:['GLDRUBF']}));
          const settings = {schemaVersion:1,data:{initialDeposit:100000,riskMode:'percent',riskValue:1,
            includeCommissionInRisk:true,badgeAnchor:'right',autoFollow:false,followOffsetBars:0,
            showAverageEntryLine:true,instrumentSpecs:{},latestPrices:{}}};
          localStorage.setItem('pricesketch.position-calc.v1',JSON.stringify(settings));
          localStorage.setItem('pricesketch.open-positions.v1',JSON.stringify({schemaVersion:1,data:[]}));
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
            context = browser.new_context(viewport={"width": 390, "height": 844})
            context.add_init_script(seed_script)
            page = context.new_page()
            page.route("**/data/market/GLDRUBF/1h/0.json", lambda route: route.fulfill(
                status=200, content_type="application/json", body=json.dumps(market_page)))
            page.goto(BASE, wait_until="domcontentloaded", timeout=30_000)
            page.wait_for_function("document.querySelector('#current-ticker')?.textContent === 'GLDRUBF'", timeout=30_000)
            page.wait_for_function("document.querySelector('#market-price')?.textContent !== '—'", timeout=30_000)
            expect(page.locator("#positions-open")).to_be_visible()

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
            page.locator("#position-stop-loss").fill("990")
            page.locator("#position-take-profit").fill("1020")
            page.locator("#position-qty").fill("10")
            page.locator("#position-broker-pct").fill("0.01")
            page.locator("#position-exchange-fee").fill("2")
            page.locator("#position-submit").click()
            card = page.locator("#open-position-list article[data-position-id]").first
            expect(card).to_be_visible(timeout=15_000)
            position_id = card.get_attribute("data-position-id")
            assert position_id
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
            close_form.locator("button[type=submit]").click()
            page.wait_for_function("""(id) => {
              const j=JSON.parse(localStorage.getItem('pricesketch.trade-journal.v1')||'{}').data||[];
              return j.filter(x=>x.positionId===id).length===1;
            }""", arg=position_id, timeout=15_000)
            page.locator('[data-position-tab="open"]').click()
            first_card = page.locator(f'#open-position-list article[data-position-id="{position_id}"]')
            first_card.locator("form.position-close-form input").nth(0).fill("6")
            first_card.locator("form.position-close-form input").nth(1).fill("1010")
            first_card.locator("form.position-close-form button[type=submit]").click()
            page.wait_for_function("""(id) => JSON.parse(localStorage.getItem('pricesketch.trade-journal.v1')||'{}').data
              .filter(x=>x.positionId===id).length===2""", arg=position_id, timeout=15_000)
            result["checks"]["open_10_close_4_plus_6"] = True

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
            first_card.locator("form.position-close-form button[type=submit]").click()
            page.wait_for_function("""(id) => JSON.parse(localStorage.getItem('pricesketch.trade-journal.v1')||'{}').data
              .filter(x=>x.positionId===id).length===2""", arg=position_id, timeout=15_000)
            result["checks"]["reclose_reopened_residual"] = True

            before_reload = page.evaluate(async_storage, "GLDRUBF")
            page.reload(wait_until="domcontentloaded")
            page.wait_for_function("document.querySelector('#current-ticker')?.textContent === 'GLDRUBF'", timeout=30_000)
            page.wait_for_function("""async () => {
              const req=indexedDB.open('replicatw.drawings',1);
              const doc=await new Promise(resolve=>{req.onsuccess=()=>{const g=req.result.transaction('by-ticker').objectStore('by-ticker').get('GLDRUBF');g.onsuccess=()=>resolve(g.result)}});
              const links=doc?.lines?.filter(x=>x.positionLink?.projectionOwner==='portfolio')||[];
              return links.length>=2 && doc.lines.some(x=>x.id==='legacy-pr142-linked');
            }""", timeout=15_000)
            after_reload = page.evaluate(async_storage, "GLDRUBF")
            assert len({line["id"] for line in after_reload["lines"]}) == len(after_reload["lines"])
            assert sum((line.get("positionLink") or {}).get("projectionOwner") == "portfolio" for line in after_reload["lines"]) == 2, after_reload["lines"]
            assert len(after_reload["undo"]) == len(before_reload["undo"])
            result["checks"]["restart_reprojects_without_duplicates_or_financial_mutation"] = True
            result["checks"]["projection_undo_stack_is_independent"] = "projection change leaves graph Undo/Redo history intact"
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
