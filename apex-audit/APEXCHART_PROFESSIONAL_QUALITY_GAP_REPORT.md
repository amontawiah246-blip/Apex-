# ApexChart — Professional Quality & Functionality Gap Report

**Audit Date:** 2026-12-18  
**Scope:** Full functional, visual, interaction, integration, and test-coverage audit of `/apex/` against professional charting workstation standards (TradingView baseline).  
**Production Code Modified:** **None.** Read-only audit; Phase 1 has **not** started.  
**Protected Renderer:** `apex/src/components/chart/LightweightChartCanvas.tsx` (1,274 lines) and `lwc/*` remain untouched.

---

## 0. Verification Environment Disclosure (Strict Honesty)

Before scoring, note exactly what could and could not be executed in this sandbox:

- **`apex/node_modules`:** Not installed in this environment.
- **Playwright / Chromium:** Not installed (`ModuleNotFoundError: No module named 'playwright'`).
- **Live browser screenshots & live `npm run test:*`:** Could **not** be executed in this turn without installing packages into `/apex/` (forbidden by read-only rule) or modifying the host environment.
- **Evidence basis used for this report:**
  1. Direct line-by-line source inspection across `apex/src/App.tsx` (3,073 lines), `ChartPane.tsx` (1,291 lines), `LightweightChartCanvas.tsx` (1,274 lines), `drawingRenderer.ts` (1,871 lines), `RightPanel.tsx` (1,305 lines), `BottomDrawer.tsx` (1,870 lines), `PineEditorSheet.tsx` (808 lines), `DrawingSettingsDialog.tsx` (783 lines), `DrawingEditor.tsx` (749 lines), `TopToolbar.tsx` (769 lines), `DrawingToolbar.tsx` (540 lines), `IndicatorsModal.tsx` (581 lines), `IndicatorSettingsSheet.tsx` (209 lines), `AlertModal.tsx` (434 lines), `ReplayController.tsx` (154 lines), `ChartSettingsModal.tsx` (680 lines), `SymbolSearchModal.tsx` (515 lines), `StrategyTesterSheet.tsx` (654 lines), `storage.ts`, `indicators.ts`, `replay.ts`, `pineRun.ts`, `pineRuntime.ts`, `pineTsAdapter.ts`, `testerRun.ts`, and `mt5Report.ts`.
  2. Static audit of all **25 test files** in `apex/poc/`.
  3. Recorded real-library verification outcomes from `apex/APEXCHART_DEVELOPMENT_STATE.md` (lines 75–80, 139–141, 189–193) and `CHANGES_ROUND31–33.md`.

---

## 1. Executive Scorecard Summary (1–10 Scale)

*Scoring key: 9–10 = TradingView-grade & proven by automated tests; 7–8 = solid core with targeted UX/test gaps; 5–6 = functional but inconsistent, unfinished, or buggy; 1–4 = critical defects or blocking gaps.*

