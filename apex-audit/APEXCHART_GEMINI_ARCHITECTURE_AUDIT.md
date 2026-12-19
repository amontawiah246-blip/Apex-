# ApexChart — Gemini Handover Architecture Audit

**Audit Date:** 2026-12-19  
**Prepared By:** Primary Implementation & Testing Agent (Read-Only Forensic Baseline)  
**Target Codebase:** `/apex/` (snapshot through Round 33; zero production files modified)  
**Independent Final Audit:** Pending later after approved implementation phases

---

## 1. Executive Summary

ApexChart is a React 19 + TypeScript + Vite 8 + Express multi-chart technical analysis and paper-trading terminal built around **TradingView Lightweight Charts `5.2.1`**. It is remarkably feature-dense (30 built-in indicators, ~60 drawing tools, Pine Script v1–v6 execution via PineTS + legacy fallback, MT5-style Strategy Tester, Bar Replay with optional 1m intrabar stepping, multi-broker data adapters for Binance/Binance Futures/Bybit/Bybit TradFi/Deriv/Capital.com/Dukascopy/Pepperstone/IC Markets/FXCM, AI chat assistants, and optional SQL cloud sync).

However, **the codebase carries several architectural, reliability, isolation, security, and licensing risks** that must be understood before any production changes begin:

1. **Protected Renderer Confirmed:** `LightweightChartCanvas.tsx` (1,275 lines) and `src/components/chart/lwc/*` (15 files) cleanly encapsulate Lightweight Charts v5. Earlier references to `SuperChartCanvas` are obsolete; that file no longer exists in `/apex/`.
2. **No Git Repository Present:** Neither `/app/applet` nor `/apex` contains `.git`. Changes cannot be diffed, reverted, or bisected via Git until version control is initialized externally.
3. **Replay Paper-Trading Isolation Bug (Confirmed):** `handlePlacePaperOrder` (`src/App.tsx:1043–1055`) and `handleClosePosition` (`src/App.tsx:1134–1143`) read **live market prices** (`bestQuotes` / `latestPrices`) even when `replay.active === true`.
4. **Pine Legacy Runtime Arbitrary Code Execution Risk (Confirmed):** `src/engine/pineRuntime.ts:328` and `:761` still compile scripts via `new Function(...)`, and `src/engine/pineRun.ts:14–21` routes non-native scripts directly there and falls back to it when PineTS rejects a script.
5. **Licensing Contradiction (Confirmed):** `THIRD_PARTY_NOTICES.md:21` states `attributionLogo: true` is enforced everywhere, while **both** `src/components/chart/lwc/chartOptions.ts:51` and `src/components/chart/LightweightChartCanvas.tsx:274` set `attributionLogo: false`, causing 2 unit test failures in `poc/unit.test.ts`.
6. **Stale Documentation Drift:** `APEXCHART_DEVELOPMENT_STATE.md` stops at Round 17 (2026-12-05), whereas `CHANGES_ROUND18.md` through `CHANGES_ROUND33.md` exist with major additions (Bybit, TradFi, Capital.com, watchlist drag, WheelPopup, broker badges).

---

## 2. Protected Rendering Core (Do Not Replace)

The following files are protected and MUST remain architecturally intact:

