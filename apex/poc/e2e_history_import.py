exec(open('poc/e2e_replay_start_mobile.py').read().split("def touch")[0])
import time as _t
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path='/opt/pw-browsers/chromium-1243/chrome-linux64/chrome',args=['--no-sandbox'])
    ctx=b.new_context(viewport={'width':390,'height':780},has_touch=True,is_mobile=True,device_scale_factor=2)
    page=ctx.new_page(); errs=[]
    page.on('pageerror',lambda e: errs.append('PAGEERROR '+str(e)+' '+str(getattr(e,'stack',''))[:900]))
    page.on('console',lambda m: errs.append('CONSOLE '+m.text) if m.type=='error' and 'ERR_NAME' not in m.text and 'WebSocket' not in m.text else None)
    page.route('**/*',handle)
    page.goto('http://localhost:3000/',wait_until='load'); page.wait_for_timeout(3500)
    page.get_by_text('Menu',exact=True).last.tap(); page.wait_for_timeout(500)
    page.get_by_text('Historical Data (years of candles)').first.tap(); page.wait_for_timeout(800)
    print('sheet open', page.locator('[data-testid=history-sheet]').count()==1)
    # choose EST then the zip
    page.locator('[data-testid=history-sheet] select').first.select_option('est')
    page.locator('[data-testid=history-file]').set_input_files('poc/sample_histdata_xauusd_m15.zip')
    page.wait_for_selector('[data-testid=history-preview]',timeout=60000)
    print('preview:', page.locator('[data-testid=history-preview]').inner_text().replace('\n',' | ')[:230])
    page.screenshot(path='h1_preview.png')
    page.locator('[data-testid=history-save]').tap()
    page.wait_for_selector('[data-testid=history-series]',timeout=60000); page.wait_for_timeout(2500)
    print('series:', [x.replace('\n',' ') for x in page.locator('[data-testid=history-series]').all_inner_texts()])
    print('msg:', page.locator('[data-testid=history-msg]').inner_text()[:160])
    page.screenshot(path='h2_saved.png')
    # --- Bar Replay: jump to a date 5 years back (history that was NOT loaded on the chart)
    page.keyboard.press('Escape'); page.wait_for_timeout(500)
    page.get_by_text('Menu',exact=True).last.tap(); page.wait_for_timeout(400)
    page.get_by_text('Bar Replay Simulator').first.tap(); page.wait_for_timeout(1500)
    before=page.evaluate("document.querySelector('[data-testid=replay-bar]')?.innerText")
    page.locator("[data-testid=replay-settings]").tap(); page.wait_for_timeout(300)
    page.locator('[data-testid=replay-bar] input[type=datetime-local]').fill('2021-03-10T12:00')
    _t0=_t.time(); page.locator('[data-testid=replay-bar] form button[type=submit]').tap()
    try:
        page.wait_for_function("document.querySelector('[data-testid=replay-bar]')?.innerText.includes('2021')", timeout=90000)
    except Exception as ex: print('no 2021 in replay bar after 90s')
    print('jump took %.1fs'%(_t.time()-_t0)); page.wait_for_timeout(800)
    page.screenshot(path='h3_after_jump.png'); print('bar count',page.locator('[data-testid=replay-bar]').count(), 'errs so far', errs[:5]); print(page.evaluate('document.body.innerText.slice(0,300)').replace('\n',' | '))
    txt=page.locator('[data-testid=replay-bar]').inner_text().replace('\n',' | ')
    print('replay after jump:', txt[:90]); page.screenshot(path='h3_replay_2021.png')
    page.locator('[data-testid=replay-step]').tap(); page.wait_for_timeout(700)
    print('after step:', page.locator('[data-testid=replay-bar]').inner_text().replace('\n',' | ')[:60])
    # --- engine level check inside the page: 5y download + backtest through the real modules
    res=page.evaluate("""async()=>{
      const { getDataSource } = await import('/src/services/marketDataAdapter.ts');
      const { downloadHistory, runStrategyTest, MAX_TEST_BARS } = await import('/src/engine/testerRun.ts');
      const src = getDataSource('binance');
      const now = Date.now(), f = now - 5*365*86400000;
      let t0 = performance.now();
      const bars = await downloadHistory((end,limit)=>src.history('BTCUSDT','1h',end,limit), f, now, {});
      const dl = Math.round(performance.now()-t0);
      const gaps = bars.filter((b,i)=>i>0 && b.time<=bars[i-1].time).length;
      const code = '//@version=6\\nstrategy("EMA cross", overlay=true)\\nfast = ta.ema(close, 9)\\nslow = ta.ema(close, 21)\\nif ta.crossover(fast, slow)\\n    strategy.entry("Long", strategy.long)\\nif ta.crossunder(fast, slow)\\n    strategy.close("Long")\\n';
      t0 = performance.now();
      const out = await runStrategyTest({ scriptId:'s', scriptName:'EMA', code, bars, symbol:'BTCUSDT', timeframe:'1h',
        settings:{initialCapital:10000,orderSizeType:'percent_equity',orderSizeValue:25,leverage:1,commissionType:'percent',commissionValue:0.05,slippageTicks:1,limitFillMode:'touch',decideOnBarClose:true}});
      return { bars: bars.length, first: new Date(bars[0].time).toISOString(), last: new Date(bars[bars.length-1].time).toISOString(), dlMs: dl, unordered: gaps, max: MAX_TEST_BARS,
               trades: out.report?.totalTrades, runMs: Math.round(performance.now()-t0), err: out.result.error || null };
    }""")
    print('5y 1h download+test:', res)
    # --- the same for 15m over 6y (the biggest realistic case)
    res2=page.evaluate("""async()=>{
      const { getDataSource } = await import('/src/services/marketDataAdapter.ts');
      const { downloadHistory } = await import('/src/engine/testerRun.ts');
      const src = getDataSource('binance'); const now = Date.now();
      const t0=performance.now();
      const bars = await downloadHistory((e,l)=>src.history('BTCUSDT','15m',e,l), now-6*365*86400000, now, {});
      return { bars: bars.length, first:new Date(bars[0].time).toISOString(), ms: Math.round(performance.now()-t0) };
    }""")
    print('6y 15m download:', res2)
    page.keyboard.press('Escape'); page.wait_for_timeout(300)
    print('ERRORS:', errs[:6] or 'none')
    b.close()