| # | Subsystem | Score | Headline Verdict |
|---|---|---:|---|
| 1 | Drawing Tools & Lifecycle | **6.5 / 10** | Huge 93-tool catalog and strong LWC bridge, but no multi-select, no copy/paste, Object Tree edits bypass undo/redo, and unverified visual parity on real LWC. |
| 2 | Indicators Engine & Catalog | **7.0 / 10** | 30 solid built-in indicators + `commitOnClose` honored, but no per-series colors/styles, no source selector in settings sheet, no MTF built-ins, and 14/98 browser test misses include indicator-aligned chart types. |
| 3 | Indicator Settings UI | **4.5 / 10** | Single color/width only; misses multi-plot styling, source picker, visibility tab, reset button, and uses a different CSS visual system (`#0A84FF` Apple vars) than drawings (`#2962FF`). |
| 4 | Chart Toolbars & Favorites | **6.5 / 10** | Functional desktop + mobile layouts; 14 of 34 `TopToolbar` buttons and 4 of 16 `DrawingToolbar` buttons lack `title=`/`aria-label=`; sparse global keyboard shortcuts. |
| 5 | Context Menus | **2.0 / 10** | **No desktop right-click context menu on the chart canvas.** `pointerRouter.ts:329` intercepts `contextmenu` only to suppress default behavior. |
| 6 | Object Tree | **4.5 / 10** | Lists indicators & drawings with naive `z ± 1`, but **edits bypass undo/redo**, no click-to-select-on-chart, no search, no groups, no drag reorder, and missing tooltips on lock/hide/delete icons. |
| 7 | Watchlists | **7.0 / 10** | Multi-watchlist, flags, reorder, provider badges, live Binance/Deriv/Bybit/Capital.com wiring; Capital.com/Bybit/Binance TradFi live feeds unverified in production. |
| 8 | Symbol Search | **6.0 / 10** | Clean multi-provider + formula search; missing arrow-key keyboard navigation across results, no recent symbols list, and no quick pin/star from keyboard. |
| 9 | Multi-Chart Layouts & Sync | **6.0 / 10** | 8 layouts (`1x1`..`4x2`) and 5 sync flags work; missing `3x3` (9-chart) and custom grids, no per-group sync, no replay sync, and replay bleeds into sibling paper trades. |
| 10 | Pine Script Editor & Runtime | **5.0 / 10** | **Two competing editors** (`BottomDrawer` vs `PineEditorSheet`), stale capability disclaimer (`PineEditorSheet.tsx:738`), main-thread `pinets` (`AGPL-3.0`), `new Function` still present in `pineRuntime.ts:328,761`, and no live-chart `request.security()` feed. |
| 11 | Strategy Backtesting | **7.0 / 10** | Strong MT5-style metrics, 400k-bar paging, `StoredFeed`, optimization grid; missing walk-forward, Monte Carlo, worker-pool execution, intrabar 1m fill magnifier, and regex-based `bakeInputs()` is fragile. |
| 12 | Bar Replay | **5.5 / 10** | Clean core + gap-safe stepping + 1m intrabar growth + date jump, **but critical replay paper-trading fill bug (`App.tsx:1046–1055`), no step backward, inconsistent "blue line" vs "scissors" copy, local-timezone date picker bug, and no stats/hotkeys.** |
| 13 | Alerts Engine | **4.5 / 10** | Rich modal (`crossing`, channels, RSI, drawing, expiry, placeholders), **but alerts only evaluate on mounted chart slots**, **webhooks POST directly from the browser (CORS failures silently swallowed)**, and no server/worker evaluator. |
| 14 | Volume Profile (VPVR & Drawing VP) | **6.0 / 10** | Both visible-range VPVR (`overlayRenderer.ts:91`) and `fixed_vp`/`anchored_vp` (`drawingRenderer.ts:879`) exist; lacks POC/VAH/VAL configuration, up/down split toggle parity, and accuracy unit tests. |
| 15 | Workspace Management & Persistence | **6.5 / 10** | Dual `localStorage` + IndexedDB timestamp-guarded sync + optional Cloud SQL (`serverSync.ts`) + named layouts + saved screens; missing JSON export/import backup and automated full-workspace round-trip tests. |
| 16 | Settings, Dialogs & Visual Coherence | **5.0 / 10** | Broad settings (`ChartSettingsModal`), **but 3 competing dialog styling systems**, **5 native `window.confirm` / `window.prompt` calls** (including chained prompts in `PositionTradeDialog.tsx:110`), and missing About/Licences page. |

**Overall Weighted Platform Readiness Score: `5.7 / 10`** — *Feature-rich foundation with genuine engineering depth, held back by cross-system bugs, inconsistent UI polish, native browser dialogs, missing context menus/shortcuts, unverified live feeds, and test/licensing blockers.*

---

## 2. Detailed Subsystem Assessments

### 2.1 Drawing Tools & Lifecycle — **6.5 / 10**
- **Existing Implementation:** 93 `DrawingToolType` entries (`trading.ts:128–226`), `drawingCapabilities.ts` (161 LOC), `drawingDefaults.ts` (161 LOC), `drawingLevels.ts` (68 LOC), `drawingGeometry.ts` (515 LOC), `drawingHandles.ts` (198 LOC), `drawingRenderer.ts` (1,871 LOC), `lwc/drawingController.ts` (722 LOC), `lwc/pointerRouter.ts` (359 LOC), `DrawingEditor.tsx` (749 LOC), `DrawingSettingsDialog.tsx` (783 LOC).
- **Lifecycle Audit:**
  - *Activation / Cursor / Placement / Create / Select / Drag / Resize / Style:* Implemented and modularly driven by `toolSpec()`.
  - *Property Editing & Templates:* Strong (`DrawingSettingsDialog` supports Style / Text / Coordinates / Visibility + table editor + remembered per-tool defaults).
  - *Lock / Hide / Delete:* Supported per object; `Delete`/`Backspace` deletes selected unlocked drawing (`ChartPane.tsx:410–422`).
  - *Undo / Redo:* Present in `App.tsx:410–429`, scoped per slot, **BUT Object Tree edits bypass it** (`App.tsx:2376`).
  - *Copy / Paste / Duplicate:* **Missing.** No clipboard commands or `Ctrl/Cmd+C/V/D`.
  - *Multi-Selection:* **Missing.** Single `selectedDrawingId` only.
  - *Persistence & Timeframe/Replay Survival:* Anchored to `{ time, price }` UTC ms via `timeToLogicalIndex()`, saved per `provider:symbol` in `drawingsBySymbol`.
