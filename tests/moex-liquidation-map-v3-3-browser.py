"""Real Chromium smoke test for the isolated MOEX V3.3 liquidation map."""
import json, subprocess, sys, time
from pathlib import Path
from playwright.sync_api import expect, sync_playwright
ROOT=Path(__file__).resolve().parents[1]
URL="http://127.0.0.1:4179/public/moex-margin-map-v3/index.html"
OUT=ROOT/"test-results"; OUT.mkdir(exist_ok=True)
def rec(code,date,lf,sf,lj,sj,dlf,dsf,dlj,dsj):
 return {"date":date,"secId":code,"longFiz":lf,"shortFiz":sf,"longJur":lj,"shortJur":sj,
 "longTotal":lf+lj,"shortTotal":sf+sj,"openInterest":lf+lj,"cohortsComplete":True,
 "oiChangeLongFiz":dlf,"oiChangeShortFiz":dsf,"oiChangeLongJur":dlj,"oiChangeShortJur":dsj}
def main():
 server=subprocess.Popen([sys.executable,"-m","http.server","4179","--bind","127.0.0.1"],cwd=ROOT,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
 try:
  import urllib.request
  for _ in range(80):
   if server.poll() is not None: raise RuntimeError("static server exited")
   try: urllib.request.urlopen(URL,timeout=1).close(); break
   except OSError: time.sleep(.15)
  else: raise RuntimeError("static server did not start")
  with sync_playwright() as pw:
   browser=pw.chromium.launch(headless=True)
   try:
    for width,height,label in ((390,844,"mobile"),(1280,900,"desktop")):
     page=browser.new_page(viewport={"width":width,"height":height})
     errors=[]; page.on("pageerror",lambda e:errors.append(str(e)))
     def mock(route):
      url=route.request.url
      code=next((c for c in ("IMOEXF","CNYRUBF","USDRUBF") if c in url),"IMOEXF")
      if url.endswith("/2025.json"): payload={"version":2,"records":[]}
      elif url.endswith("/2026.json"): payload={"version":2,"records":[rec(code,"2026-12-28",100,100,50,50,0,0,0,0),rec(code,"2026-12-29",110,107,52,55,10,5,2,3)]}
      elif "candles.json" in url:
       base={"IMOEXF":2170,"CNYRUBF":12.3,"USDRUBF":82}[code]
       payload={"candles":{"columns":["begin","open","high","low","close","volume"],"data":[["2026-12-28 18:45:00",base,base+1,base-1,base,100],["2026-12-29 18:45:00",base+1,base+2,base,base+1,110]]}}
      else: route.continue_(); return
      route.fulfill(status=200,content_type="application/json",body=json.dumps(payload))
     page.route("**/raw.githubusercontent.com/**",mock); page.route("**/iss.moex.com/**",mock)
     page.goto(URL,wait_until="domcontentloaded")
     expect(page.locator("#status")).to_contain_text("ГО на 2026-12-29",timeout=15000)
     expect(page.locator("#heading")).to_contain_text("IMOEXF")
     expect(page.locator("#heat")).to_contain_text("ТЕКУЩАЯ")
     expect(page.locator("#below")).to_contain_text("Физлица")
     expect(page.locator("#below")).to_contain_text("базовый остаток")
     page.locator("#cohort").select_option("jur")
     expect(page.locator("#below")).to_contain_text("Юрлица")
     expect(page.locator("#below")).not_to_contain_text("Физлица")
     page.locator("#cohort").select_option("all"); page.locator("#zoom").select_option("5")
     expect(page.locator("#heat")).to_contain_text("Нет уровней в выбранном ценовом диапазоне")
     page.locator("#zoom").select_option("20"); page.locator('[data-code="CNYRUBF"]').click()
     expect(page.locator("#heading")).to_contain_text("CNYRUBF")
     page.locator('[data-code="USDRUBF"]').click(); expect(page.locator("#heading")).to_contain_text("USDRUBF")
     m=page.evaluate("() => ({w:innerWidth,doc:document.documentElement.scrollWidth,svg:document.querySelector('#heat').getBoundingClientRect().toJSON()})")
     assert m["doc"]<=m["w"]+1,m
     assert m["svg"]["width"]>0 and m["svg"]["height"]>0,m
     page.screenshot(path=str(OUT/f"moex-v3-3-{label}.png"),full_page=True)
     if errors: raise AssertionError(f"{label}: {errors}")
     print(f"PASS {label}: cohorts, baseline, zoom, instruments, no overflow")
     page.close()
   finally: browser.close()
 finally:
  server.terminate()
  try: server.wait(timeout=5)
  except subprocess.TimeoutExpired: server.kill()
if __name__=="__main__": main()
