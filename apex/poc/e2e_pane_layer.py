"""Drawings inside indicator panes: create / render / select+drag / persist across pan (real Chromium)."""
import io, sys
from PIL import Image, ImageChops
from playwright.sync_api import sync_playwright
BASE = "http://localhost:3100/poc/lwc-harness.html"
res = []
def check(n, c, x=""): res.append(bool(c)); print(("PASS " if c else "FAIL ") + n, "" if c else x)
def diff(a, b, box):
    d = ImageChops.difference(a.crop(box).convert("RGB"), b.crop(box).convert("RGB")).convert("L").point(lambda v: 255 if v > 40 else 0)
    return sum(1 for v in d.getdata() if v)
with sync_playwright() as p:
    b = p.chromium.launch(); page = b.new_page(viewport={"width": 1000, "height": 900})
    errs = []; page.on("pageerror", lambda e: errs.append(str(e)))
    page.goto(BASE + "?charts=1"); page.wait_for_selector("[data-testid=lwc-root] canvas"); page.wait_for_timeout(800)
    page.evaluate("window.__lwcDebug.get('c0').setRange(150, 470)"); page.wait_for_timeout(300)
    bx = page.locator("#cell-c0").bounding_box()
    sp = page.evaluate("window.__poc.subPanes.c0")[0]
    top, h = sp["top"], sp["height"]
    print("rsi pane", top, h, "chart", bx["width"], bx["height"])
    pg = lambda x, y: (bx["x"] + x, bx["y"] + y)
    def click(x, y):
        a, c = pg(x, y); page.mouse.move(a, c); page.mouse.down(); page.mouse.up(); page.wait_for_timeout(150)
    def drag(x0, y0, x1, y1):
        a, c = pg(x0, y0); d, e = pg(x1, y1); page.mouse.move(a, c); page.mouse.down(); page.mouse.move(d, e, steps=8); page.mouse.up(); page.wait_for_timeout(250)
    def shot():
        page.mouse.move(990, 890); page.wait_for_timeout(150)
        return Image.open(io.BytesIO(page.screenshot(clip=bx))).convert("RGB")
    events = lambda k: page.evaluate("(k) => window.__poc.events.filter(e => e.ev === k)", k)
    page.evaluate("window.__poc.events.length = 0")
    before = shot()
    page.evaluate("window.__poc.c0.setTool('trendline')"); page.wait_for_timeout(100)
    click(300, top + 25); click(520, top + h - 25)
    ad = events("add")
    check("P1 trendline created with one add event", len(ad) == 1, str(ad)[:200])
    d = ad[0]["d"] if ad else {}
    check("P2 drawing belongs to the RSI pane (paneId is the study id, not 'main')", d.get("paneId") not in (None, "main"), str(d.get("paneId")))
    prices = [pt["price"] for pt in d.get("points", [])]
    check("P3 anchors are RSI values (0..100) from the pane's own scale", len(prices) == 2 and all(0 <= v <= 100 for v in prices) and abs(prices[0] - prices[1]) > 5, str(prices))
    after = shot()
    n_sub = diff(before, after, (0, int(top) + 2, int(bx["width"]) - 70, int(top + h) - 2))
    n_main = diff(before, after, (0, 2, int(bx["width"]) - 70, int(top) - 4))
    check("P4 pixels painted inside the RSI pane", n_sub > 150, str(n_sub))
    check("P5 nothing painted on the price pane", n_main < 40, str(n_main))
    after.save("/tmp/pane_layer_1.png")
    # pan: drawing must stay glued to the same bars
    page.evaluate("window.__poc.events.length = 0")
    drag(150, 120, 230, 120)
    moved = shot(); moved.save("/tmp/pane_layer_2.png")
    n_after_pan = diff(after, moved, (0, int(top) + 2, int(bx["width"]) - 70, int(top + h) - 2))
    check("P6 RSI pane repainted after panning (line still drawn)", n_after_pan > 0)
    # select + drag it: click middle of the line
    page.evaluate("window.__lwcDebug.get('c0').setRange(150, 470)"); page.wait_for_timeout(300)
    page.evaluate("window.__poc.events.length = 0")
    mx, my = 410, top + h / 2
    click(mx, my)
    sel = page.evaluate("window.__poc.c0.getSelected()")
    check("P7 clicking the line inside the pane selects it", sel == d.get("id"), f"{sel} {d.get('id')}")
    drag(mx, my, mx + 40, my + 8)
    up = events("update")
    check("P8 dragging the selected line updates it, still in the RSI pane", up and up[-1]["d"]["paneId"] == d["paneId"], str(up)[:200])
    if up:
        np_ = [pt["price"] for pt in up[-1]["d"]["points"]]
        check("P9 anchors moved", np_ != prices, str(np_))
    # price pane tool still works and gets paneId main
    page.evaluate("window.__poc.events.length = 0"); page.evaluate("window.__poc.c0.setTool('hline')"); page.wait_for_timeout(100)
    click(400, 60)
    ad2 = events("add")
    check("P10 hline on the price pane is still paneId main", ad2 and ad2[0]["d"]["paneId"] == "main", str(ad2)[:200])
    # deleting the indicator drops the layer without errors
    page.evaluate("window.__poc.c0.toggleIndicators(false)"); page.wait_for_timeout(400)
    page.evaluate("window.__poc.c0.toggleIndicators(true)"); page.wait_for_timeout(500)
    check("P11 no page errors while panes are removed and re-created", not errs, str(errs[:2]))
    b.close()
print(f"{sum(res)}/{len(res)} passed"); sys.exit(0 if all(res) else 1)
