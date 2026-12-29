"""Real-browser smoke test for the standalone MOEX V3.1 heatmap."""
import datetime
import json
import subprocess
import sys
import time
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
URL = "http://127.0.0.1:4178/public/moex-margin-map-v3/index.html"
ARTIFACTS = ROOT / "test-results"
ARTIFACTS.mkdir(exist_ok=True)

def fixture(checked_at=None):
    checked_at = checked_at or datetime.datetime.now(datetime.timezone.utc).isoformat()
    def item(price, below, above):
        return {"session": "2026-12-29", "referencePrice": price,
                "lastClosedBar": "2026-12-29 12:55", "lastTrade": "2026-12-29 12:56:08",
                "bars": 12, "scenarioOffsetPct": 0.2,
                "zones": {"below": below, "above": above},
                "quality": "provisional-unreconciled"}
    def zone(price, distance, weight):
        return {"price": price, "distancePct": distance, "relativeWeight": weight}
    return {"version": 1, "method": "oi-m5-v3.1-live-scenario", "status": "provisional",
            "checkedAt": checked_at, "instruments": {
                "IMOEXF": item(2179, [zone(2174.642,.2,100), zone(2176.821,.1,49.4)],
                               [zone(2184.4475,.25,100), zone(2186.6265,.35,57.6)]),
                "CNYRUBF": item(12.31, [], []),
                "USDRUBF": item(82.5, [zone(82.37625,.15,100)],
                                [zone(82.70625,.25,100)])}}

def main():
    server = subprocess.Popen([sys.executable, "-m", "http.server", "4178", "--bind", "127.0.0.1"],
                              cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        import urllib.request
        for _ in range(80):
            if server.poll() is not None:
                raise RuntimeError("static server exited")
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
                    page = browser.new_page(viewport={"width": width, "height": height},
                                            device_scale_factor=1)
                    page_errors = []
                    page.on("pageerror", lambda error: page_errors.append(str(error)))
                    state = {"payload": fixture()}
                    def snapshot(route):
                        route.fulfill(status=200, content_type="application/json",
                                      body=json.dumps(state["payload"], ensure_ascii=False))
                    page.route("**/oi-v3-live.json**", snapshot)
                    page.goto(URL, wait_until="domcontentloaded")
                    expect(page.locator("#status")).to_contain_text("Предварительные данные", timeout=10000)
                    expect(page.locator("#reference")).to_contain_text("2")
                    expect(page.locator("#chartTitle")).to_contain_text("IMOEXF")
                    assert page.locator("#heat rect").count() >= 6
                    assert page.locator("#below .zone-row").count() == 2
                    assert page.locator("#above .zone-row").count() == 2
                    page.locator('.instrument[data-code="CNYRUBF"]').click()
                    expect(page.locator("#chartTitle")).to_contain_text("CNYRUBF")
                    expect(page.locator("#reference")).to_contain_text("12")
                    expect(page.locator("#below .empty")).to_be_visible()
                    assert page.locator("#heat text").filter(has_text="Нет рассчитанных зон").count() == 1
                    page.locator('.instrument[data-code="USDRUBF"]').click()
                    expect(page.locator("#chartTitle")).to_contain_text("USDRUBF")
                    expect(page.locator("#below .zone-row")).to_have_count(1)
                    metrics = page.evaluate("""() => ({
                      viewport: innerWidth, document: document.documentElement.scrollWidth,
                      svg: document.querySelector('#heat').getBoundingClientRect().toJSON(),
                      status: document.querySelector('#status').textContent
                    })""")
                    assert metrics["document"] <= metrics["viewport"] + 1, metrics
                    assert metrics["svg"]["width"] > 0 and metrics["svg"]["height"] > 0, metrics
                    page.screenshot(path=str(ARTIFACTS / f"moex-heatmap-{name}.png"), full_page=True)
                    if page_errors:
                        raise AssertionError(f"{name} page errors: {page_errors}")
                    print(f"PASS {name}: live snapshot render, SVG zones, instrument switching, empty zones, no horizontal overflow", flush=True)
                    page.close()

                # A stale snapshot must be rejected visibly, not silently rendered.
                page = browser.new_page(viewport={"width": 390, "height": 844})
                state = {"payload": fixture((datetime.datetime.now(datetime.timezone.utc) -
                                              datetime.timedelta(minutes=26)).isoformat())}
                page.route("**/oi-v3-live.json**", snapshot)
                page.goto(URL, wait_until="domcontentloaded")
                expect(page.locator("#status")).to_contain_text("Снимок устарел", timeout=10000)
                assert page.locator("#heat rect").count() == 0
                print("PASS stale snapshot rejection", flush=True)
                page.close()
            finally:
                browser.close()
    finally:
        server.terminate()
        try:
            server.wait(timeout=5)
        except subprocess.TimeoutExpired:
            server.kill()

if __name__ == "__main__":
    main()
