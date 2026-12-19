# ApexChart Forensic Repository Audit

**Audit Date:** 2026-12-18  
**Research Directory (isolated):** `/tmp/apexchart-research/`  
**Existing ApexChart Directory (unmodified):** `/apex/`

---

## 1. Executive Summary

All four target repositories were shallow-cloned and audited directly from source code (no merging, no code copied into ApexChart).

| Repository | Commit Audited | Stack | License | Direct Code Reuse Status | Primary Value to ApexChart |
|---|---|---|---|---|---|
| `aztharion/klinechart-ui-core` | `189261ed` (2026-11-11) | TypeScript / React 19 / `klinecharts@10.1.0` | **Apache-2.0** | **Safe with attribution & NOTICE** (renderer-coupled files require adaptation) | Headless React hooks (`useDrawingTools`, `useIndicators`, `useReplay`, `useUndoRedo`, `useLayoutManager`, `useHotkeys`, `useDataExport`), 28 overlay math specs, 13 TV-parity indicator formulas |
| `margbug01/OpenBar` | `b68946d5` (2026-12-18, `v0.20.0`) | Go 1.27.3 desktop app (`mygo`) | **MIT** | **Safe with copyright notice** (must port Go → TypeScript) | Clean-room Pine engine (13,914 lines, no AGPL!), strategy auto-trade runner & journal, bar replay + replay trading, anchored VWAP, orderbook, 30+ `.pine` indicators, Deriv/Binance/Bybit/OANDA adapters |
| `degenview/degenview` | `2189f434` (2026-12-18, `v0.6.0-rc.56`) | Rust workspace (10 crates) | **GPL-3.0-only** | **RESTRICTED — Do NOT copy code** | Reference documentation & architecture patterns only (`pine-debugger.md`, `pine-profiler.md`, `pine-ta-parity.md`, `fibonacci-gann-tools.md`, `chart-sync.md`, `session-stats.md`) |
| `saifullahshafin/open-source-tradingview` | `f8532c31` (2026-11-27) | Python + JS web hub | **AGPL-3.0-only** | **RESTRICTED — Do NOT copy hub code** (note: bundles MIT `lightweight-charts-drawing@0.6.2`) | Architectural reference for multi-engine hub, `lightweight-charts-drawing` (standalone MIT dependency worth evaluating), feed logging & orderflow concepts |

---

## 2. Detailed Repository Breakdown

### 2.1 `aztharion/klinechart-ui-core` (Apache-2.0)
- **Architecture:** Headless React 19 terminal layer (`src/core/headless/`) separated from UI. Designed around `klinecharts@10.1.0` — we **must not** adopt `klinecharts` as a renderer.
- **High-Value Modules Inspected:**
  - **24 Headless Hooks** (`src/core/headless/hooks/`): `useAlerts.ts`, `useAnnotations.ts`, `useChartAxes.ts`, `useCompare.ts`, `useCrosshair.ts`, `useDataExport.ts`, `useDrawingTools.ts`, `useFullscreen.ts`, `useHotkeys.ts`, `useIndicators.ts`, `useLayoutManager.ts`, `useMeasure.ts`, `useOrderLines.ts`, `usePeriods.ts`, `useReplay.ts`, `useScreenshot.ts`, `useScriptEditor.ts`, `useSymbolSearch.ts`, `useTimezone.ts`, `useUndoRedo.ts`, `useWatchlist.ts` (plus loading/settings/theme hooks).
  - **28 Overlays** (`src/core/headless/overlays/`): `abcd`, `anyWaves`, `arrow`, `brush`, `circle`, `eightWaves`, `elliottWave`, `fibRetracement`, `fibonacciCircle`, `fibonacciExtension`, `fibonacciSegment`, `fibonacciSpeedResistanceFan`, `fibonacciSpiral`, `fiveWaves`, `gannBox`, `gannFan`, `longPosition`, `measure`, `parallelChannel`, `parallelogram`, `ray`, `rect`, `shortPosition`, `threeWaves`, `triangle`, `xabcd`.
  - **13 TV-Parity Indicators** (`src/core/headless/indicators/`): `bollTv`, `cci`, `hma`, `ichimoku`, `maRibbon`, `macdTv`, `pivotPoints`, `rsiTv`, `stochastic`, `superTrend`, `vwap`, `window`.
  - **State/Provider Layer** (`src/core/headless/provider/`): `undoRedoStore.ts`, `layouts.ts`, `sharedState.ts`, `watchlist.ts`, `drawingOverlays.ts`.
- **Verdict:** **Best source for React/TS state-management patterns** (undo/redo store, layout manager, hotkeys, TV-parity indicator math verification). Do NOT import `klinecharts` dependency.

