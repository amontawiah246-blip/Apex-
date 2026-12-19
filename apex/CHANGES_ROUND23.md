# Round 23: backtests run only on downloaded data, like the MT5 tester

* **Never the chart.** The Strategy Tester and the AI Backtester read candles only from the history stored on this device (files you imported and data you downloaded). If nothing is downloaded they say so and point to Menu > Historical Data. The old "chart candles" and live-provider fallbacks are gone.
* **Pick any market to download.** Historical Data has a market picker (search + Forex / Metals / Indices / Commodities / Crypto / Stocks) covering all ~1,500 Dukascopy instruments, independent of the chart pair. Downloads and file imports go to the market you picked. "As far back as Dukascopy has" is a new range option.
* **MT5-style test target.** Market (downloaded ones), timeframe (all 21 MT5 timeframes M1..MN1, built from the smallest stored candles) and period (all, last N months/years, custom dates) are shared by the Strategy Tester and the AI chat ("Test data" button).
* **Real multi-timeframe.** `request.security` reads real candles of any timeframe and any downloaded market from the store (StoredFeed, a PineTS data provider). Higher-timeframe values use closed candles only. A script asking for a market that is not downloaded, or candles finer than stored, stops with a clear error instead of approximating.
* The AI is told what data exists (TEST DATA block) and does not rewrite a script when only data is missing.

New: src/engine/storedFeed.ts, src/engine/testerTarget.ts, src/utils/timeframes.ts, src/utils/marketCatalog.ts, src/utils/dukascopyCatalog.json (scripts/build-market-catalog.mjs), TesterTargetPicker, MarketPickerPanel. Test: `npm run test:stored`.

## Strategy list
* The two fake sample strategies (RSI Mean Reversion, ATR Breakout) are removed from the defaults and from saved workspaces (when unedited).
* The tester's Strategy dropdown now lists every strategy: Pine editor scripts, strategies saved in Explore, and strategies backtested before (grouped). Pick any and run a manual backtest.
* The last built-in sample (EMA Golden/Death Cross) is removed too: the app ships with no scripts, and unedited old samples are cleaned from saved workspaces.
* Synced crosshair across linked charts no longer throws when a chart is still starting up: it is skipped until its series has candles and a size.
* Historical Data can download 2-hour candles (built from Dukascopy's 1-hour candles on the server, since Dukascopy has no 2h). Test: poc/dukascopy2h.test.mts
* Dukascopy downloads: a reply that is not a candle list (gateway timeout page, empty reply) is retried 4 times and reported with what came back instead of 'rows is not iterable'; the host cuts slow requests with a 504 page, so 1m is asked for in 3-day pieces, 5m-15m in 7-day, 30m-2h in 14-day (4h and 1D stay 90 days).