- **Defects & Risks:**
  - Native desktop right-click actions missing on drawings (duplicate, clone to all charts, bring to front, add alert on line).
  - `fib_time_zone` and other bar-index tools need automated tests across weekend/session gaps and timeframe switches.
  - `unit.test.ts` + `controller.test.ts` (43 checks) + `overlay.test.ts` (14 checks) cover pure math, **not** visual pixel correctness on real LWC for all 93 tools.
  - Real iOS/Safari pinch vs drag not yet verified.
- **Recommended Improvements:** Build headless `drawingStore` with command-based undo/redo (routing Object Tree + AI actions + chart gestures through ONE store), add multi-select + copy/paste/duplicate, add keyboard shortcuts (`Alt+T`, `Alt+H`, `Ctrl+D`), and add geometry regression tests per tool family.
- **Acceptance Criteria:** Every drawing edit (including Object Tree delete/lock/hide/z-order) is undoable; multi-select drag/delete works; copy/paste works within and across charts; all core tool families pass coordinate-invariance tests across `1m→15m→1D` and zoom changes.

### 2.2 Indicators Engine & Catalog — **7.0 / 10**
- **Existing Implementation:** 30 built-in indicators in `apex/src/engine/indicators.ts` (981 LOC) including EMA, SMA, WMA, VWMA, HMA, Bollinger, Keltner, Donchian, VWAP, Ichimoku, PSAR, Supertrend, Pivots, Volume+MA, RSI, MACD, Stoch, StochRSI, ATR, CCI, Will%R, ROC, Momentum, AO, ADX/DMI, Aroon, OBV, MFI, CMF, A/D. `IndicatorsModal.tsx` (581 LOC) supports Favorites, My scripts, Technicals, Categories, Templates, and timeframe visibility.
- **Verified Strength:** `commitOnClose` **is** genuinely implemented at `indicators.ts:253–254` (excludes trailing unclosed bar). Sequential indicator-on-indicator pass runs in `LightweightChartCanvas.tsx:180+`.
- **Defects & Missing Capabilities:**
  - No indicator band fills (e.g., Bollinger/Keltner/Ichimoku cloud fills — listed unsupported in `chartCapabilities.ts:25`).
  - No multi-timeframe (MTF) resolution selector per built-in indicator.
  - Indicator calculation runs synchronously on the main thread inside `LightweightChartCanvas.tsx` `useMemo`.
  - Real-library browser test run (`APEXCHART_DEVELOPMENT_STATE.md:77–78`) still shows **7 failing `T1` checks** (`indicatorDataLengths()` alignment across chart types!).
- **Acceptance Criteria:** Zero `T1` failures on real LWC; built-in indicators expose per-series styles, input source selector, and optional MTF resolution with closed-bar anti-repainting.

### 2.3 Indicator Settings UI — **4.5 / 10**
- **Existing Implementation:** `apex/src/ui/IndicatorSettingsSheet.tsx` (209 lines).
- **Functional & Visual Defects:**
  - **Single-series trap:** Only renders **one** Color picker and **one** Line Width segmented control regardless of whether the indicator has 2, 3, or 5 outputs (Bollinger, MACD, Ichimoku, ADX/+DI/-DI, Stochastic).
  - **No Source dropdown** (`close`, `open`, `high`, `low`, `hl2`, `hlc3`, `ohlc4`, or another indicator output).
  - **No Visibility tab** (timeframe visibility exists in `IndicatorsModal.tsx:330` on add, but is **missing** when editing an existing indicator in `IndicatorSettingsSheet.tsx`!).
  - **No "Reset to defaults" button** and **no "Save as template"** action.
  - **Visual inconsistency:** Uses Apple-specific tokens (`var(--group-fill)`, `rounded-[20px]`, `#0A84FF`, `#30D158`) instead of the shared `bg-fill`, `border-line`, `bg-accent` (`#2962FF`) tokens used by `DrawingSettingsDialog.tsx`.