| File | Lines | Responsibility |
|---|---:|---|
| `src/components/chart/LightweightChartCanvas.tsx` | 1,275 | Chart lifecycle (`createChart`), series creation/updates, multi-pane layout, study feeding, drawing primitive attachment, crosshair/time-window sync, imperative `ChartCanvasHandle`, `lwcDebugRegistry` |
| `src/components/chart/lwc/drawingPrimitive.ts` | 254 | `ISeriesPrimitive<Time>` bridge painting `drawBackground` (`bottom`) and `drawOverlay` (`top`), axis focus bands, countdown badge, price/time coordinate mapper |
| `src/components/chart/lwc/overlayRenderer.ts` | 398 | Canvas2D renderer for Pine `bgColors`, watermark, session breaks, VPVR, compare lines, Pine `fill()`, `plotcandle`/`plotbar`, `line.new`/`box.new`/`label.new`/`linefill`/`polyline`/`table`, markers, H/L labels, trading lines, drawings, ruler, zoom box |
| `src/components/chart/lwc/drawingController.ts` | 722 | Pure gesture/state machine for tool placement, selection, dragging, handle resizing, magnet snapping, freehand brush/highlighter, ruler, zoom box, crosshair following |
| `src/components/chart/lwc/pointerRouter.ts` | 359 | Distinguishes mouse/touch chart pan/zoom vs drawing hit/drag vs SL/TP line drag vs replay scissors drag vs price-axis vertical pan |
| `src/components/chart/lwc/ChartHud.tsx` | 174 | Ref-driven HTML overlay for touch crosshair, replay scissors veil/line/tag, `+` quick-alert button, dot cursor, placement status banner |
| `src/components/chart/lwc/mainSeries.ts` | 122 | Chart type mapping (`candles`, `hollow`, `volume_candles`, `heikin_ashi`, `ohlc`, `line`, `area`, etc.) |
| `src/components/chart/lwc/chartOptions.ts` | 84 | Theme options, scale options, line width/style mappings, tick formatter |
| `src/components/chart/lwc/seriesFeeder.ts` | 151 | Incremental tail updates vs full `setData` with prepend/eviction range compensation |
| `src/components/chart/lwc/timeAdapter.ts` | 65 | UTC ms ↔ chart seconds conversion, bar normalization |
| `src/components/chart/lwc/timeMapping.ts` | 27 | Fractional bar index ↔ UTC ms interpolation |
| `src/components/chart/lwc/overlayData.ts` | 48 | Compare series time alignment |
| `src/components/chart/lwc/savedView.ts` | 44 | Persists user `barSpacing` / `rightOffset` in `localStorage` |
| `src/components/chart/lwc/straighten.ts` | 17 | Shift/straighten angle lock helper |

**Key Architectural Observation:** Because overlays, Pine drawings, drawings, and trading lines are rendered through `ISeriesPrimitive` (`drawingPrimitive.ts` → `overlayRenderer.ts` → `drawingRenderer.ts`), **visual quality upgrades to labels, zones, SMC drawings, trade-position overlays, and typography can be implemented cleanly inside `overlayRenderer.ts`, `drawingRenderer.ts`, `drawingDefaults.ts`, and React UI overlays WITHOUT replacing Lightweight Charts or altering candle rendering.**

---

## 3. Application Architecture & Component Hierarchy

