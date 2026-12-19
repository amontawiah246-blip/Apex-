"""
BROWSER INTEGRATION tests for LightweightChartCanvas (real library, real Chromium, real pixels).
These are NOT unit tests; they need `npm install` (network) and a Chromium:
    npm install && npm run poc:serve         # http://localhost:3100
    python3 poc/run_browser_tests.py         # pip install playwright pillow ; playwright install chromium
Exit code != 0 on any failure. Status: NOT YET EXECUTED against the real library.
"""
import io, sys, json
from collections import Counter
from PIL import Image
from playwright.sync_api import sync_playwright

BASE = "http://localhost:3100/poc/lwc-harness.html"
T0 = 1_700_000_000_000; M = 60_000
START = T0 // M * M
anchor = lambda i: START + i * M
H_PRICE, T_P0, T_P1 = 100, 99, 101           # prices used by harness for symbol A
results = []

def check(name, cond, extra=""):
    results.append(bool(cond)); print(("PASS " if cond else "FAIL ") + name, ("" if cond else extra))

def dbg(page, cid, expr):
    return page.evaluate(f"(() => {{ const d = window.__lwcDebug.get('{cid}'); return d ? ({expr}) : null; }})()")
def poc(page, cid, fn, *a):
    return page.evaluate("([c,f,a]) => window.__poc[c][f](...a)", [cid, fn, list(a)])
def rng(page, cid): return dbg(page, cid, "d.getRange()")
def settle(page, ms=250): page.wait_for_timeout(ms)
def n_main(page, cid="c0"): return dbg(page, cid, "d.mainDataLength()")
def coord(page, t, price, cid="c0"): return dbg(page, cid, f"d.coordOf({t}, {price})")
def drag(page, x0, x1, y=150):
    page.mouse.move(x0, y); page.mouse.down(); page.mouse.move(x1, y, steps=10); page.mouse.up()

# ---------- pixel measurement (evidence that drawings are really painted) ----------
magenta = lambda r, g, b: r > 215 and g < 50 and b > 215      # hline colour  #FF00FF
cyan    = lambda r, g, b: r < 50 and g > 215 and b > 215      # trendline     #00FFFF
def shot(page, cid="c0"):
    page.mouse.move(990, 890); page.wait_for_timeout(150)      # keep crosshair off the chart
    box = page.locator(f"#cell-{cid}").bounding_box()
    return Image.open(io.BytesIO(page.screenshot(clip=box))).convert("RGB")
def pixels(img, pred):
    w, h = img.size; px = img.load()
    return [(x, y) for y in range(h) for x in range(w) if pred(*px[x, y])]
def hline_m(img):
    pts = pixels(img, magenta)
    if not pts: return None
    rows = Counter(y for _, y in pts); top = max(rows.values())
    good = [y for y, c in rows.items() if c >= top * 0.5]
    xs = [x for x, _ in pts]
    return dict(n=len(pts), y=sum(good) / len(good), span=max(xs) - min(xs), row_px=top)
def trend_m(img):
    pts = pixels(img, cyan)
    if not pts: return None
    xs = [x for x, _ in pts]; x0, x1 = min(xs), max(xs)
    col = lambda a, b: (lambda ys: sum(ys) / len(ys))([y for x, y in pts if a <= x <= b])
    return dict(n=len(pts), xmin=x0, xmax=x1, y_left=col(x0, x0 + 4), y_right=col(x1 - 4, x1))
def measure(page): img = shot(page); return hline_m(img), trend_m(img)

def drawings_rendered(page, tag):
    h, t = measure(page)
    check(f"{tag} hline: magenta pixels painted (>=300px wide)", h and h["span"] >= 300 and h["n"] >= 300, str(h))
    check(f"{tag} trendline: cyan pixels painted (>=100px)", t and t["n"] >= 100 and t["xmax"] - t["xmin"] >= 100, str(t))
    return h, t