- **Acceptance Criteria:** Multi-tab dialog/sheet (`Inputs`, `Style`, `Visibility`) matching the unified token system, supporting per-plot colors/styles/widths, source selection, reset-to-defaults, and live preview with clean Cancel revert.

### 2.4 Chart Toolbars & Favorites — **6.5 / 10**
- **Existing Implementation:** `TopToolbar.tsx` (769 LOC), `DrawingToolbar.tsx` (540 LOC), `FloatingFavoritesBar.tsx` (106 LOC), `FloatingTimeframeBar.tsx` (91 LOC), `MobileDrawingsSheet.tsx` (631 LOC), `MobileNavBar.tsx` (54 LOC).
- **Defects:**
  - **Tooltip / Accessibility Gap:** `TopToolbar.tsx` contains **34 `<button>` elements** with only **20 `title=`/`aria-label=` attributes** (14 unlabeled/un-hinted controls); `DrawingToolbar.tsx` has **16 `<button>` elements** with **12 `title=`/`aria-label=`**.
  - **Sparse Shortcuts:** Only `Cmd/Ctrl+K`, `Cmd/Ctrl+Z/Y`, `Escape`, and `Delete`/`Backspace` exist (`App.tsx:603–629`, `ChartPane.tsx:410–422`). No shortcut hints inside tooltips.
  - **No visual grouping polish check:** Desktop `TopToolbar` (769 lines) is dense; no automated keyboard-focus or overflow audit at 1280px/1440px exists.
- **Acceptance Criteria:** 100% of icon buttons have clear tooltips (with hotkey hints) and `aria-label`s; zero toolbar clipping across 390px–1920px; core shortcuts (`Space`, `ArrowLeft/Right`, `Alt+T/H/F`, `Ctrl+C/V/D`, `/`, `Alt+A`) active and conflict-free.

### 2.5 Context Menus — **2.0 / 10**
- **Existing Implementation:** `pointerRouter.ts:329` registers `contextmenu` listener solely to intercept/prevent browser default. `ChartPane.tsx` has **zero** right-click context menu UI (`grep` returned 0 hits).
- **Missing Capabilities:**
  - Right-click on empty chart: Add alert at clicked price, Paste drawing, Reset chart view, Toggle auto-scale/log, Object tree, Chart settings.
  - Right-click on drawing: Settings, Clone/Duplicate, Copy, Hide, Lock, Bring to front / Send to back, Add alert on drawing, Delete.
  - Right-click on price axis / time axis: Scale options, timezone, countdown toggle.
- **Acceptance Criteria:** Native-feeling themed context menu on desktop right-click (and long-press parity on touch where not conflicting with crosshair), never showing the browser default menu inside the chart pane.

### 2.6 Object Tree — **4.5 / 10**
- **Existing Implementation:** `RightPanel.tsx:1066–1205` (`tab === 'objects'`).
- **Confirmed Defects:**
  - **Undo/Redo Bypass:** Uses `onUpdateSlot` (`App.tsx:2376`), NOT `commitDrawingsWithUndo` — deleting, locking, hiding, or reordering a drawing from the Object Tree is **not undoable**!
  - **Missing Tooltips:** Lock/unlock, show/hide, and indicator eye/trash buttons have **no `title=` or `aria-label=`** (`RightPanel.tsx:1080–1205`).
  - **No click-to-select:** Clicking a drawing row does not highlight/select it on the chart or open its editor.
  - **No search/filter, no grouping/folders, no drag-and-drop z-order** (uses un-compacted `z + 1` / `z - 1`).
  - **No indicator Settings button** directly inside the Object Tree row.
- **Acceptance Criteria:** Full parity with drawing selection + undo/redo stack, search box, normalized z-order drag sorting, inline rename, settings/lock/hide/delete buttons all labeled, and keyboard arrow navigation.

### 2.7 Watchlists — **7.0 / 10**
- **Existing Implementation:** `RightPanel.tsx` (1,305 LOC), `watchlist-order.test.ts` (14 checks), `ProviderBadge.tsx`, `PriceText.tsx` (tabular figures + tick flash), multi-watchlist collections, color flags, drag reorder, swipe actions on phone.
- **Defects & Unverified Items:**
  - Live Capital.com login and live Bybit/Binance TradFi feeds are **explicitly unverified** (`CHANGES_ROUND31–33.md`).
  - Round 32 narrowed Symbol column from `5/12` to `4/12` to stop price overlap — long tickers truncate aggressively on narrow panels.
  - No CSV import/export or sorting by Day % / Volume / Alphabetical.