```text
server.ts (Express + Vite dev middleware / static dist + 60MB JSON body)
 ├── server/brokers.ts      (/api/broker/status, symbols, search, quotes, candles, stream)
 ├── server/capital.ts      (Capital.com session + streaming pool, 40 epics/conn, max 5)
 ├── server/ctrader.ts      (cTrader WS adapter)
 ├── server/bybit.ts        (/api/bybit/* read-only proxy)
 ├── server/dukascopy.ts    (/api/dukascopy/candles for backtesting history)
 ├── server/youtube.ts      (/api/ai/youtube transcript extraction)
 ├── server/videoFrames.ts  (/api/ai/youtube/frames via node:child_process spawn + ffmpeg-static)
 ├── serverSync.ts          (Postgres / MySQL / SQLite app_store + Firebase ID token auth)
 └── AI proxy routes        (/api/ai/providers, /api/ai/models, /api/ai/chat)

src/main.tsx
 └── src/App.tsx (3,074 lines — monolithic state coordinator)
      ├── Data pipeline: marketDataAdapter → useChartData → ChartPane → LightweightChartCanvas
      ├── Layout chrome:
      │    ├── TopToolbar.tsx (770 lines — floating glass pill on desktop, mobile bar)
      │    ├── DrawingToolbar.tsx (541 lines — desktop left rail + MobileDrawingsSheet)
      │    ├── FloatingFavoritesBar.tsx (107 lines — draggable inside chart stage)
      │    ├── MobileNavBar.tsx (55 lines — 5-tab mobile bottom nav)
      │    ├── SymbolWheel.tsx / TimeframeWheel.tsx / WheelPopup.tsx
      │    ├── RightPanel.tsx (1,306 lines — Watchlist, Data Window, Order Book, Alerts, Object Tree)
      │    └── BottomDrawer.tsx (Paper Trading ticket, positions, orders, history, Strategy Tester)
      ├── Chart overlays & editors:
      │    ├── ChartPane.tsx (1,292 lines — data hook, Pine execution, legend, sub-pane headers, modals)
      │    ├── DrawingEditor.tsx (750 lines — floating toolbar + mobile sheet + template manager)
      │    ├── DrawingSettingsDialog.tsx / ColorPanel.tsx / TemplateNameDialog.tsx
      │    ├── PositionTradeDialog.tsx (152 lines — double-tap Long/Short paper trade setup)
      │    └── ReplayController.tsx (154 lines — floating replay bar)
      ├── Modals / Views:
      │    ├── IndicatorsModal.tsx / IndicatorSettingsSheet.tsx / PineInputsSheet.tsx
      │    ├── PineEditorSheet.tsx / PineAiChat.tsx / AiPanel.tsx
      │    ├── StrategyTesterSheet.tsx / TesterTargetPicker.tsx / StrategyReport.tsx
      │    ├── AlertModal.tsx / SymbolSearchModal.tsx / SymbolDetailModal.tsx
      │    ├── ChartSettingsModal.tsx / HistoryDataSheet.tsx / AnalysisHubSheet.tsx
      │    └── JournalAndLibrary.tsx / MobileViews.tsx
      └── Engines (src/engine/):
           ├── indicators.ts (982 lines — 30 built-in indicators + VPVR)
           ├── pineRun.ts (25 lines) → pineTsAdapter.ts (340 lines, PineTS) + pineRuntime.ts (909 lines, legacy)
           ├── pineInterpreter.ts (1,535 lines) + pineV4.ts (177 lines)
           ├── strategyTools.ts (254 lines) + mt5Report.ts (249 lines) + testerRun.ts (149 lines)
           ├── storedFeed.ts (196 lines) + chartTransforms.ts (345 lines)
           └── technicalsRating.ts (549 lines) + libraryContext.ts (299 lines) + pineAi.ts (127 lines)
```

---

## 4. Subsystem-by-Subsystem Forensic Assessment

### 4.1 Drawing Tools & Lifecycle
- **Files:** `drawingRenderer.ts` (1,872 lines), `drawingGeometry.ts` (515 lines), `drawingHandles.ts` (198 lines), `drawingDefaults.ts` (162 lines), `drawingCapabilities.ts` (162 lines), `drawingLevels.ts` (68 lines), `lwc/drawingController.ts` (722 lines), `DrawingEditor.tsx` (750 lines).
- **Strengths:** Clean capability-driven editor (`toolSpec(type)` in `drawingCapabilities.ts`), remembered tool styles (`localStorage` key `apexchart_drawing_looks_v1`), full undo/redo in `App.tsx`, multi-pane drawing support (`paneId` attached per study primitive), per-timeframe visibility, lock/hide, templates, clone, z-ordering, and touch crosshair HUD.
- **Architectural Gaps:**
  - `rect` and `line` text rendering (`paintShapeText`) lacks clipping to shape bounds and clamps only `left`, not `right`.
  - No `drawingGroups` / folders, no multi-selection, no keyboard shortcuts for copy/paste (`Ctrl+C`/`Ctrl+V`) or tool switching.
  - `paintPosition` (`drawingRenderer.ts:1621–1642`) skips checking SL/TP hit on the entry bar itself (`i = touchedAt + 1`), uses a default `25%` risk on `$1,000` (`line 1669`), and double-paints translucent fill over the exited region (`lines 1606, 1648`).
  - `DrawingEditor` toolbar is not offset by `--chrome-top` (`DrawingEditor.tsx:569` uses `top-2`).

