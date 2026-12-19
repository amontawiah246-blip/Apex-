import json, math, re, time
from playwright.sync_api import sync_playwright

IV = {'1m':60000,'3m':180000,'5m':300000,'15m':900000,'30m':1800000,'1h':3600000,'2h':7200000,'4h':14400000,'1d':86400000}
def price(i):  # deterministic wavy series
    return 60000 + math.sin(i/9)*900 + math.sin(i/3.1)*250 + i*0.3
def klines(route):
    from urllib.parse import urlparse, parse_qs
    q = parse_qs(urlparse(route.request.url).query)
    iv = IV.get(q.get('interval',['15m'])[0], 900000); lim = int(q.get('limit',['500'])[0])
    end = int(q['endTime'][0]) if 'endTime' in q else int(time.time()*1000)
    last = end//iv; rows=[]
    for k in range(last-lim+1, last+1):
        o=price(k-1); c=price(k); h=max(o,c)+120; l=min(o,c)-120
        rows.append([k*iv, f"{o:.2f}", f"{h:.2f}", f"{l:.2f}", f"{c:.2f}", "10", k*iv+iv-1, "0", 1, "0","0","0"])
    route.fulfill(status=200, content_type='application/json', headers={'access-control-allow-origin':'*'}, body=json.dumps(rows))

SCRIPT = """//@version=5
indicator("Arrow test", overlay=true)
d = ta.change(close)
plotarrow(d, "arrow", colorup=color.lime, colordown=color.red, minheight=8, maxheight=34)
"""
with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(viewport={'width':430,'height':900}); pg = ctx.new_page()
    errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)[:300]))
    pg.route(re.compile(r'.*/api/v3/klines.*'), klines)
    pg.goto('http://localhost:3000/'); pg.wait_for_timeout(3500)
    ok = pg.evaluate("""(code) => {
      const K='apexchart_terminal_workspace_v2'; const w=JSON.parse(localStorage.getItem(K)||'null'); if(!w) return 'no workspace';
      const slot = (w.slots||w.chartSlots||[])[0]; const sid = slot?.id;
      w.customScripts = (w.customScripts||[]).filter(s=>s.id!=='t-arrow');
      w.customScripts.push({id:'t-arrow', name:'Arrow test', code, enabledOnSlots:[sid], updatedAt:Date.now()});
      localStorage.setItem(K, JSON.stringify(w)); localStorage.setItem('apexchart_terminal_workspace_saved_at', String(Date.now()+99999));
      return 'slot='+sid+' keys='+Object.keys(w).join(',').slice(0,200);
    }""", SCRIPT)
    print('seed:', ok)
    pg.reload(); pg.wait_for_timeout(5000)
    pg.screenshot(path='/tmp/arrow1.png')
    print('pageerrors:', errs[:3])
    b.close()