def drawings_match_coords(page, h, t, tag):
    ey_h = coord(page, anchor(250), H_PRICE)["y"]
    e0, e1 = coord(page, anchor(200), T_P0), coord(page, anchor(430), T_P1)
    check(f"{tag} hline pixel row == priceToCoordinate(100) (+-2px)", h and abs(h["y"] - ey_h) <= 2, f"{h} exp_y={ey_h}")
    check(f"{tag} trendline start pixel == (x,y) of anchor 1 (+-4px)", t and abs(t["xmin"] - e0["x"]) <= 4 and abs(t["y_left"] - e0["y"]) <= 4, f"{t} exp={e0}")
    check(f"{tag} trendline end pixel == (x,y) of anchor 2 (+-4px)", t and abs(t["xmax"] - e1["x"]) <= 4 and abs(t["y_right"] - e1["y"]) <= 4, f"{t} exp={e1}")

with sync_playwright() as p:
    b = p.chromium.launch(); page = b.new_page(viewport={"width": 1000, "height": 900})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)

    # =============== load, candles, indicators, licence ===============
    page.goto(BASE + "?charts=2"); page.wait_for_selector("[data-testid=lwc-root] canvas"); settle(page, 700)
    check("A1 500 historical candles loaded", n_main(page) == 500)
    check("A2 two chart instances registered", page.evaluate("window.__lwcDebug.size") == 2)
    ind = dbg(page, "c0", "d.indicatorDataLengths()")
    check("B1 EMA + RSI have one point per candle", ind and all(l == 500 for v in ind.values() for l in v), str(ind))
    check("B2 RSI in its own pane", dbg(page, "c0", "d.paneCount()") == 2)
    check("L1 ApexChart logo rendered in the chart (replaces the library logo)",
          page.evaluate("!!document.querySelector('#cell-c0 [data-testid=apex-logo]')"),
          "apex-logo image not found in the chart pane")
    check("L2 no warning notice for a supported chart type", page.locator("#cell-c0 [data-testid=lwc-notice]").count() == 0)

    # live updates
    r0 = rng(page, "c0"); poc(page, "c0", "tick", 0.4); poc(page, "c0", "tick", -0.2); settle(page); r1 = rng(page, "c0")
    check("A3 live tick: same count, same visible range", n_main(page) == 500 and abs(r1["from"] - r0["from"]) < 1e-6 and abs(r1["to"] - r0["to"]) < 1e-6, f"{r0} {r1}")
    poc(page, "c0", "newCandle"); settle(page)
    check("A4 new candle (501); EMA/RSI follow", n_main(page) == 501 and all(l == 501 for v in dbg(page, "c0", "d.indicatorDataLengths()").values() for l in v))
    poc(page, "c0", "dupLive"); settle(page)
    check("A5 duplicate timestamp: still 501 candles", n_main(page) == 501)
    check("A6 other chart untouched", n_main(page, "c1") == 500)

    # =============== drawings: pixels, pan, prepend ===============
    dbg(page, "c0", "d.setRange(150, 470)"); settle(page, 400)
    h0, t0 = drawings_rendered(page, "D1")
    drawings_match_coords(page, h0, t0, "D2")
    page.screenshot(path="poc/lwc-drawings-before.png", clip=page.locator("#cell-c0").bounding_box())

    drag(page, 400, 460); settle(page, 300)              # pan right by ~60px
    h1, t1 = drawings_rendered(page, "D3 after pan:")
    drawings_match_coords(page, h1, t1, "D3 after pan:")
    check("D3 trendline moved with the candles (+60px +-4)", t0 and t1 and abs((t1["xmin"] - t0["xmin"]) - 60) <= 4, f"{t0} -> {t1}")
    page.screenshot(path="poc/lwc-drawings-after-pan.png", clip=page.locator("#cell-c0").bounding_box())

    # =============== pagination through the REAL callback (slow fetch so we can screenshot before data arrives) ===============
    page.goto(BASE + "?charts=1&delay=700"); page.wait_for_selector("[data-testid=lwc-root] canvas"); settle(page, 700)
    dbg(page, "c0", "d.setRange(10, 440)"); settle(page, 200)       # near the left edge -> library range event -> onLoadOlderBars
    cb = page.evaluate("window.__poc.olderCallbacks.c0 || 0")
    check("P1 approaching the left edge fires the real onLoadOlderBars callback", cb >= 1, f"callbacks={cb}")
    check("P2 data has NOT grown yet (fetch in flight)", n_main(page) == 500)
    pre_range = rng(page, "c0"); hb, tb = drawings_rendered(page, "P3 before prepend:")
    xt = coord(page, anchor(300), 100)["x"]
    settle(page, 1200)
    check("P4 callback delivered 200 older bars (700 candles, EMA/RSI too)", n_main(page) == 700 and all(l == 700 for v in dbg(page, "c0", "d.indicatorDataLengths()").values() for l in v))
    post_range = rng(page, "c0")
    check("P5 visible range shifted by exactly 200 bars", abs((post_range["from"] - pre_range["from"]) - 200) < 1e-6, f"{pre_range} {post_range}")
    check("P6 fixed-time bar stays under the same pixel (+-1px)", abs(coord(page, anchor(300), 100)["x"] - xt) <= 1)
    ha, ta = drawings_rendered(page, "P7 after prepend:")
    check("P8 hline stayed on the same pixel row after prepend (+-2px)", hb and ha and abs(ha["y"] - hb["y"]) <= 2, f"{hb} {ha}")
    check("P9 trendline stayed on the same pixels after prepend (+-2px)", tb and ta and all(abs(ta[k] - tb[k]) <= 2 for k in ("xmin", "xmax", "y_left", "y_right")), f"{tb} {ta}")
    drawings_match_coords(page, ha, ta, "P10 after prepend:")
    check("P11 no callback storm (<=3 calls for one prepend)", (page.evaluate("window.__poc.olderCallbacks.c0 || 0")) <= 3)
    # keep paginating by actually panning left until the callback fires again
    n_before = n_main(page)
    for _ in range(6):
        drag(page, 200, 900); settle(page, 1000)
    check("P12 repeated panning loads more history through the callback", n_main(page) > n_before, f"{n_before} -> {n_main(page)}")
    check("P13 indicators remain aligned after repeated pagination", all(l == n_main(page) for v in dbg(page, "c0", "d.indicatorDataLengths()").values() for l in v))

    # =============== rolling window (history capped, oldest candles evicted) ===============
    page.goto(BASE + "?charts=1&cap=520"); page.wait_for_selector("[data-testid=lwc-root] canvas"); settle(page, 700)
    for _ in range(20): poc(page, "c0", "newCandle")
    settle(page, 400)
    check("R1 history reached the cap (520)", n_main(page) == 520)
    dbg(page, "c0", "d.setRange(100, 300)"); settle(page, 300)      # scrolled far back
    x_fixed = coord(page, anchor(250), 100)["x"]; rr = rng(page, "c0")
    for _ in range(10): poc(page, "c0", "newCandle"); settle(page, 60)
    settle(page, 300)
    rr2 = rng(page, "c0"); x_fixed2 = coord(page, anchor(250), 100)["x"]
    check("R2 still 520 candles; oldest evicted", n_main(page) == 520 and poc(page, "c0", "firstTime") == anchor(10))
    check("R3 scrolled-back view did not jump to latest", rr2["to"] < 400, f"{rr} -> {rr2}")
    check("R4 same candle stays under the same pixel while evicting (+-1px)", abs(x_fixed2 - x_fixed) <= 1, f"{x_fixed} -> {x_fixed2}")
    check("R5 logical range moved by -10 (evicted count)", abs((rr2["from"] - rr["from"]) + 10) < 1e-6, f"{rr} -> {rr2}")
    check("R6 eviction did not trigger pagination storm", (page.evaluate("window.__poc.olderCallbacks.c0 || 0")) <= 2)
    # drawings keep their price/time anchors while data rolls
    dbg(page, "c0", "d.setRange(150, 470)"); settle(page, 300)
    h, t = drawings_rendered(page, "R7 while rolling:")
    # following the latest candle: newest candle stays at the same screen x while history rolls
    dbg(page, "c0", "d.setRange(400, 528)"); settle(page, 300)
    lt = poc(page, "c0", "lastTime"); xl = coord(page, lt, 100)["x"]
    poc(page, "c0", "newCandle"); settle(page, 300)
    xl2 = coord(page, poc(page, "c0", "lastTime"), 100)["x"]
    check("R8 following latest: newest candle keeps its screen position across an eviction (+-1.5px)", abs(xl2 - xl) <= 1.5, f"{xl} -> {xl2}")
    lc0 = poc(page, "c0", "lastClose"); poc(page, "c0", "tick", 0.5); settle(page, 250)
    check("R9 live tick after eviction updates the last candle without resetting the view", abs(poc(page, "c0", "lastClose") - (lc0 + 0.5)) < 1e-9 and n_main(page) == 520)

    # =============== interaction: create / select / drag / erase / delete (real mouse events) ===============
    page.goto(BASE + "?charts=1"); page.wait_for_selector("[data-testid=lwc-root] canvas"); settle(page, 700)
    dbg(page, "c0", "d.setRange(150, 470)"); settle(page, 300)
    def pg(x, y):
        bx = page.locator("#cell-c0").bounding_box(); return bx["x"] + x, bx["y"] + y
    def click(x, y):
        a, b_ = pg(x, y); page.mouse.move(a, b_); page.mouse.down(); page.mouse.up(); settle(page, 120)
    def press_drag(x0, y0, x1, y1):
        a, b_ = pg(x0, y0); c, d_ = pg(x1, y1); page.mouse.move(a, b_); page.mouse.down(); page.mouse.move(c, d_, steps=8); page.mouse.up(); settle(page, 200)
    events = lambda kind: page.evaluate("(k) => window.__poc.events.filter(e => e.ev === k)", kind)
    clear_events = lambda: page.evaluate("window.__poc.events.length = 0")
    mid = coord(page, anchor(315), 100)                    # midpoint of the trendline (99 -> 101 over bars 200..430)
    spacing = dbg(page, "c0", "d.barSpacing()")
    r_pan = rng(page, "c0")
    click(mid["x"], mid["y"])
    check("I1 clicking the trendline selects it (select event + selected id)", any(e["id"] == "t" for e in events("select")) and poc(page, "c0", "getSelected") == "t", str(events("select")))
    check("I1b the selection did not pan the chart", abs(rng(page, "c0")["from"] - r_pan["from"]) < 1e-6)
    clear_events()
    press_drag(mid["x"], mid["y"], mid["x"] + 60, mid["y"]); 
    up = events("update")
    d0 = poc(page, "c0", "getDrawings"); t_d = [d for d in d0 if d["id"] == "t"][0]
    shift_bars = (t_d["points"][0]["time"] - anchor(200)) / M
    check("I2 dragging the body moves both points by the same time shift (~60px)", len(up) == 1 and abs(shift_bars * spacing - 60) <= spacing * 1.1, f"shift_bars={shift_bars} spacing={spacing}")
    check("I2b dragging a drawing does not pan the chart", abs(rng(page, "c0")["from"] - r_pan["from"]) < 1e-6, f"{r_pan} {rng(page, 'c0')}")
    h2, t2 = measure(page)
    # (+-12: the selection handle is painted over the first few pixels of the line)
    check("I2c the dragged trendline is repainted at the new place (cyan x start +60px)", t2 and abs(t2["xmin"] - (coord(page, anchor(200), 99)["x"] + 60)) <= 12, str(t2))
    # handle drag: end point of the (moved) trendline
    clear_events()
    ep = coord(page, t_d["points"][1]["time"], 101)
    press_drag(ep["x"], ep["y"], ep["x"], ep["y"] - 30)
    up = events("update"); t_d2 = [d for d in poc(page, "c0", "getDrawings") if d["id"] == "t"][0]
    check("I3 dragging the end handle changes only that point (price up, start unchanged)", len(up) == 1 and t_d2["points"][1]["price"] > t_d["points"][1]["price"] and t_d2["points"][0] == t_d["points"][0], str(t_d2))
    # pan on empty area still works
    r_a = rng(page, "c0"); press_drag(150, 60, 230, 60)
    check("I4 dragging empty space still pans the chart", abs(rng(page, "c0")["from"] - r_a["from"]) > 1, f"{r_a} {rng(page, 'c0')}")
    # (the Delete key is handled by ChartPane, not by this canvas component)

    # creation with tools
    n0 = len(poc(page, "c0", "getDrawings")); clear_events()
    poc(page, "c0", "setTool", "trendline"); settle(page, 100)
    click(300, 150); click(500, 120)
    ad = events("add")
    check("C1 trendline tool: two clicks add one 2-point drawing and return to cursor", len(ad) == 1 and len(ad[0]["d"]["points"]) == 2 and len(events("toolUsed")) == 1 and poc(page, "c0", "getTool") == "cursor", str(ad)[:300])
    if ad:
        pt = ad[0]["d"]["points"][0]
        check("C2 created anchor sits on the clicked pixel (+-2px)", abs(coord(page, pt["time"], pt["price"])["x"] - 300) <= 2 * 1 + spacing / 2 and abs(coord(page, pt["time"], pt["price"])["y"] - 150) <= 2, str(pt))
    clear_events(); poc(page, "c0", "setTool", "hline"); settle(page, 100); click(400, 200)
    ad = events("add")
    c3p = ad[0]["d"]["points"][0]["price"] if ad else 100
    check("C3 hline tool: one click adds a 1-point drawing", len(ad) == 1 and len(ad[0]["d"]["points"]) == 1)
    clear_events(); poc(page, "c0", "setTool", "rect"); settle(page, 100); press_drag(250, 100, 400, 180)
    ad = events("add")
    check("C4 press-drag-release creates a rectangle in one gesture", len(ad) == 1 and len(ad[0]["d"]["points"]) == 2, str(ad)[:200])
    clear_events(); poc(page, "c0", "setTool", "text"); settle(page, 100); click(350, 150)
    check("C5 text tool asks the app for text (no drawing added)", len(events("text")) == 1 and len(events("add")) == 0)
    clear_events(); poc(page, "c0", "setTool", "trendline"); settle(page, 100); click(300, 150); page.keyboard.press("Escape"); settle(page, 100)
    img = shot(page)
    poc(page, "c0", "setTool", "cursor"); settle(page, 100)
    check("C6 Escape cancels a half-placed drawing (nothing added)", len(events("add")) == 0)
    poc(page, "c0", "setExtras", {"magnet": "strong"}); poc(page, "c0", "setTool", "hline"); clear_events(); settle(page, 100)
    lt = poc(page, "c0", "lastTime"); lx = coord(page, lt, 100)["x"]
    dbg(page, "c0", "d.setRange(400, 528)"); settle(page, 300); lx = coord(page, lt, 100)["x"]
    click(lx, 200)
    bar = poc(page, "c0", "barsSnapshot")[-1]; ad = events("add")
    check("C7 strong magnet snaps the price to one of the bar's O/H/L/C", len(ad) == 1 and any(abs(ad[0]["d"]["points"][0]["price"] - bar[k]) < 1e-9 for k in ("open", "high", "low", "close")), str(ad)[:200] + str(bar))
    poc(page, "c0", "setExtras", {"magnet": "off"}); dbg(page, "c0", "d.setRange(150, 470)"); settle(page, 300)
    clear_events(); poc(page, "c0", "setTool", "eraser"); settle(page, 100)
    ep2 = coord(page, anchor(250), c3p); click(ep2["x"] + 120, ep2["y"])
    check("C8 eraser deletes the drawing under the pointer", len(events("delete")) == 1, str(events("delete")))
    poc(page, "c0", "setTool", "cursor")
    poc(page, "c0", "setTool", "brush"); clear_events(); settle(page, 100); press_drag(250, 90, 420, 170)
    ad = events("add")
    check("C9 brush: one stroke adds one freehand drawing with many points", len(ad) == 1 and ad[0]["d"]["type"] == "brush" and len(ad[0]["d"]["points"]) > 3, str(ad)[:200])
    poc(page, "c0", "setExtras", {"locked": True}); settle(page, 100)
    dl = poc(page, "c0", "getDrawings"); tx = [d for d in dl if d["type"] == "trendline"]
    clear_events()
    if tx:
        pm = coord(page, (tx[0]["points"][0]["time"] + tx[0]["points"][1]["time"]) / 2, (tx[0]["points"][0]["price"] + tx[0]["points"][1]["price"]) / 2)
        press_drag(pm["x"], pm["y"], pm["x"] + 40, pm["y"])
    check("C10 locked drawings cannot be dragged", len(events("update")) == 0)
    poc(page, "c0", "setExtras", {"locked": False})

    # =============== replay start picking ===============
    clear_events(); poc(page, "c0", "setExtras", {"replayPick": True}); settle(page, 150)
    r_before = rng(page, "c0"); click(450, 200)
    rs = events("replayStart")
    check("V1 replay start picking reports the clicked bar time (and does not pan/draw)", len(rs) == 1 and (rs[0]["t"] - START) % M == 0 and abs(rng(page, "c0")["from"] - r_before["from"]) < 1e-6, str(rs))

    # =============== overlays painted from the app data (pixels) ===============
    orange = lambda r, g, b_: r > 230 and 140 < g < 190 and b_ < 40
    yellow = lambda r, g, b_: r > 230 and g > 230 and b_ < 50
    blue = lambda r, g, b_: 25 < r < 60 and 80 < g < 115 and b_ > 235
    base_img = shot(page)
    poc(page, "c0", "setExtras", {"compare": True, "pine": True, "trading": True}); settle(page, 400)
    img = shot(page)
    check("O1 compare overlay line is painted (orange pixels)", len(pixels(img, orange)) >= 300, str(len(pixels(img, orange))))
    check("O2 Pine plot is painted (yellow pixels)", len(pixels(img, yellow)) >= 300, str(len(pixels(img, yellow))))
    entry_y = coord(page, poc(page, "c0", "lastTime"), poc(page, "c0", "lastClose") + 1.0)["y"]
    near = [pt for pt in pixels(img, blue) if abs(pt[1] - entry_y) <= 3]
    check("O3 position line is painted at the entry price row (blue pixels near priceToCoordinate)", len(near) >= 100, f"{len(near)} near y={entry_y}")
    poc(page, "c0", "setExtras", {"compare": False, "pine": False, "trading": False})

    # =============== chart types keep view and alignment ===============
    r_ct = rng(page, "c0")
    for ct in ("hollow", "volume_candles", "heikin_ashi", "ohlc", "line", "area", "candles"):
        poc(page, "c0", "setChartType", ct); settle(page, 350)
        check(f"T1 chart type {ct}: 500+ points, indicators aligned, view preserved", n_main(page) >= 500 and all(l == n_main(page) for v in dbg(page, "c0", "d.indicatorDataLengths()").values() for l in v) and abs(rng(page, "c0")["from"] - r_ct["from"]) < 1e-6, f"{n_main(page)} {r_ct} {rng(page, 'c0')}")
    poc(page, "c0", "setChartType", "renko"); settle(page, 300)
    check("T2 unsupported chart type shows a visible notice and still renders candles", "not available" in page.locator("#cell-c0 [data-testid=lwc-notice]").inner_text() and n_main(page) >= 500)
    poc(page, "c0", "setChartType", "candles"); settle(page, 300)

    # =============== sub-pane legend layout ===============
    sp = page.evaluate("window.__poc.subPanes.c0")
    check("S1 onSubPanesLayout reports the RSI pane (title, top, height, latest values)", sp and len(sp) == 1 and sp[0]["title"] and sp[0]["height"] > 20 and 100 < sp[0]["top"] < 420 and len(sp[0]["latestValues"]) >= 1, str(sp))
    poc(page, "c0", "toggleIndicators", False); settle(page, 400)
    check("S2 removing indicators empties the sub-pane layout", page.evaluate("window.__poc.subPanes.c0") == [])
    poc(page, "c0", "toggleIndicators", True); settle(page, 400)

    # =============== multi-chart sync (crosshair, time window) ===============
    page.goto(BASE + "?charts=2"); page.wait_for_selector("[data-testid=lwc-root] canvas"); settle(page, 800)
    clear_events()
    bx = page.locator("#cell-c0").bounding_box()
    page.mouse.move(bx["x"] + 400, bx["y"] + 150); page.mouse.move(bx["x"] + 420, bx["y"] + 160, steps=4); settle(page, 300)
    cr = [e for e in events("cross") if e["chart"] == "c0" and e["c"]["time"] is not None]
    check("Y1 hovering c0 emits a crosshair payload with a bar time and a price", len(cr) >= 1 and cr[-1]["c"]["price"] is not None and (cr[-1]["c"]["time"] - START) % M == 0, str(cr[-1:]))
    check("Y2 the programmatic crosshair on c1 is not echoed back (no events from c1)", len([e for e in events("cross") if e["chart"] == "c1"]) == 0, str([e for e in events("cross") if e["chart"] == "c1"][:3]))
    page.mouse.move(990, 890); settle(page, 300)
    check("Y3 leaving c0 clears the others once (null payload, no ping-pong)", len([e for e in events("cross") if e["chart"] == "c1"]) == 0 and len([e for e in events("cross") if e["c"]["time"] is None]) <= 2)
    clear_events()
    page.mouse.move(bx["x"] + 300, bx["y"] + 150); page.mouse.wheel(0, -400); settle(page, 600)
    sp0, sp1 = dbg(page, "c0", "d.barSpacing()"), dbg(page, "c1", "d.barSpacing()")
    check("Y4 zooming c0 (time-window sync) gives c1 the same bar spacing (+-0.5px)", abs(sp0 - sp1) <= 0.5, f"{sp0} vs {sp1}")
    check("Y5 time-window sync settles (no feedback loop: <=40 events in 1s)", len(events("win")) <= 40, str(len(events("win"))))

    # =============== symbol / timeframe switching ===============
    page.goto(BASE + "?charts=2"); page.wait_for_selector("[data-testid=lwc-root] canvas"); settle(page, 700)
    poc(page, "c0", "setSymbol", "B"); settle(page, 500)
    check("F1 symbol switch -> 500 new candles, view at latest", n_main(page) == 500 and rng(page, "c0")["to"] > 490)
    dbg(page, "c0", "d.setRange(150, 470)"); settle(page, 300)   # bring the drawings into view
    h, t = drawings_rendered(page, "F2 after symbol switch:")
    poc(page, "c0", "setTf", "5m"); settle(page, 500)
    check("F3 timeframe switch -> 500 candles, EMA/RSI aligned", n_main(page) == 500 and all(l == 500 for v in dbg(page, "c0", "d.indicatorDataLengths()").values() for l in v))
    poc(page, "c0", "emptyThenLoad"); settle(page, 600)
    check("F4 empty -> loaded recovers (300)", n_main(page) == 300)
    poc(page, "c0", "toggleIndicators", False); settle(page)
    check("B3 removing indicators removes RSI pane", dbg(page, "c0", "d.paneCount()") == 1)
    poc(page, "c0", "toggleIndicators", True); settle(page)
    check("B4 re-adding restores 2 panes", dbg(page, "c0", "d.paneCount()") == 2)

    # =============== resize, multi-instance, unmount/remount ===============
    w0 = page.evaluate("document.querySelector('#cell-c0 canvas').width")
    poc(page, "c0", "setWidth", 500); settle(page, 400)
    w1 = page.evaluate("document.querySelector('#cell-c0 canvas').width")
    check("G1 canvas shrinks with container", w1 < w0, f"{w0}->{w1}")
    poc(page, "c0", "setWidth", 900); settle(page, 400)
    check("G2 canvas grows back", page.evaluate("document.querySelector('#cell-c0 canvas').width") > w1)
    check("M1 charts are independent (c1 unaffected by c0 switches)", n_main(page, "c1") == 500)
    page.evaluate("window.__poc.unmount()"); settle(page)
    check("H1 unmount removes every chart and canvas", page.evaluate("window.__lwcDebug.size") == 0 and page.evaluate("document.querySelectorAll('canvas').length") == 0)
    for _ in range(15):
        page.evaluate("window.__poc.mount()"); page.wait_for_timeout(60); page.evaluate("window.__poc.unmount()"); page.wait_for_timeout(60)
    check("H2 15 mount/unmount cycles leave nothing behind", page.evaluate("window.__lwcDebug.size") == 0 and page.evaluate("document.querySelectorAll('canvas').length") == 0)
    page.evaluate("window.__poc.mount()"); settle(page, 600)
    check("H3 remount renders again (2 charts, 500 candles)", n_main(page) == 500 and page.evaluate("window.__lwcDebug.size") == 2)
    check("Z no page/console errors during the whole run", not errors, json.dumps(errors[:5]))
    b.close()

print(f"\n{sum(results)}/{len(results)} passed"); sys.exit(0 if all(results) else 1)
