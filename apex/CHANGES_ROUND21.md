# Round 21 — Bar Replay now starts like TradingView
- Tap Replay: a blue scissors line appears on a candle near the middle of the chart; everything to its right is dimmed (the hidden future).
- Drag anywhere on the chart to slide the line (it snaps to candle centres, label "Re: <date>" under the line). Chart does not pan while choosing.
- Tap anywhere on the chart (no drag) to start the replay at the line. The old "Start replay here" button still works.
- A plain tap no longer jumps the line to the finger; it confirms the line where it is.
- Mouse: line follows the cursor, click starts.
- Files: lwc/ChartHud.tsx (scissors, veil, tag), lwc/pointerRouter.ts (tap vs drag), LightweightChartCanvas.tsx (scissors state, initial placement), ChartPane.tsx (hint text).
- Replay maths (utils/replay.ts) unchanged.
- Taps in the indicator panes (volume etc.) now also start replay; before, only taps in the price pane did. Verified in real Chromium (mobile touch + desktop mouse): open, drag, tap-to-start, step, play. Tests: poc/e2e_replay_start_mobile.py / _desktop.py (need the dev server on :3000; they mock Binance data).

# Round 21 (part 2) — years of historical data
## What was limiting you
- The chart loaded ~1,000 candles; the Strategy Tester capped a test at 60,000 candles and periods stopped at 2 years.
- Binance/Deriv free history is not guaranteed to reach 5-6 years for every market and timeframe, and a replay date older than the loaded candles gave an empty chart.

## What is new
- **Historical data sheet** (Menu → "Historical Data", Analysis hub → "Historical data", and a link inside the Strategy Tester): pick CSV / TXT / **ZIP** files (HistData, Dukascopy, MT4/MT5 exports, TradingView exports, any time+OHLC file). Choose the file's time zone (HistData = EST, Dukascopy = GMT, brokers = UTC+2/+3), choose which timeframes to keep, save. Several files at once are merged (e.g. one ZIP per year).
- **Local history store** (IndexedDB, `services/historyStore.ts`): candles are kept on the device in 30-day chunks with the exact ranges they cover. Larger timeframes are built from smaller ones (1h/4h/1D from 15m or 1m). Weekly/monthly still come from the provider.
- **Everything reads it automatically** (`services/marketDataAdapter.ts`): chart scroll-back, Bar Replay, the Strategy Tester and the AI all go through the same data source. The provider's own candles win where both exist; the store fills older years.
- **Strategy Tester**: periods 3 / 5 / 6 / 10 years; limit raised 60,000 → 400,000 candles (300,000 candles ran in ~3.6 s in Node); every download is saved for next time, and a note tells you if the free source only reaches back to a later date.
- **Bar Replay**: "Jump to date" now loads history back to that date first (a toast says so); if the market has nothing that old, replay starts at the oldest candle and tells you.
- **AI**: the chart context now includes the loaded span, one line per year (open > close, change, high/low) and recent monthly closes; the AI backtester already receives the full downloaded period.
- Fixed a crash: `Math.max(...candles)` threw "Maximum call stack size exceeded" once ~120,000 candles were loaded (symbol detail sheet, strategy report).

## Tests
- `npm run test:history` (parser, store, AI overview: 43 checks), `poc/e2e_history_import.py` (real Chromium: import a 6-year ZIP, store it, replay jump to 2021, 5-year download + backtest).
- Known, unchanged: 2 licence checks in poc/unit.test.ts fail on round 20 too (attributionLogo is switched off on purpose).