- **Acceptance Criteria:** Live feeds verified across Binance, Bybit, Deriv, and Capital.com; column sort toggles; clean truncation tooltip; keyboard navigation between symbols.

### 2.8 Symbol Search — **6.0 / 10**
- **Existing Implementation:** `SymbolSearchModal.tsx` (515 LOC) with provider tabs (incl. Capital.com, Stocks category), formula spread parsing (`BTC/ETH`), watchlist add toggle, and clear unconfigured-broker error messages.
- **Defects:**
  - **No arrow-key navigation** through search results (`onKeyDown` at line 306 only handles `Enter` for formulas!).
  - **No "Recent symbols" section** when opening with an empty query.
  - No exchange/precision preview metadata consistently across every provider.
- **Acceptance Criteria:** Full `ArrowUp`/`ArrowDown`/`Enter`/`Escape` navigation, recent-symbols persistence, instant fuzzy matching, and automated test covering provider fallback error messages (no silent substitution).

### 2.9 Multi-Chart Layouts & Synchronization — **6.0 / 10**
- **Existing Implementation:** 8 `LayoutMode`s (`1x1`, `1x2`, `2x1`, `2x2`, `1+2`, `3x1`, `2x3`, `4x2`), 5 `SyncOptions` flags (`symbol`, `interval`, `crosshair`, `time`, `drawings`), `NamedLayout` persistence.
- **Defects & Cross-System Bugs:**
  - Missing `3x3` (9-chart) layout and custom grid definitions.
  - **Global-only sync:** Changing `sync.symbol` affects **all** slots rather than user-assignable sync groups (e.g., Group A vs independent Slot 3).
  - **No `sync.replay` toggle.**
  - **Cross-system bug:** No automated tests verify that mutating Slot 1 never leaks state into an unsynced Slot 2.
- **Acceptance Criteria:** Support `1`–`9` charts + custom presets, grouped sync channels, explicit `sync.replay`, and automated multi-slot isolation tests.

### 2.10 Pine Script Editor & Runtime — **5.0 / 10**
- **Existing Implementation:**
  - **Editor A (modern):** `PineEditorSheet.tsx` (808 LOC) — uses `runPine` + `StrategyTesterSheet` + Explore save + AI chat.
  - **Editor B (legacy duplicate):** `BottomDrawer.tsx` (`script` tab, 1,870 LOC total) — directly calls `runStrategyInWorker` (`pineRuntime.ts:283`).
- **Critical Defects:**
  1. **Two competing editors** with inconsistent execution paths and UX.
  2. **Stale inaccurate copy:** `PineEditorSheet.tsx:738` tells users *"Drawing objects, arrays and request.security are ignored or limited."* — contradicting Round 4/17 adapter capabilities (`pineTsAdapter.ts`).
  3. **AGPL-3.0 licensing blocker:** `pinets@0.13.1` in `apex/package.json:47`.
  4. **Main-thread execution risk:** `pinets` executes on the main thread with `Promise.race` (cannot abort synchronous infinite loops!), and `pineRuntime.ts:328,761` still contains `new Function`.
  5. **Live-chart MTF gap:** `ChartPane.tsx:366` invokes `runPine()` **without passing a `feed`**, so `request.security()` cannot fetch higher-timeframe bars on live charts.
  6. **Thin test suite:** Only 16 checks in `poc/pine.test.mts` on synthetic bars.
- **Acceptance Criteria:** Single unified Pine editor; zero `new Function`; dedicated Web Worker with hard `worker.terminate()`; accurate compatibility banner generated from an executable 50–100+ script v5/v6 corpus; live-chart `request.security()` feed bridge (replay-safe).

### 2.11 Strategy Backtesting — **7.0 / 10**
- **Existing Implementation:** `testerRun.ts` (149 LOC), `mt5Report.ts` (249 LOC), `strategyTools.ts` (254 LOC), `storedFeed.ts` (196 LOC), `StrategyTesterSheet.tsx` (654 LOC), `StrategyReport.tsx`. Tested in Node: `test:backtest` (20 checks), `test:mt5` (35 checks), `test:stored` (27 checks).
- **Defects & Missing Capabilities:**
  - `runOptimization()` runs on the main thread with `setTimeout(..., 0)` yielding (stalls UI on complex scripts).
  - `bakeInputs()` (`testerRun.ts:139–149`) mutates source code via regex — fragile for multi-line `input()` calls or duplicate names.
  - Sharpe ratio in `pineTsAdapter.ts:98` uses `Math.sqrt(n)` (trade count) instead of calendar-time annualization.
  - Missing walk-forward validation, Monte Carlo trade resampling, and optional 1m intrabar fill magnifier.
  - Real Binance/Deriv history download not yet verified end-to-end (`APEXCHART_DEVELOPMENT_STATE.md:191`).
