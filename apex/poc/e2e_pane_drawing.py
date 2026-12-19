import json, math, re, time, io
from playwright.sync_api import sync_playwright
from PIL import Image, ImageChops
exec(open('poc/e2e_plotarrow.py').read().split("SCRIPT =")[0])   # reuse klines mock

def diff_box(a, b, box):
    ca, cb = a.crop(box).convert('RGB'), b.crop(box).convert('RGB')
    d = ImageChops.difference(ca, cb).convert('L').point(lambda v: 255 if v > 40 else 0)
    return sum(1 for v in d.getdata() if v)

with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(viewport={'width':430,'height':900}); pg = ctx.new_page()
    pg.route(re.compile(r'.*/api/v3/klines.*'), klines)
    pg.goto('http://localhost:3000/'); pg.wait_for_timeout(5000)
    shot = lambda: Image.open(io.BytesIO(pg.screenshot())).convert('RGB')
    def try_draw(label, y0, y1, box):
        before = shot()
        pg.mouse.click(118, 170); pg.wait_for_timeout(300)               # trend line tool
        pg.mouse.click(90, y0); pg.wait_for_timeout(250)
        pg.mouse.move(180, (y0+y1)//2, steps=5); pg.mouse.click(250, y1); pg.wait_for_timeout(600)
        pg.mouse.move(420, 20); pg.wait_for_timeout(300)
        after = shot(); after.save(f'/tmp/pane_{label}.png')
        print(label, 'changed pixels in region:', diff_box(before, after, box))
        return before
    # 1) price pane (control), 2) volume pane
    try_draw('price', 330, 400, (60, 300, 280, 430))
    pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    try_draw('subpane', 625, 690, (60, 600, 280, 710))
    b.close()
