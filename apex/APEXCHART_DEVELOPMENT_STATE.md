# ApexChart development state

Last updated: 2026-12-01. Source of truth for what is built, what was actually executed, and what is not verified.

## Rules for whoever edits this next
- Keep TradingView **Lightweight Charts 5.2.1** as the chart engine (owner's decision). Candles, scales,
  scrolling, pinch zoom and panes belong to the library; do not replace it with a custom canvas.
- Each drawing tool has its **own** look, toolbar and settings. Do not fall back to trendline controls.
- The floating favorites toolbar lives only inside the chart workspace.
- The OHLC / change / volume numbers at the top of the chart are off by default.

## Architecture
`DataSource (Binance/Deriv) -> useChartData -> ChartPane -> LightweightChartCanvas`

| File (under `src/components/chart`) | Role |
|---|---|
| `LightweightChartCanvas.tsx` | chart lifecycle, series, panes, range handling, studies, sync, snapshot handle |
| `lwc/pointerRouter.ts` | decides whether a mouse/touch gesture belongs to a drawing, a trade line or the chart |
| `lwc/drawingController.ts` | placement, selection, drag, handles, brush, paths, ruler, zoom box, magnet (pure logic) |
| `lwc/drawingPrimitive.ts` + `lwc/overlayRenderer.ts` | paint drawings and overlays inside the library canvas |
| `lwc/ChartHud.tsx` | HTML overlay: placement banner, Finish/Cancel, quick-alert button |
| `lwc/chartOptions.ts`, `lwc/mainSeries.ts` | theme/scale options and main series per chart type |
| `drawingCapabilities.ts` | **what each tool can edit** (drives the toolbar and the settings window) |
| `drawingDefaults.ts` | factory look of each tool |
| `drawingLevels.ts` | Fibonacci / Gann levels per tool |
| `drawingGeometry.ts` | shapes shared by painting and tapping |
| `drawingRenderer.ts` | tool-specific painting and hit testing |

To add a tool setting: change `drawingCapabilities.ts`, then honour it in `drawingRenderer.ts`.

## Drawing on a phone
Pick a tool: a crosshair appears. Drag anywhere to move it, tap to place the point. Brush and
highlighter draw under the finger. Path / polyline / ghost feed show **Finish**. A swipe that starts on
an unselected drawing scrolls the chart; tap a drawing to select it, then drag it.

## Not supported yet
See `UNSUPPORTED_FEATURES` in `chartCapabilities.ts`:
- Footprint, Renko, Kagi, Line Break, Point & Figure, Range, TPO and session volume profile chart types
  (candles are shown, with a notice)
- order flow
- replay start hover guide
- indicator band fill

## What was executed (2026-12-01)
The real `lightweight-charts` package, `lucide-react` and `motion` could **not** be installed in the build
sandbox. Browser runs used a hand-written **stand-in** for the chart library and mock Binance/Deriv data.

- Unit tests: 59 controller + 18 overlay + 49 unit, all passed.
- App-level browser checks on the stand-in (phone and desktop, not shipped in this folder): 140 passed.
- All drawing tools rendered side by side: each distinct and tappable.
- `poc/run_browser_tests.py` on the stand-in: 97 of 98 passed. The miss (L1, TradingView logo in the DOM)
  is because the stand-in draws no logo; `attributionLogo: true` is set.
- Type check against stand-in type declarations: two messages, `engine/pineInterpreter.ts` line 1423
  (`m` possibly null) and the `index.css` import in `main.tsx`.

## Not verified - check these first on the real library
1. `npm install`, `npm run notices:sync`, `npm run lint`, `npm run build`.
2. `npm run test:unit`, then `npm run poc:serve` + `npm run poc:browser-test`.
3. Library calls most worth watching: price scale `getVisibleRange` / `setVisibleRange`,
   `takeScreenshot`, pane `getHTMLElement`, `series.getPane`, `scrollToPosition`,
   `coordinateToLogical` / `coordinateToPrice`, `setCrosshairPosition`.
4. Real phone: scroll, pinch, long-press crosshair, drawing, dragging stop-loss lines.
5. Volume pane scale.
6. `bun.lock` is stale. A Licences/About page should link the NOTICE (`THIRD_PARTY_NOTICES.md`).

## Interface redesign (2026-12-01): Apple-style light and dark
- Colours are semantic tokens in `src/ui/theme.css` (`page`, `sheet`, `surface`, `elevated`, `fill`,
  `line`, `ink`, `ink-2`, `ink-3`, `accent`). Use these utilities; do not add new `dark:` colour pairs.
- Floating glass toolbars with auto-hide: `src/ui/apple.css`, `src/ui/chromeAutoHide.ts`.
- Popups use `ui-scrim` + `ui-sheet`. A sheet header marked `data-sheet-handle` plus a close button marked
  `data-sheet-close` gives swipe-down-to-dismiss on phones (`src/ui/sheetGesture.ts`).
- Phone watchlist actions (Chart, Remove) are revealed by swiping a row sideways.
- Drawing engine, data feeds and indicator maths were not redesigned.

### Verified on the real libraries (replaces the stand-in results above)
- `tsc --noEmit` and `vite build` pass; unit tests pass.
- `poc/run_browser_tests.py`: 84 of 98, the same count and the same test groups failing as on the untouched
  upload (B1, A4, D3, P4, P13, C7, T1 x7, F3). These still need investigating.
- 35 UI interaction checks (Chromium, phone and desktop sizes, mock market data).
- Not verified: real iPhone / Safari, real trackpad gestures, live Binance / Deriv feeds.


## Update 2026-12-01 (round 3)
- **Drawing settings are remembered per tool** (`drawingDefaults.ts`: `rememberLook`, `getDefaultStyle`, `getDefaultExtras`, stored in
  localStorage `apexchart_drawing_looks_v1`). "Reset settings" / "Apply default template" use `getFactoryStyle`.
- **Crosshair on every tool**: chart crosshair always visible while a tool is active; the HUD crosshair with price/time
  follows the finger while moving or stretching a drawing (e.g. the stop/target of a position) and while brushing
  (`drawingController.followCrosshair`).
- **Names like TradingView**: `utils/symbolNames.ts` (`tvTicker`, `tvDescription`). Feed ids (frxXAUUSD, OTC_NDX) are unchanged
  for data requests; only what is shown changes. Edit the tables in that file to rename instruments.
  Deriv's index is shown as NAS100 (it is NOT the CME NQ futures contract).
- **Bad network**: the chart shows only a spinning circle while loading or without connection and reloads by itself
  (retry every 2-8 s, on `online`, and when the app returns to the foreground only if data is missing).
  Fix for the blank chart after a reload: coming back from an empty data state now resets the view and price scale
  (`fresh` in `LightweightChartCanvas`).
- Not verified on the real library or a real phone (see above).


## Update 2026-12-02 (round 4): real Pine engine (PineTS)
- **Native Pine v5/v6 now runs on PineTS** (`pinets@0.13.1`, LuxAlgo). Files: `engine/pineTsAdapter.ts` (maps PineTS output to
  `PineExecutionResult`), `engine/pineRun.ts` (`runPine`: native Pine -> PineTS, falls back to the old interpreter, old JS-style
  scripts -> old runtime). `ChartPane` runs scripts async (150 ms debounce, stale runs dropped); the Run Backtest button uses `runPine`.
- Supported on the chart: plot (line/histogram/circles, main + sub pane), hline, bgcolor, plotshape/plotchar markers, fill() bands,
  line.new / box.new / label.new (extend, dashed/dotted), alerts, strategy trades + metrics, request.security multi-timeframe.
- Not drawn yet: linefill, polyline, table, plotcandle/plotbar, plotarrow styling; input.*() settings panel is not generated from the script.
- PineTS loads lazily (own ~800 kB chunk) the first time a native script runs.
- Check with `npm run test:pine` (6 scripts: RSI, Bollinger+fill, MTF, swing boxes/lines/labels, strategy, error case).
- Run in Node on synthetic bars only. NOT verified: a real phone/browser, real Binance/Deriv bars, a long list of real TradingView scripts.
- **LICENCE:** PineTS is AGPL-3.0 (or a paid commercial licence from LuxAlgo). See `THIRD_PARTY_NOTICES.md`. Decide before shipping the app to others.


## Update 2026-12-03 (round 7)
- **Pine AI chat**: History tab, composer model pill, attachments (images, video frames, PDF, text files). New files:
  `services/chatHistory.ts`, `utils/attachments.ts`; `modals/PineAiChat.tsx` rewritten; `server.ts` accepts `files` (PDF) and a 60 MB body.
- **Merged from apexchart-fixes.patch** (patch was made against a different tree that still had `SuperChartCanvas.tsx`, which is not
  in this project, so that file's hunk was skipped): drawingRenderer position-tool fix (trade only starts after price touches entry),
  chart margins 5%/6% with migration of old 16%/8%, top-bar logo (`utils/apexLogo.ts`, rebuilt from the patch's favicon), favicon,
  0.5 px line width (ColorPanel, drawingCapabilities), default drawing width 1.
- NOT verified: `npm install`, `npm run lint`, `npm run build`, a real browser or phone. Only the history store logic was run (Node, memory fallback).
  New code was type-checked only against stub declarations.
- **Chart logo (2026-12-03, transparent PNG, light/dark variants in utils/apexLogo.ts):** the library's own TradingView logo is off (`attributionLogo: false`); the ApexChart mark is an `<img data-testid="apex-logo">`
  at the bottom-left of each chart, 32 px above the bottom (just above the time axis). On phones the symbol / timeframe bar is now docked **below** the
  time axis (chart `mb-[60px]`, bar `bottom-1.5`, no auto-hide), so the order top to bottom is: logo, time axis, symbol/timeframe bar, nav.
  Poc test L1 now looks for the Apex logo. **Licence:** TradingView Lightweight Charts (Apache-2.0 + NOTICE) asks apps to credit TradingView; keep a
  visible credit/link to tradingview.com in a Licences/About page (see THIRD_PARTY_NOTICES.md). Not rendered or tested on a real phone.


## Update 2026-12-03 (round 9): Strategy Backtester
- **Pine editor -> Backtest** opens `PineAiChat` in `mode="backtest"` (same chat, history, attachments as the indicator AI; separate
  history list, strategy system prompt `BACKTEST_SYSTEM_PROMPT`, results card, test settings). The engine is the existing PineTS runner:
  nothing new was added to run strategies.
- `engine/strategyTools.ts`: `applyStrategySettings` writes capital / order size / commission / slippage into the script's `strategy(...)`
  line (PineTS reads them from there, not from `workspace.strategySettings`), `describeBacktest` (text sent to the AI, with small-sample /
  zero-trade / drawdown warnings), `makeReport` (thinned copy for Explore: <=120 equity points, <=200 trades), `extraStats`.
- **Save results to Explore** -> `workspace.strategyReports` (type `StrategyReportEntry`); Explore has Indicators | Strategies tabs
  (`JournalAndLibrary.tsx`). Same script + symbol + timeframe updates its card. "Test again" reopens the backtester on the open chart.
- If an indicator is open in the editor when the AI writes a strategy, the strategy goes into a NEW script (`applyBacktest` in `PineEditorSheet`).
- A backtest covers only the candles loaded on the chart. Not built: parameter optimisation, walk-forward, Monte Carlo.
- Tested: `npm run test:backtest` (20 checks on the real PineTS engine, synthetic bars), `tsc --noEmit`, `vite build`. NOT tested: the AI calls
  (no keys in the sandbox), a real browser or phone.
- `npm run test:unit` has 2 failing LICENSE checks (attributionLogo) that were already failing in round 7.

## Update 2026-12-03 (round 10): ported fixes + chart AI
- Label text no longer draws a box behind the words. Favourites bar and drawing toolbar no longer auto-hide.
- Bar Replay shows a crosshair; drag it, release, tap "Start replay here".
- Pine scripts in the legend: tap to show Settings / Editor / Hide / Delete.
- Double tap a Long/Short box -> `PositionTradeDialog` (entry, SL, TP, size, market or pending, close now, SL to entry). Orders and positions carry `drawingId`.
- `components/ai/AiPanel.tsx`: animated AI orb in the phone pill and desktop toolbar. Uses the same server proxy and model picker selection as Pine AI (`apex.ai.selection`).
  Chat history in IndexedDB (`chart_ai_chats_v1`). "Share screen" = Live mode: a dock under the chart, a fresh chart snapshot + candle data on every message.
  The AI draws by ending its reply with a ```chart-actions JSON block (hline, trendline, zone, position, fib, text, clear), applied by `applyAiActions` in App.tsx; its drawings have `ai_` ids.
- Watchlist prices: `components/ui/PriceText.tsx` (tabular figures, tick flash, soft change pill).
- NOT tested with a real AI key, real phone or Safari. Mobile browsers have no true screen capture, so Live mode shares the chart itself.


## Update 2026-12-03 (round 11): Explore -> Strategies full report
- `components/views/StrategyReport.tsx` (new): Strategies list = compact cards (net %, verdict, equity, 4 stats); tap opens a full report with tabs
  Overview (net profit, equity + drawdown charts, chart screenshot, scorecard, summary), Performance (returns, win/loss donut, long vs short, risk,
  per-trade P/L bars, monthly return heatmap), Trades, How it works (idea, trading rules, script settings, test setup, strengths, watch-outs, Pine code).
- Saving a backtest now stores `extra` stats + `monthly` returns (`strategyTools.reportExtra / monthlyReturns`) and the AI write-up uses a labelled
  format (`STRATEGY_BRIEF_SYSTEM`, `strategyBriefPrompt`) parsed by `parseStrategyBrief`. Older saves still open (fallbacks).
- Tested: `tsc --noEmit`, `test:backtest` (20 pass), rendered in Chromium at 390 px with a real PineTS backtest. NOT tested: a real AI reply, a phone.


## Update 2026-12-03 (round 13): database sync
- `serverSync.ts` (Postgres / MySQL / SQLite adapters, `app_store` table, last-write-wins guard, optional Google-only lock via Firebase ID token +
  `OWNER_EMAIL`), `src/services/cloudSync.ts` (debounced upload, startup compare/restore, first-run upload, Google sign-in), hooks in
  `storage.ts`, `imageStore.ts`, `chatHistory.ts`, `chartAi.ts`, `CloudSyncCard` in Menu. New deps: pg, mysql2, jose, firebase.
- Tested here: API on SQLite (save, older write rejected, list, delete, 401 without sign-in), browser test with two fresh browsers
  (device B restored theme, screenshot and chat from the database), tsc, vite build.
- NOT tested: real Cloud SQL (Postgres/MySQL drivers), real Google sign-in / token check, a real phone. Cloud SQL env var names are my choice:
  tell AI Studio which secrets to create (see AI_SETUP.md).


## Update 2026-12-05 (round 17): Explore saving, MT5-style Strategy Tester, TradingView compatibility
- **Pine editor Save** (cloud icon / Ctrl+S / menu "Save to Explore"): saves the script, compiles it against the chart's candles (`onCompile`, no need to
  add it to the chart) and writes it to Explore (`handleSaveScriptToExplore` in App.tsx, no AI needed). A script that fails to compile is kept in the editor but
  not sent to Explore. A script named "Untitled/My indicator..." takes the title from `indicator("...")` / `strategy("...")`. `IndicatorEntry.kind` = indicator | strategy.
- **Explore cards**: "Add to chart" / "Remove from chart" (`handleToggleLibraryScript`; recreates the script if it was deleted from the editor), Strategy badge, Backtest button.
  Explore is updated only on an explicit Save, never by autosave.
- **Strategy Tester** (`components/modals/StrategyTesterSheet.tsx`, opened by the editor's Backtest button; the AI backtest chat is still reachable from its AI button):
  Settings (strategy, symbol, timeframe, period or custom dates with history download, deposit, order size, commission, slippage, script inputs), Report
  (MT5 report: PF, expected payoff, recovery factor, Sharpe, LR correlation, balance + equity drawdown absolute/maximal/relative, long/short, streaks), Graph (balance + equity per
  candle), Trades (deals), Optimization (grid over int/float inputs, rank by profit / PF / recovery / Sharpe / drawdown, "Use" re-runs a pass), Journal.
  Engine: `engine/mt5Report.ts`, `engine/testerRun.ts` (`downloadHistory`, `runStrategyTest`, `runOptimization`, `bakeInputs`). "Save to Explore" stores the tested parameters
  in the script copy and uses `handleSaveBacktest` with a `context` (market/period can differ from the chart).
  Modeling is bar by bar like TradingView (not tick by tick like MT5): the screen says so.
- **TradingView compatibility**: `engine/pineV4.ts` upgrades Pine v1-v4 scripts to v5 (line numbers preserved); plot `offset`, per-bar plot colours (sub-pane histograms), `barcolor()`
  and open trades are now handled in `pineTsAdapter.ts`.
- Tests: `npm run test:mt5` (34 checks; pass a folder of .pine files as an argument to also compile them). Browser check of the tester with synthetic candles: start, report, graph,
  trades, optimization, save, Explore toggle, no console errors.
- NOT verified: real Binance/Deriv history download, a real phone, the AI backtest chat, `barcolor` and per-bar colours on the live chart (type-checked only).
- Known limits: plot `offset` drops values that land after the last candle (no future projection); main-pane (overlay) plots keep a single colour; Pine libraries/imports are not supported;
  `npm run test:unit` still has the 2 LICENSE attributionLogo failures.
