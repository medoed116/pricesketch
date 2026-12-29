"""Real-browser smoke tests for the MOEX V3.2 positioning page."""
import datetime
import json
import subprocess
import sys
import time
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
URL = "http://127.0.0.1:4179/public/moex-margin-map-v3-2/index.html"
DATA = "https://raw.githubusercontent.com/medoed116/pricesketch/data/moex-positioning-v3-2/positioning.json"

def fixture(checked_at=None):
    checked_at = checked_at or datetime.datetime.now(datetime.timezone.utc).isoformat()
    rows = {
      "IMOEXF": ("IMOEX", "Индекс МосБиржи", 877264, 712411, 105571, 270424, 982835),
      "CNYRUBF": ("CNY", "Юань / рубль", 5160623, 475426, 14496456, 19181653, 19657079),
      "USDRUBF": ("Si", "Доллар / рубль", 1588341, 77391, 2453734, 3964684, 4042075)
    }
    instruments = {}
    for code, (asset, label, lf, sf, lj, sj, total) in rows.items():
        instruments[code] = {"secId": code, "assetCode": asset, "label": label,
            "tradedAt": "2026-12-29 20:01:00", "longFiz": lf, "shortFiz": sf,
            "longJur": lj, "shortJur": sj, "total": total,
            "grossSides": total * 2, "longTotal": total, "shortTotal": total}
    return {"version": 1, "method": "moex-open-position-online-v1",
            "checkedAt": checked_at, "sourceUpdate": "2026-12-29 20:01:00 MSK",
            "instruments": instruments}

def main():
    server = subprocess.Popen([sys.executable, "-m", "http.server", "4179", "--bind", "127.0.0.1"],
        cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        import urllib.request
        for _ in range(80):
            try:
                urllib.request.urlopen(URL, timeout=1).close()
                break
            except OSError:
                time.sleep(.15)
        else:
            raise RuntimeError("static server did not start")
        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True)
            try:
                for width, height, name in ((390, 844, "mobile"), (1280, 900, "desktop")):
                    page = browser.new_page(viewport={"width": width, "height": height})
                    errors = []
                    page.on("pageerror", lambda error: errors.append(str(error)))
                    payload = {"value": fixture()}
                    page.route(DATA + "**", lambda route: route.fulfill(status=200,
                        content_type="application/json", body=json.dumps(payload["value"], ensure_ascii=False)))
                    page.goto(URL, wait_until="domcontentloaded")
                    expect(page.locator("#status")).to_contain_text("Данные MOEX", timeout=10000)
                    expect(page.locator("#total")).to_contain_text("982")
                    expect(page.locator("#chart .group")).to_have_count(2)
                    page.locator('[data-code="CNYRUBF"]').click()
                    expect(page.locator("#instrumentTitle")).to_contain_text("CNYRUBF")
                    expect(page.locator("#total")).to_contain_text("19")
                    dims = page.evaluate("({width:innerWidth,scroll:document.documentElement.scrollWidth})")
                    assert dims["scroll"] <= dims["width"] + 1, dims
                    assert not errors, errors
                    print(f"PASS {name}: live data, tabs, groups, no overflow")
                    page.close()
                page = browser.new_page(viewport={"width":390,"height":844})
                stale = fixture((datetime.datetime.now(datetime.timezone.utc)-datetime.timedelta(minutes=26)).isoformat())
                page.route(DATA + "**", lambda route: route.fulfill(status=200,
                    content_type="application/json", body=json.dumps(stale)))
                page.goto(URL, wait_until="domcontentloaded")
                expect(page.locator("#status")).to_contain_text("Снимок устарел", timeout=10000)
                print("PASS stale snapshot rejection")
                page.close()
                page = browser.new_page(viewport={"width":390,"height":844})
                invalid = fixture()
                invalid["instruments"]["IMOEXF"]["longFiz"] += 1
                page.route(DATA + "**", lambda route: route.fulfill(status=200,
                    content_type="application/json", body=json.dumps(invalid)))
                page.goto(URL, wait_until="domcontentloaded")
                expect(page.locator("#status")).to_contain_text("Некорректные данные IMOEXF", timeout=10000)
                print("PASS inconsistent participant totals rejection")
                page.close()

                page = browser.new_page(viewport={"width":390,"height":844})
                responses = {"count": 0}
                def valid_then_unavailable(route):
                    responses["count"] += 1
                    if responses["count"] == 1:
                        route.fulfill(status=200, content_type="application/json",
                            body=json.dumps(fixture(), ensure_ascii=False))
                    else:
                        route.fulfill(status=503, body="temporary source failure")
                page.route(DATA + "**", valid_then_unavailable)
                page.goto(URL, wait_until="domcontentloaded")
                expect(page.locator("#total")).to_contain_text("982", timeout=10000)
                page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
                expect(page.locator("#status")).to_contain_text("HTTP 503", timeout=10000)
                expect(page.locator("#total")).to_have_text("—")
                expect(page.locator("#chart .group")).to_have_count(0)
                print("PASS failed refresh clears previously displayed snapshot")
                page.close()

                # Verify the real browser can read the published JSON cross-origin.
                # Do not assert freshness here: this checks CORS + the published schema,
                # while the page itself owns the 20-minute stale-data rule.
                page = browser.new_page(viewport={"width":390,"height":844})
                page.goto(URL, wait_until="domcontentloaded")
                live = page.evaluate("""async (url) => {
                    const response = await fetch(url + '?cors-check=' + Date.now(), {cache: 'no-store'});
                    if (!response.ok) throw new Error('HTTP ' + response.status);
                    const data = await response.json();
                    const codes = ['IMOEXF', 'CNYRUBF', 'USDRUBF'];
                    for (const code of codes) {
                        const x = data.instruments?.[code];
                        if (!x || x.total !== x.longTotal || x.longTotal !== x.shortTotal ||
                            x.grossSides !== x.longTotal + x.shortTotal ||
                            x.longTotal !== x.longFiz + x.longJur ||
                            x.shortTotal !== x.shortFiz + x.shortJur) {
                            throw new Error('Invalid published snapshot: ' + code);
                        }
                    }
                    return {status: response.status, checkedAt: data.checkedAt, sourceUpdate: data.sourceUpdate};
                }""", DATA)
                assert live["status"] == 200, live
                print(f"PASS real cross-origin snapshot fetch: {live['sourceUpdate']}")
                page.close()
            finally:
                browser.close()
    finally:
        server.terminate()
        try: server.wait(timeout=5)
        except subprocess.TimeoutExpired: server.kill()

if __name__ == "__main__":
    main()
