# Round 22 — Dukascopy history for backtesting only
- Menu → Historical Data → new card "Download from Dukascopy (for backtesting)": pick candle size (1m, 5m, 15m, 1h, 1D) and years (1-10), tap Download.
- Server route `GET /api/dukascopy/candles` (server/dukascopy.ts) uses `dukascopy-node` (free public archive, no key). Bid prices, GMT.
- Candles are fetched in 90-day pieces, saved to the existing local history store as they arrive (stop any time, nothing is lost), and the Strategy Tester, Bar Replay and AI read them automatically.
- Live prices and normal chart history are unchanged (Deriv / Binance). Deriv synthetic indices (R_100 ...) are not on Dukascopy and the card says so.
- Run `npm install` (adds dukascopy-node). Test: `npm run test:dukascopy` (symbol mapping).
- NOT yet tested against the real Dukascopy servers (my environment cannot reach them). First thing to try: EUR/USD, 15m, 1 year.

## Strategy Backtester chat now uses the stored history
- Before: the chat backtester only tested the ~1,000 candles on the chart, so the AI said "load 5 years on your chart".
- Now: when history is stored for the chart's market (imported file, Dukascopy download, saved download), "Test editor script" and every AI-written strategy run on all of it (up to 400,000 candles) with your Test settings. The results header shows the real candle count and date range, and the AI is told to quote it.
- If nothing longer than the chart is stored, it behaves as before. Files: PineEditorSheet.tsx (applyBacktest), strategyTools.ts (prompt), PineAiChat.tsx (intro text).
- The stored series must match the chart's market and timeframe (a 15m chart uses 15m or 1m/5m history).

## Dukascopy: indices and commodities
- US Tech 100 (NQ, OTC_NDX) now downloads (Dukascopy USATECHIDXUSD). Also US 500, Wall Street 30, UK 100, Germany 40, Japan 225, France 40, Netherlands 25, Spain 35, Hong Kong 50, Australia 200, Swiss 20, Brent, Platinum, Palladium. Mapping lives in src/utils/dukascopyMap.ts (shared by server and browser).

## Bar Replay toolbar like TradingView + re-pick while running
- New toolbar, TradingView's order: Select bar, Play/Pause, Forward, Speed (menu 10x … 0.3x), Update interval (chart candle or 1m intrabar), Jump to real-time, Settings (jump to date, first bar, random bar), Close.
- Select bar works while the replay is running: it pauses, shows the whole chart again and keeps the replay candle in the middle of the screen (before, the chart jumped to the newest candle, so the candles were out of sight). Press it again to cancel and go back.
- You can drag the chart to look further back while choosing. A finger that starts on the blue line moves the line; a finger anywhere else pans. A tap starts at the line; if the line is off screen, the first tap brings it to the tapped candle and the next tap starts.
- Jump to real-time closes the replay and scrolls to the newest candle.
- Files: ReplayController.tsx (rewritten), lwc/pointerRouter.ts, LightweightChartCanvas.tsx, App.tsx. Tests: poc/e2e_replay_start_mobile.py (now covers re-pick, pan, jump to real-time), _desktop.py. Selectors in e2e_history_import.py updated.

## Fix: chart vanished after tapping Select bar during a replay
- Cause: the price axis stayed frozen on the old price range. Any vertical drag turns auto-scale off, so when Select bar (or a jump: date, first bar, random bar, or start) moved the chart to other candles, they sat above or below the screen and the chart looked empty. The older build also jumped to the newest candles.
- Now auto-scale turns back on whenever replay moves the chart: opening Select bar, starting at the chosen bar, jumping, closing or jumping to real-time.
- Select bar now puts the blue line on the candle the replay is on, instead of the middle of the screen.
- File: src/components/chart/LightweightChartCanvas.tsx. Verified in Chromium (mobile): replay → vertical drag → play → Select bar shows the candles; e2e_replay_start_mobile.py / _desktop.py and replay.test.ts pass.

## Select bar keeps the cut candles hidden (like TradingView)
- Before: pressing Select bar during a replay brought back every cut candle up to the live price.
- Now the candles after the replay point stay hidden while choosing. Drag back and tap any earlier candle to restart from there. Play / Forward move ahead; Close or Jump to real-time show everything again.
- Files: LightweightChartCanvas.tsx (bars stay cut while picking; the old "keep replay candle centred" code is no longer needed, the view simply stays put), ChartPane.tsx (same rule for the candles it passes down).
- Verified in Chromium (mobile): replay at first bar → play → Select bar shows nothing past the replay candle → re-pick an earlier bar starts there. e2e mobile/desktop and replay.test.ts pass.

## Dukascopy: download several timeframes at once
- Menu → Historical Data → Dukascopy card: the timeframe dropdown is now a row of chips. Tick any mix of 1m, 5m, 15m, 30m (new), 1h, 4h (new), 1D, or "Select all", choose how many years, tap "Download N timeframes".
- They download one after another, bigger candles first (quick), so 4h/1h are ready while 1m/5m still run. Progress shows "15m (3 of 5) …". Each timeframe gets its own result line; one failing does not stop the others. Stop keeps what was already saved.
- Your timeframe choice is remembered for next time. Stored list now says "Dukascopy download" instead of "from your file".
- Files: services/dukascopyApi.ts (30m, 4h, downloadDukascopyMany), components/modals/HistoryDataSheet.tsx. Server unchanged (it already accepted 30m and 4h).
- poc/e2e_history_import.py: picker selector fixed (it matched two dropdowns since the Dukascopy card was added).
- Verified in Chromium with a mocked Dukascopy server: 6 timeframes, one forced to fail; 5 saved, failure shown, order 1D → 4h → 1h → 30m → 15m → 5m. history import e2e and dukascopy test pass.
- Known limit: the Pine engine's request.security() still runs on the chart timeframe only (approximated), so a multi-timeframe script does not yet read these stored higher-timeframe candles.
