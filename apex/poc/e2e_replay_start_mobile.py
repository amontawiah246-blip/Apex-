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

with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path='/opt/pw-browsers/chromium-1243/chrome-linux64/chrome',args=['--no-sandbox'])
    ctx=b.new_context(viewport={'width':390,'height':780},has_touch=True,is_mobile=True,device_scale_factor=2)
    page=ctx.new_page(); cdp=ctx.new_cdp_session(page)
    logs=[]
    page.on('pageerror',lambda e: logs.append('PAGEERROR '+str(e)))
    page.route('**/*',handle)
    page.goto('http://localhost:3000/',wait_until='load'); page.wait_for_timeout(3500)
    page.get_by_text('Menu',exact=True).last.tap(); page.wait_for_timeout(600)
    page.get_by_text('Bar Replay Simulator').first.tap(); page.wait_for_timeout(1200)
    page.screenshot(path='01_picking.png')
    def st():
        return page.evaluate("""()=>({line:!!document.querySelector('[data-testid=replay-scissors-line]') && document.querySelector('[data-testid=replay-scissors-line]').style.display!=='none',
           lineX:document.querySelector('[data-testid=replay-scissors-line]')?.style.transform,
           veilW:document.querySelector('[data-testid=replay-future-veil]')?.style.width,
           bar:!!document.querySelector('[data-testid=replay-bar]')})""")
    print('after open', st())
    drag(cdp,195,300,120,420); page.wait_for_timeout(400)
    print('after drag', st()); page.screenshot(path='02_dragged.png')
    page.evaluate("""()=>{window.__ev=[];for(const t of ['pointerdown','pointerup','pointercancel','click']) window.addEventListener(t,e=>window.__ev.push(t+' '+(e.target.tagName)+' '+(e.target.className||'').toString().slice(0,40)+' '+Math.round(e.clientX)+','+Math.round(e.clientY)),true)}""")
    tap(cdp,300,400); page.wait_for_timeout(1200)
    print('events',page.evaluate("window.__ev"))
    print('after tap', st()); page.screenshot(path='03_started.png')
    print('barbefore play: text', page.locator('[data-testid=replay-bar]').inner_text()[:80].replace('\n',' | '))
    page.locator("[data-testid=replay-bar] [data-testid=replay-step]").tap(timeout=3000); page.wait_for_timeout(600)
    print('after step', page.locator('[data-testid=replay-bar]').inner_text()[:80].replace('\n',' | '))
    page.screenshot(path='04_step.png')
    # --- re-pick the start while the replay is running (TradingView's "select bar") ---
    def cut(): return page.locator('[data-testid=replay-bar]').inner_text().split('\n')[1] if page.locator('[data-testid=replay-bar]').inner_text().count('\n')>0 else ''
    page.locator('[data-testid=replay-play]').tap(); page.wait_for_timeout(1500)
    t_run=page.locator('[data-testid=replay-bar]').inner_text().replace('\n',' | ')
    page.locator('[data-testid=replay-select-bar]').tap(); page.wait_for_timeout(900)
    s1=st(); print('re-pick opened', s1, '| bar:', page.locator('[data-testid=replay-bar]').inner_text()[:40].replace('\n',' | '))
    assert s1['line'], 'scissors line must be visible after pressing select bar'
    lx=float(s1['lineX'].split('(')[1].split('px')[0]) if s1['lineX'] else -1
    assert 0 < lx < 390, f'line must be on screen, was {lx}'
    # drag the chart (finger away from the line) to look further back: must pan, not move the line
    page.screenshot(path='05a_before_pan.png')
    drag(cdp,40,330,300,330,steps=25); page.wait_for_timeout(500)  # finger far from the line, dragging right = look further back
    page.screenshot(path='05b_after_pan.png')
    s2=st(); lx2=float(s2['lineX'].split('(')[1].split('px')[0]) if s2['lineX'] else -1
    print('after pan: lineX', lx, '->', lx2); assert abs(lx2-lx)>40, 'chart did not pan while choosing'
    tap(cdp,200,380); page.wait_for_timeout(700)  # line was off screen: first tap only moves it here
    assert 'SELECT' in page.locator('[data-testid=replay-bar]').inner_text(), 'first tap must not start while the line was off screen'
    s3=st(); print('line moved to tap:', s3['lineX']); tap(cdp,200,380); page.wait_for_timeout(1000)
    print('started again:', page.locator('[data-testid=replay-bar]').inner_text()[:60].replace('\n',' | '))
    page.screenshot(path='05_repick.png')
    page.locator('[data-testid=replay-realtime]').tap(); page.wait_for_timeout(600)
    assert page.locator('[data-testid=replay-bar]').count()==0, 'jump to real-time must close the replay'
    print('\n'.join(logs[:10]) or 'no page errors')
    b.close()