### 4.2 Indicators, Settings & Smart Money Concepts (SMC)
- **Built-in Catalog (`src/engine/indicators.ts:36–67`):** 30 standard indicators (13 main-pane, 17 sub-pane). Zero built-in SMC, Order Block, Fair Value Gap (FVG), BOS/CHoCH, or Supply/Demand indicators exist in `indicators.ts`.
- **Where SMC / Zones Come From Today:** Exclusively via (a) **Pine Script indicators** rendered through `overlayRenderer.ts:drawPineDrawings` (`line.new`, `box.new`, `label.new`, `table.new`), or (b) **manual rectangle/text drawings** rendered through `drawingRenderer.ts`.
- **Unsupported Chart Features (`chartCapabilities.ts`):** Footprint, Renko, Kagi, Line Break, Point & Figure, Range, TPO, Session Volume Profile (notice banner shown while rendering candles), order flow, and indicator band fill on built-in indicators (e.g., Bollinger/Keltner/Ichimoku clouds have `fillBetween` in `IndicatorComputation`, but `LightweightChartCanvas.tsx:214–218` ignores `comp.fillBetween`!).
- **Pine Drawings Scope Limitation:** `LightweightChartCanvas.tsx:1043–1045` passes `pine` drawings (`lines`, `boxes`, `labels`, `tables`, `fills`, `markers`, `bgColors`) ONLY to `engine.primitive` (main pane), never to sub-pane primitives.

### 4.3 Chart Toolbars, Context Menus & Object Tree
- **Toolbars:** Floating glass aesthetic (`src/ui/apple.css`), good desktop/mobile separation (`min-[600px]`), `WheelPopup` for mobile pair/timeframe scrubbing (Round 30).
- **Context Menus:** Drawing "More" actions open a bottom sheet (`DrawingEditor.tsx:705–717`) even on desktop rather than a compact pointer-anchored menu. There is no right-click canvas context menu for quick chart actions.
- **Object Tree (`RightPanel.tsx:1066–1225`):**
  - Lists Indicators and Drawings only — **active Pine Scripts are missing**.
  - **Clicking a drawing row does NOT select it on the chart** (`RightPanelProps` has no `onSelectDrawing` callback).
  - No indicator settings button, no indicator z-reorder, no drag-and-drop sorting, no grouping/folders, no search filter.

### 4.4 Pine Script Editor & Execution Architecture
- **Dual Engine (`src/engine/pineRun.ts`):**
  - Native Pine (`//@version=`, `indicator()`, `strategy()`, `library()`, or v1–v4 upgraded by `pineV4.ts`) → **`pinets@0.13.1`** via dynamic import in `pineTsAdapter.ts:140`.
  - Fallback / legacy JS-style scripts → `pineRuntime.ts` (`new Function` at lines `328` and `761`) or `pineInterpreter.ts`.
- **Execution Trigger (`ChartPane.tsx:360–370`):** Runs async with a 150 ms debounce and stale-result drop guard, **on the main UI thread** inside the browser (no Web Worker isolation). Timeout promise (`pineTsAdapter.ts:153`) rejects after 8s, but does NOT abort synchronous CPU loops in the JS event loop once started (relies on `pine.setMaxLoops?.(2_000_000)`).
- **Pine Input Handling:** `getPineInputs` (`pineTsAdapter.ts:328`) exposes metadata to `PineInputsSheet.tsx`, and `bakeInputs` in `testerRun.ts` bakes values for optimization. However, baseline static/test inspection shows `inputs-e2e.mts` reports **`NO EFFECT`** when overriding `last` input on the fallback path!
- **Adapter Gaps:** `pineTsAdapter.ts:173–218` strips `text_halign`, `text_valign`, `text_size`, `text_wrap`, `border_style` from `box.new` and drops `size`, `textalign`, `tooltip`, `yloc` from `label.new`! (This directly degrades SMC/OB/FVG visuals — detailed in the Visual Audit report.)

