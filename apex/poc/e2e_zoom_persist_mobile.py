import json, math, random, sys, time
from playwright.sync_api import sync_playwright

random.seed(3)
def klines(interval_ms, end, limit):
    out=[]; p=3600.0
    n=min(limit,1000)
    t0=(end//interval_ms)*interval_ms - (n-1)*interval_ms
    for i in range(n):
        o=p; c=o+random.uniform(-40,40)*math.sqrt(interval_ms/86400000)*3
        h=max(o,c)+random.uniform(5,25); l=min(o,c)-random.uniform(5,25); p=c
        t=t0+i*interval_ms
        out.append([t,str(o),str(h),str(l),str(c),"100",t+interval_ms-1,"0",1,"0","0","0"])
    return out
IV={'1m':60000,'5m':300000,'15m':900000,'1h':3600000,'4h':14400000,'1d':86400000}
def handle(route):
    u=route.request.url
    if 'localhost' in u.split('/')[2]:
        return route.continue_()
    if '/klines' in u:
        q=dict(x.split('=') for x in u.split('?')[1].split('&'))
        end=int(q.get('endTime',time.time()*1000))
        route.fulfill(status=200,content_type='application/json',headers={'access-control-allow-origin':'*'},body=json.dumps(klines(IV.get(q['interval'],86400000),end,int(q['limit']))))
    elif 'exchangeInfo' in u:
        route.fulfill(status=200,content_type='application/json',headers={'access-control-allow-origin':'*'},body=json.dumps({"symbols":[{"symbol":"BTCUSDT","status":"TRADING","baseAsset":"BTC","quoteAsset":"USDT","filters":[{"filterType":"PRICE_FILTER","tickSize":"0.01"}]}]}))
    elif 'binance' in u.split('/')[2]:
        route.fulfill(status=200,content_type='application/json',headers={'access-control-allow-origin':'*'},body='[]')
    else:
        route.continue_()


def touch(cdp, typ, x, y):
    pts=[] if typ=='touchEnd' else [{'x':x,'y':y}]
    cdp.send('Input.dispatchTouchEvent',{'type':typ,'touchPoints':pts})
def drag(cdp,x0,y0,x1,y1,steps=12):
    touch(cdp,'touchStart',x0,y0)
    for i in range(1,steps+1):
        touch(cdp,'touchMove',x0+(x1-x0)*i/steps,y0+(y1-y0)*i/steps); 
    touch(cdp,'touchEnd',x1,y1)
def tap(cdp,x,y):
    touch(cdp,'touchStart',x,y); touch(cdp,'touchEnd',x,y)


def sp(page): return page.evaluate("()=>{const r=[...window.__lwcDebug.values()][0];return r.barSpacing()}")
def rng(page): return page.evaluate("()=>{const r=[...window.__lwcDebug.values()][0];const g=r.getRange();return g?[g.from,g.to]:null}")
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path='/opt/pw-browsers/chromium-1243/chrome-linux64/chrome',args=['--no-sandbox'])
    ctx=b.new_context(viewport={'width':390,'height':780},has_touch=True,is_mobile=True,device_scale_factor=2)
    page=ctx.new_page(); cdp=ctx.new_cdp_session(page); logs=[]
    page.on('pageerror',lambda e: logs.append('PAGEERROR '+str(e)))
    page.route('**/*',handle)
    page.goto('http://localhost:3000/',wait_until='load'); page.wait_for_timeout(3500)
    s0=sp(page); print('default spacing',s0, rng(page))
    # zoom in by wheel (mouse) on chart, which counts as user input
    page.mouse.move(200,350)
    for _ in range(6): page.mouse.wheel(0,-300); page.wait_for_timeout(80)
    page.wait_for_timeout(900)
    s1=sp(page); print('after zoom',s1, rng(page)); assert s1>s0*1.3,'zoom did not apply'
    print('saved', page.evaluate("localStorage.getItem('apex.chartView.v1')"))
    # change timeframe
    page.evaluate("()=>{const b=[...document.querySelectorAll('button')].find(x=>x.innerText.trim()==='1s');let e=b.parentElement;while(e&&e.scrollHeight<=e.clientHeight+1)e=e.parentElement;e.scrollTo({top:7*36,behavior:'auto'});}")
    changed='1h (wheel)'
    print('tapped tf',changed); page.wait_for_timeout(2500)
    s2=sp(page); print('after tf',s2, rng(page)); assert abs(s2-s1)<0.5, f'spacing reset {s1}->{s2}'
    # replay: open, start, cut
    page.get_by_text('Menu',exact=True).last.tap(); page.wait_for_timeout(600)
    page.get_by_text('Bar Replay Simulator').first.tap(); page.wait_for_timeout(1200)
    tap(cdp,300,400); page.wait_for_timeout(1500)
    s3=sp(page); print('replay running',s3)
    assert abs(s3-s1)<0.5, f'replay start reset zoom {s1}->{s3}'
    nav=page.evaluate("()=>{const n=[...document.querySelectorAll('nav,div')].find(e=>/Watchlist/.test(e.textContent||'')&&/Explore/.test(e.textContent||'')&&e.children.length<=6&&e.getBoundingClientRect().height<90&&e.getBoundingClientRect().height>30);return n?getComputedStyle(n).display+' '+Math.round(n.getBoundingClientRect().top):'none'}")
    bar=page.evaluate("()=>{const r=document.querySelector('[data-testid=replay-bar]').getBoundingClientRect();return [Math.round(r.top),Math.round(r.bottom)]}")
    print('nav during replay:',nav,'| replay bar top/bottom',bar,'| viewport 780')
    page.screenshot(path='r26_replay.png')
    page.locator('[data-testid=replay-select-bar]').tap(); page.wait_for_timeout(800)
    tap(cdp,200,380); page.wait_for_timeout(500); tap(cdp,200,380); page.wait_for_timeout(1200)
    s4=sp(page); print('after cut',s4); assert abs(s4-s1)<0.5, f'cut reset zoom {s1}->{s4}'
    page.locator('[data-testid=replay-realtime]').tap(); page.wait_for_timeout(1000)
    print('bar gone', page.locator('[data-testid=replay-bar]').count()==0, 'nav visible', page.get_by_text('Watchlist',exact=True).last.is_visible())
    s5=sp(page); print('after exit',s5); assert abs(s5-s1)<0.5
    page.screenshot(path='r26_exit.png')
    print('\n'.join(logs[:10]) or 'no page errors'); b.close()
