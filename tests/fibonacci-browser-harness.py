"""Real DOM and IndexedDB checks in disposable browser contexts; no live account or market data."""
import subprocess
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
BASE = "http://127.0.0.1:4177/pricesketch/"
URL = BASE + "tests/fibonacci-browser-harness.html"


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
                finally:
                    browser.close()
    finally:
        server.terminate()
        server.wait(timeout=15)


if __name__ == "__main__":
    main()