### 4.5 Bar Replay & Paper-Trading Account Isolation
- **Replay Logic:** `src/utils/replay.ts` + `ReplayController.tsx` + `ChartPane.tsx:321–357`. Supports optional 1m intrabar candle growth (`replayIntrabar`) for 5m–4h charts and separate `workspace.replayPaperAccount` state.
- **Confirmed Isolation Defect:**
  - `handleLiveBarTick` (`App.tsx:801`) guards stepping `paperAccount` during replay on the replayed slot.
  - **HOWEVER**, `handlePlacePaperOrder` (`App.tsx:1048–1055`) fills market orders at `bestQuotes[key]` / `latestPrices[key]` (**live price**) instead of the replay cutoff candle close!
  - `handleClosePosition` (`App.tsx:1143`) similarly closes replay positions at `latestPrices[key]` (**live price**)!
  - On multi-chart layouts, `handleLiveBarTick` only skips the single `replay.slotId`, so another slot showing the same symbol can still step `paperAccount` or trigger alerts against live ticks.

### 4.6 Alerts & Webhook Architecture
- **UI & Storage:** `AlertModal.tsx`, `RightPanel.tsx` (Active / Log sub-tabs), `workspace.alerts` + `workspace.alertHistory` (capped at 100 entries, `App.tsx:1008`).
- **Evaluation:** Client-side inside `handleLiveBarTick` (`App.tsx:812–986`). Alerts stop evaluating when the browser tab is closed or throttled.
- **Webhook Dispatch Defect (`App.tsx:1032–1038`):** Direct client-side `fetch(wh.url, { method: 'POST', ... }).catch(() => {})`:
  - Blocked by browser CORS for Discord/Slack/Telegram/custom APIs.
  - Silently swallows every delivery failure (no status, retry, or delivery log).
  - No server-side SSRF validation because no backend webhook proxy exists.

### 4.7 Backtesting Engine & Strategy Tester
- **Files:** `StrategyTesterSheet.tsx`, `engine/testerRun.ts`, `engine/mt5Report.ts`, `engine/strategyTools.ts`, `engine/storedFeed.ts`, `views/StrategyReport.tsx`.
- **Architecture:** Bar-by-bar simulation via PineTS (not tick-by-tick; explicitly disclosed in UI). Supports Dukascopy/Binance/Deriv stored history in IndexedDB (`historyStore.ts`), MT5-style metrics (PF, recovery factor, Sharpe, LR correlation, balance/equity drawdown, streaks), grid optimization over int/float inputs, and Explore report saving.
- **Known Limits:** Optimization runs synchronously on the main thread (with chunked UI ticks); no walk-forward analysis or Monte Carlo; strategy settings (`capital`, `commission`, `slippage`, `order size`) are regex-injected into the script's `strategy(...)` declaration line by `strategyTools.ts:applyStrategySettings`.

### 4.8 Multi-Chart & Workspace Management
- **Layouts (`TopToolbar.tsx:149–158`):** `1x1`, `1x2`, `2x1`, `1+2`, `3x1`, `2x2`, `2x3`, `4x2`.
- **Sync Options:** `symbol`, `interval`, `drawings`, `crosshair`, `timeWindow` (crosshair & time-window loop-guarded via `sourceSlotId` and `lastUserInput` window in `LightweightChartCanvas.tsx:631,670,1094,1113`).
- **Persistence:** `src/utils/storage.ts` (`localStorage`, debounced) + IndexedDB (`imageStore.ts`, `chatHistory.ts`, `chartAi.ts`, `historyStore.ts`). Optional SQL cloud sync via `serverSync.ts` (Postgres/MySQL/SQLite `app_store` table with last-write-wins timestamp guard + Firebase ID token owner lock).
- **Risk:** `src/App.tsx` is **3,074 lines** holding workspace, replay, alerts, paper trading, undo/redo, AI actions, and modal states in a single root component — making targeted edits high-risk for accidental regressions.