### 2.2 `margbug01/OpenBar` (MIT)
- **Architecture:** Mature Go desktop charting & trading app (220 files in `work/`), well-tested (`*_test.go` throughout).
- **High-Value Subsystems Inspected:**
  - **Clean-room MIT Pine Engine (`work/pine/`, 13,914 lines):**
    - `lex.go` (256), `parse.go` (1,021), `compile.go` (1,573), `decl.go` (1,029), `run.go` (748), `builtins.go` (1,352), `obj.go` (1,380), `strategy.go` (1,533), `array.go` (566), `security.go` (426), `udt.go` (390), `table.go` (212), `numformat.go`, `candle.go`, plus `pine_test.go`, `strategy_test.go`, `security_test.go`, `live_parity_test.go`.
    - **Huge strategic significance:** Because ApexChart currently relies on **AGPL-3.0 `pinets@0.13.1`**, OpenBar's MIT Pine compiler/runtime provides a legally clean blueprint (and portable specification) if ApexChart ever replaces `pinets` to become commercially/permissively distributable!
  - **30 Built-in `.pine` Indicators (`work/indicators/`):** `aroon`, `atr`, `bias`, `cci`, `chan`, `cmf`, `dmi`, `donchian`, `hma`, `ichimoku`, `kc`, `linreg`, `mfi`, `obv`, `patterns`, `pivots`, `roc`, `rsi_div`, `sar`, `smc`, `stochrsi`, `supertrend`, `trix`, `vwap`, `vwma`, `wma`, `wr`, plus 3 strategy scripts.
  - **Drawing Engine (`work/drawing*.go`):** `drawing.go` (1,228), `drawing_view.go` (988), `drawing_dialog.go` (685), `drawing_style.go` (467), `drawing_color.go`, `drawing_endpoint.go` — anchors anchored strictly to `{T int64, P float64}` (UTC open time + price).
  - **Bar Replay & Replay Trading:** `replay.go` (524), `replay_steps.go`, `replay_trade.go` (716) — live bars buffer behind the cutoff while hidden and resume seamlessly on exit.
  - **Strategy Runner & Paper Engine:** `strategy_runs.go` (2,528), `strategy_live.go` (2,119), `strategy_view.go` (887), `strategy_journal.go`, `strategy_export.go`, `paper.go` (406), `paper_live.go` (519).
  - **Market Data (`work/market/`, `work/deriv/`):** Adapters for **Deriv**, **Binance**, **Bybit**, **OANDA**, **Bitget**, **Bitstamp**, **Deribit**, **Hyperliquid**, **MEXC**, plus orderbook (`orderbook.go`), depth (`depth.go`), archive/backup (`archive.go`, `backup.go`), and interval aggregation (`interval.go`).
- **Verdict:** **Highest-value repository overall.** MIT license permits direct algorithmic porting to TypeScript with attribution.

### 2.3 `degenview/degenview` (GPL-3.0-only)
- **Architecture:** Native Rust workspace with 10 crates (`alert-core`, `bars`, `chart-core`, `data`, `data-core`, `data-sqlite`, `doji`, `market`, `market-core`, `pine`).
- **High-Value Architecture References (Read-Only, NO Code Reuse):**
  - `crates/pine/`: Full lexer/type-checker/compiler/debugger (`debug/breakpoints.rs`, `stepping.rs`, `evaluate.rs`, `source_map.rs`, `frames.rs`), `builtins/ta/`, `matrix/linalg.rs`, `check/request_rules.rs`, `check/execution_model.rs`.
  - `crates/market-core/` & `crates/market/`: Clean decimals, calendar/session logic, order depth, liquidation & taker flow models, 15+ exchange adapters including Deriv/Binance/Bybit/Coinbase/Kraken/Hyperliquid/Alpaca.
  - `docs/`: Exceptionally clear specifications (`fibonacci-gann-tools.md`, `drawing-tools.md`, `pine-debugger.md`, `pine-profiler.md`, `pine-ta-parity.md`, `chart-sync.md`, `independent-pine-alerts.md`, `session-stats.md`).
- **Verdict:** **DO NOT COPY CODE** due to `GPL-3.0-only` copyleft. Use strictly for independent specification/UX benchmarking (e.g., Fib anchor order, Pine debugger UX, alert independence).