- **Acceptance Criteria:** Worker-pool optimizer, AST/runtime input binding (no regex source mutation), annualized Sharpe alongside SQN, determinism/prefix-invariance test suite, walk-forward + Monte Carlo reports.

### 2.12 Bar Replay — **5.5 / 10**
- **Existing Implementation:** `utils/replay.ts` (101 LOC), `ReplayController.tsx` (154 LOC), `ChartPane.tsx:321–367`, `App.tsx:635–705`. Unit tests: `poc/replay.test.ts` (16 checks) + 2 Python E2E scripts.
- **Critical Cross-System Bugs Caught in Source Inspection:**
  1. **LIVE PRICE CONTAMINATION ON REPLAY PAPER ORDERS (`App.tsx:1046–1055`):** During `replay.active`, `handlePlacePaperOrder()` routes **every** order (from **any** chart slot!) into `replayPaperAccount`, AND fills **market orders at `bestQuotes[key]` / `latestPrices[key]` (the live market price!)** instead of the replay cutoff candle price!
  2. **Sibling-Slot Live Leakage (`App.tsx:800`):** `handleLiveBarTick` only skips the single `replay.slotId` — if Slot 2 watches the same symbol while Slot 1 is replaying, Slot 2 continues updating `latestPrices[key]`, triggering live alerts, and mutating `paperAccount` with real future prices.
  3. **Timezone Bug in Jump-to-Date (`ReplayController.tsx:139`):** `<input type="datetime-local">` converts using `new Date(dateInput).getTime()` (OS local timezone) instead of the chart's selected `timezone`.
  4. **Inconsistent Metaphor Copy:** `ReplayController.tsx:68` says `"Drag the blue line"`, while `ChartPane.tsx:889` says `"Move the scissors"`.
- **Missing Capabilities:**
  - **No step backward (`retreatReplay`)** or reversible trade-ledger rollback.
  - **No keyboard shortcuts** (`Space` play/pause, `ArrowRight`/`ArrowLeft` step).
  - **No replay statistics scorecard** (win rate, R:R, max DD, profit factor at end of session).
  - **No "hide future drawings" toggle** for blind practice.
- **Acceptance Criteria:** Market orders during replay strictly fill at the replay cutoff price (never `latestPrices`); replay slot isolation handles multi-chart sibling symbols cleanly; timezone-accurate date jump; step-back with trade rollback; consistent UI wording; replay hotkeys + end-of-session stats.

### 2.13 Alerts Engine — **4.5 / 10**
- **Existing Implementation:** `AlertModal.tsx` (434 LOC) supports price, indicator, drawing, strategy, channel, %/amount delta, RSI presets, expiry, sound, toast, browser notification, and webhook URL; evaluation lives inside `App.tsx:813–1038`.
- **Critical Defects:**
  1. **Silent Webhook Failure (`App.tsx:1032–1038`):** Webhooks fire directly from the browser (`fetch(wh.url, ...).catch(() => {})`). Most real webhook receivers (Discord, Slack, Telegram, custom servers) reject cross-origin browser POSTs via CORS — errors are **silently swallowed** with zero status logged!
  2. **Mounted-Slot Blind Spot:** Alerts only run inside `handleLiveBarTick` — **any alert on a symbol not currently open in a visible chart slot never triggers!**
  3. **No Dedicated Unit Tests:** Zero automated tests in `apex/poc/` verify alert crossing, expiry, frequency (`every_bar` / `every_bar_close`), or RSI condition accuracy.
- **Acceptance Criteria:** Route webhooks via a validated server-side proxy (with SSRF protections and logged HTTP status); run an independent background alert evaluator for all active alerts regardless of which chart is mounted; add full unit tests for every alert condition.

### 2.14 Volume Profile (VPVR & Drawing VP) — **6.0 / 10**
- **Existing Implementation:** `computeVPVR()` in `indicators.ts:898+`; visible-range VPVR in `overlayRenderer.ts:91` (30 buckets); `fixed_vp` / `anchored_vp` drawings in `drawingRenderer.ts:879` (24 buckets); quick toggle button on `ChartPane.tsx:1175`.
- **Defects & Missing Capabilities:**
  - Hardcoded bucket counts (30 for VPVR, 24 for drawings) with no user row-size / tick-per-row setting.
  - Missing configurable Value Area % (70% default), Developing POC/VA lines, and Session Volume Profile chart type (`chartCapabilities.ts:22`).
  - Zero dedicated accuracy tests validating POC/VAH/VAL math.