---

## 5. Dependencies, Security & Licensing Audit

### 5.1 Key Dependencies (`apex/package.json`)
- **UI/Chart:** `react@19.0.1`, `react-dom@19.0.1`, `lightweight-charts@5.2.1` (exact pin), `lucide-react@^0.546.0`, `motion@^12.23.24`, `tailwindcss@^4.3.3`
- **Engines/Data:** `pinets@^0.13.1`, `dukascopy-node@^1.52.0`, `fflate@^0.8.3`, `@google/genai@^2.4.0`, `ws@^8.23.1`
- **Server/Sync:** `express@^4.21.2`, `pg@^8.23.1`, `mysql2@^3.26.1`, `jose@^6.2.19`, `firebase@^13.4.0`, `ffmpeg-static@^5.2.0`
- **Lockfile Drift:** Both `package-lock.json` and `bun.lock` are present; `APEXCHART_DEVELOPMENT_STATE.md:64` explicitly flags `bun.lock` as stale.

### 5.2 Security Findings
| Severity | Finding | Location |
|---|---|---|
| **HIGH** | Arbitrary JS execution via `new Function(...)` in legacy Pine fallback | `src/engine/pineRuntime.ts:328, 761` via `src/engine/pineRun.ts:14–21` |
| **MEDIUM** | Client-side webhook `fetch()` with silent failure & no server proxy/SSRF guard | `src/App.tsx:1032–1038` |
| **MEDIUM** | 60 MB JSON request body limit globally applied to all Express routes (DoS surface) | `server.ts:55` |
| **LOW** | `window.confirm` / `window.prompt` used in chart UI flows (fragile in embedded webviews) | `ChartPane.tsx:760`, `PositionTradeDialog.tsx:110` |
| **INFO** | `child_process.spawn` used for ffmpeg frame extraction — requires strict argument array verification during final security audit | `server/videoFrames.ts:15, 35` |
| **INFO** | No `dangerouslySetInnerHTML` or `.innerHTML` hits found in `apex/src` or `apex/server` | Clean grep verified |

### 5.3 Licensing Findings
| Package | License | Current Status | Risk |
|---|---|---|---|
| `lightweight-charts@5.2.1` | Apache-2.0 + `NOTICE` | `attributionLogo: false` in `chartOptions.ts:51` and `LightweightChartCanvas.tsx:274`; `public/third-party/` notice files not synced yet; contradicts `THIRD_PARTY_NOTICES.md:21` | **HIGH** — release blocker until attribution link + NOTICE page are aligned |
| `pinets@^0.13.1` | **AGPL-3.0-only** (or commercial LuxAlgo license) | Used via dynamic import in `pineTsAdapter.ts:140,332` (kept untouched per handover rules) | **HIGH** — requires legal decision (AGPL compliance or commercial license) before public SaaS distribution |
| `ffmpeg-static@^5.2.0` | Package wrapper MIT; bundled binary GPL/LGPL build terms vary | Used by `server/videoFrames.ts` | **MEDIUM** — verify binary license redistribution terms before deployment |

---

## 6. Architectural Risks Summary

1. **Monolithic `App.tsx` (3,074 lines)** and **large `drawingRenderer.ts` (1,872 lines)** increase regression risk during refactors.
2. **No Git repository** prevents safe branching, diff review, and rollback inside this workspace.
3. **Absent `apex/node_modules`** prevents running the full build, `tsc`, PineTS tests, IndexedDB tests, and Playwright browser tests until installed.
4. **Main-thread PineTS + optimization execution** can freeze UI interactions on heavy SMC scripts (1,000+ bars with hundreds of boxes/labels).
5. **Unbounded Pine drawing arrays** on Canvas2D without culling or label de-duplication degrade FPS and visual clarity.
6. **Live-vs-Replay price leakage** compromises paper-trading integrity during Bar Replay.