### 2.4 `saifullahshafin/open-source-tradingview` (AGPL-3.0-only)
- **Architecture:** Python server + vanilla JS multi-engine hub (`hub/`) bundling Vela (`@luxalgo/vela@0.9.3`), Vela-pinets (`@luxalgo/vela-pinets@0.2.18`), PineTS (`pinets@0.12.1`), Lightweight Charts `5.2.1`, `lightweight-charts-drawing@0.6.2` (**MIT**), KLineChart `9.8.12`, and KLineChart Pro `0.1.1`.
- **Note on Versions:** ApexChart already has a **newer** `pinets@0.13.1` than this repo (`0.12.1`) and the **exact same** `lightweight-charts@5.2.1`.
- **Notable Findings:**
  - `hub/pine_convert.js`: Masking-based Pine v1–v4 → v5 converter (conceptually overlaps ApexChart's existing `apex/src/engine/pineV4.ts`). Do NOT copy (AGPL-3.0-only).
  - `lightweight-charts-drawing@0.6.2` (**MIT**): Separate upstream package by `deepentropy` designed directly for `lightweight-charts@5.2.1`. Worth evaluating ONLY as an optional reference since ApexChart already has 93 drawing tool types in `drawingCapabilities.ts` / `drawingRenderer.ts`!
  - `hub/feeds/`: Clean feed logging (`feedlog.py`) and `logbus.py` patterns for observing disconnects/gaps.
- **Verdict:** **DO NOT COPY hub code** (`AGPL-3.0-only`). Low marginal value over what ApexChart already built, aside from feed-observability ideas.

---

## 3. Baseline Audit of Existing ApexChart (`/apex/`)

ApexChart is **much further along** than a greenfield prototype (~23,100 LOC across core `src/` and `server/` files):

- **Renderer:** `LightweightChartCanvas.tsx` (1,274 lines) on `lightweight-charts@5.2.1` (Apache-2.0) — **must stay untouched**.
- **Drawings:** **93** `DrawingToolType` entries in `apex/src/types/trading.ts:128–226`, `drawingRenderer.ts` (1,871 lines), `lwc/drawingController.ts` (722 lines), `lwc/pointerRouter.ts` (359 lines), `drawingGeometry.ts` (515 lines), `drawingHandles.ts` (198 lines), `drawingCapabilities.ts` (161 lines), `drawingTemplates`, `undoStack`/`redoStack`, `openObjectTree`.
- **Indicators:** **30** built-in indicators in `apex/src/engine/indicators.ts` (981 lines) including EMA, SMA, WMA, VWMA, HMA, Bollinger, Keltner, Donchian, VWAP, Ichimoku, PSAR, Supertrend, Pivots, Volume+MA, RSI, MACD, Stochastic, StochRSI, ATR, CCI, Will%R, ROC, Momentum, AO, ADX/DMI, Aroon, OBV, MFI, CMF, A/D, plus `computeVPVR()`.
- **Pine Script:** Dual engine (`pineRun.ts`) using `pinets@0.13.1` (**AGPL-3.0-only!**) + `pineV4.ts` upgrader + legacy `pineRuntime.ts` / `pineInterpreter.ts` (contains `new Function` at lines 328 and 761).
- **Backtesting:** `testerRun.ts` + `mt5Report.ts` + `strategyTools.ts` + `storedFeed.ts` (supports multi-year history paging up to 400,000 bars, grid optimization, Sharpe/PF/Recovery/Drawdown, MT5-style reports).
- **Bar Replay:** `utils/replay.ts` + `ChartPane.tsx` (UTC cutoff slicing, gap-safe stepping, intrabar 1m replay reconstruction, separate `replayPaperAccount`).
- **Market Data:** 9 `ProviderId`s (`binance`, `binancefx`, `bybit`, `bybittf`, `deriv`, `pepperstone`, `icmarkets`, `capital`, `fxcm`) + `dukascopy-node` for backtest history + IndexedDB `historyStore` merged via `marketDataAdapter.ts`.
- **Multi-Chart & Sync:** 8 `LayoutMode`s (`1x1`, `1x2`, `2x1`, `2x2`, `1+2`, `3x1`, `2x3`, `4x2`), `SyncOptions`, `NamedLayout`, `WatchlistCollection`, `PriceAlert`, `cloudSync.ts` (`serverSync.ts`).
- **God-file Hotspot:** `apex/src/App.tsx` is **3,073 lines** and holds undo/redo stacks, object tree triggers, AI drawing actions, library saving, layout state, and replay coordination.

---

## 4. Top Strategic Gaps Identified

1. **AGPL-3.0 Exposure (`pinets@0.13.1`):** Already installed in `apex/package.json:47`. Must either obtain a LuxAlgo commercial license OR replace with an MIT clean-room Pine engine (informed by `OpenBar/work/pine`).
2. **Apache-2.0 Attribution Gap:** `attributionLogo: false` in `chartOptions.ts:51` and `LightweightChartCanvas.tsx:274` leaves TradingView attribution unsatisfied until an About/Licences page displays `NOTICE.txt` and `https://www.tradingview.com/`, and fails 2 tests in `poc/unit.test.ts:194–195`.
3. **Unsafe `new Function` Fallback:** `apex/src/engine/pineRuntime.ts:328` (worker) and `:761` (main thread) still use `new Function`.
4. **Monolithic State in `App.tsx` (3,073 lines):** Undo/redo, multi-chart sync, replay state, and drawing actions are tightly coupled to `App.tsx`.
5. **Drawing Engine Completeness Gaps:** Missing multi-selection, clipboard copy/paste, batch lock/hide actions, and unified drawing store extracted out of `App.tsx` (all 93 tool types already exist in types, though rendering/test parity varies).
6. **Multi-Chart 9-Chart Layout & Cross-Chart Sync:** Current `LayoutMode` stops at `4x2` (8 charts); lacks `3x3` (9-chart layout), custom layouts, and cleanly isolated per-slot sync bus.
7. **Unverified Live Environments:** Per `APEXCHART_DEVELOPMENT_STATE.md` and `CHANGES_ROUND31–33.md`, Capital.com live login, Bybit/Binance TradFi live ticks, real mobile Safari gestures, and 14 failing tests in `poc/run_browser_tests.py` (84/98 passing) remain unverified.