- **Acceptance Criteria:** Configurable row count & Value Area %, unit-tested POC/VAH/VAL distribution, consistent styling between VPVR and Fixed/Anchored VP drawings.

### 2.15 Workspace Management & Persistence — **6.5 / 10**
- **Existing Implementation:** `storage.ts` (timestamp-guarded dual `localStorage` + IndexedDB persistence), `cloudSync.ts` + `serverSync.ts` (Postgres/MySQL/SQLite adapters), `NamedLayout`, `SavedScreen`.
- **Defects:**
  - No one-click JSON export/import backup of full workspace (drawings, templates, scripts, layouts).
  - Real Postgres/MySQL Cloud SQL drivers and real Google Sign-In token check remain **unverified** (`APEXCHART_DEVELOPMENT_STATE.md:170`).
  - Zero automated full-workspace save → reload → verify round-trip tests (including drawings, indicator params, layout slots, alerts, and templates).
- **Acceptance Criteria:** Verified export/import JSON backup + automated reload round-trip E2E test preserving every slot, drawing, indicator, and setting.

### 2.16 Settings, Dialogs & Visual Coherence — **5.0 / 10**
- **Existing Implementation:** `ChartSettingsModal.tsx` (680 LOC, 7 sections: Symbol, Status line, Scales, Canvas, Trading, Alerts, Events), `DrawingSettingsDialog.tsx`, `IndicatorSettingsSheet.tsx`, `AlertModal.tsx`, `PositionTradeDialog.tsx`, `AnalysisHubSheet.tsx`.
- **Major Polish Defects Found:**
  1. **5 Native Browser Dialog Calls (unprofessional & iframe-hostile):**
     - `PositionTradeDialog.tsx:110`: **two chained `window.prompt()` calls** for editing Stop Loss / Take Profit!
     - `ChartPane.tsx:760`: `window.confirm()` deleting a Pine script.
     - `AiPanel.tsx:262`: `window.confirm()` deleting an AI chat.
     - `JournalAndLibrary.tsx:180`: `window.confirm()` deleting a journal entry.
     - `PineAiChat.tsx:439, 447`: `window.prompt()` renaming chat + `window.confirm()` clearing chats.
  2. **3 Competing Styling Systems:** Apple-style CSS variables (`var(--group-fill)`, `#0A84FF`, `rounded-[20px]` in `IndicatorSettingsSheet.tsx`), terminal token classes (`bg-fill`, `border-line`, `bg-accent` in `DrawingSettingsDialog.tsx`), and bespoke forms (`AlertModal.tsx`).
  3. **Missing About / Licences Surface:** No user-reachable page displays TradingView Lightweight Charts' `NOTICE.txt` and link (`THIRD_PARTY_NOTICES.md`).
- **Acceptance Criteria:** Zero `window.alert` / `window.confirm` / `window.prompt` calls anywhere in `apex/src/`; unified design tokens across all dialogs and sheets; user-reachable About / Licences modal.

---

## 3. Cross-System Integration Defects Matrix

| Integration Pair | Observed Behavior / Defect | Severity | Source Evidence |
|---|---|---|---|
| **Replay × Paper Trading** | Market orders placed during replay fill using **live `bestQuotes` / `latestPrices`**, and non-replay slots route orders to `replayPaperAccount` while `replay.active` is true! | **CRITICAL** | `App.tsx:1046–1055` |
| **Replay × Multi-Chart Sibling Slot** | If Slot 1 replays BTCUSDT and Slot 2 shows live BTCUSDT, Slot 2 continues triggering live alerts and updating shared `latestPrices` during replay. | **HIGH** | `App.tsx:800–805` |
| **Object Tree × Undo/Redo** | Deleting, hiding, locking, or reordering drawings via Object Tree calls `updateSlot` directly, bypassing `commitDrawingsWithUndo`. | **HIGH** | `App.tsx:2376`, `RightPanel.tsx:1145–1205` |
| **Alerts × Unmounted Symbols / Webhooks** | Alerts never trigger for closed/unmounted symbols, and webhooks fire client-side with swallowed CORS errors. | **HIGH** | `App.tsx:824, 1032–1038` |
| **Live Pine × `request.security()`** | `ChartPane.tsx:366` runs Pine without passing a `feed`, so multi-timeframe scripts behave differently on live charts vs Strategy Tester. | **MEDIUM–HIGH** | `ChartPane.tsx:366` vs `testerRun.ts:65` |
| **Replay UI × Timeframe / Timezone** | Date jump parses browser-local timezone instead of selected chart `timezone`; two conflicting pick hints ("blue line" vs "scissors"). | **MEDIUM** | `ReplayController.tsx:68,139` vs `ChartPane.tsx:889` |
| **Pine Editor A × Editor B** | Two separate editors (`PineEditorSheet` vs `BottomDrawer` `script` tab) run different code paths (`runPine` vs legacy `runStrategyInWorker` with `new Function`). | **MEDIUM–HIGH** | `App.tsx:2432, 2637`; `BottomDrawer.tsx:283` |
| **LWC Attribution × Unit Tests** | `attributionLogo: false` breaks 2 static checks in `poc/unit.test.ts:194–195`. | **MEDIUM (Legal/CI)** | `chartOptions.ts:51`, `LightweightChartCanvas.tsx:274` |

---

## 4. Prioritized Recommendations (Ranked by Production Impact)

### P0 — Must Fix Before Calling ApexChart Production-Grade
1. **Fix Replay Paper-Order Live Price Contamination** (`App.tsx:1046–1055`, `:800`) and tie `replayPaperAccount` strictly to the replaying `slotId`.
2. **Eliminate `new Function` & Move Pine to a Hard-Terminating Web Worker** (`pineRuntime.ts:328,761`, `pineTsAdapter.ts`) + **consolidate `BottomDrawer` script editor into `PineEditorSheet`**.
3. **Resolve Legal Gates:** `pinets` AGPL-3.0 licensing decision + Lightweight Charts `NOTICE.txt` / Licences page + `poc/unit.test.ts` attribution check.
4. **Replace All 5 Native `window.confirm` / `window.prompt` Calls** (especially the chained SL/TP prompt in `PositionTradeDialog.tsx:110`) with proper inline/sheet UI.
5. **Fix Alert Delivery & Scope:** Server-proxied webhooks (SSRF-safe, logged delivery status) + background evaluator for unmounted symbols.

### P1 — Biggest Perceived "TradingView-Grade" Quality Leaps
6. **Add a Real Desktop Right-Click Context Menu** on the chart canvas, drawings, and axes (never touching `LightweightChartCanvas.tsx` rendering logic).
7. **Upgrade `IndicatorSettingsSheet.tsx`:** Per-plot colors/styles/widths, source selector, Visibility tab, Reset defaults, unified token styling.
8. **Upgrade Drawing Workflow & Object Tree:** Route Object Tree through `undoStack`, add click-to-select, search, tooltips, drag z-order, **multi-selection**, and **copy/paste/duplicate**.
9. **Fix Replay UX & Add Step Backward:** Consistent terminology ("blue line" vs "scissors"), timezone-safe date jump, `retreatReplay` + rollback ledger, replay stats summary, and `Space`/`ArrowLeft`/`ArrowRight` hotkeys.
10. **Restore Full Automated Test Pass Rate:** Install deps in CI/sandbox, fix the **14 failing `poc/run_browser_tests.py` tests** (`B1`, `A4`, `D3`, `P4`, `P13`, `C7`, `T1 ×7`, `F3`), and verify real desktop + mobile Safari + live Capital.com/Bybit/Binance TradFi feeds.

### P2 — Workstation Completeness & Polish
11. **Expand Keyboard Shortcuts & Tooltips:** Fill all 14 missing tooltips in `TopToolbar.tsx` and 4 in `DrawingToolbar.tsx`, add arrow-key navigation + Recent Symbols to `SymbolSearchModal.tsx`, add core TradingView-style hotkeys.
12. **Multi-Chart 9-Chart (`3x3`) & Sync Groups:** Group-scoped sync (`symbol`, `interval`, `crosshair`, `time`, `drawings`, `replay`).
13. **Backtest & VP Depth:** Worker-pool optimizer, replace regex `bakeInputs()`, annualized Sharpe, walk-forward + Monte Carlo, configurable VPVR/VP row counts and Value Area %.
14. **Workspace JSON Export/Import & End-to-End Integration Suite:** Full cross-system tests covering drawings × replay, multi-chart isolation, indicators × timeframe switches, and workspace reload persistence.
