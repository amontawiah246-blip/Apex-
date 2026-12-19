# ApexChart Production Engineering Roadmap

**Audit Date:** 2026-12-18  
**Current Stage:** **Phase 0 Complete (Forensic Audit Only — Zero Production Files Modified).**  
**Gate:** Awaiting owner review and approval of architecture + licensing decisions before Phase 1 begins.

---

## Owner Decision Gates (Required Before Implementation)

1. **Decision A — Pine Engine License:**
   - *Option 1:* Obtain a LuxAlgo commercial license for `pinets@0.13.1` (fastest path to keep current Pine v5/v6 features).
   - *Option 2:* Replace `pinets` with a clean-room TypeScript port of MIT `OpenBar/work/pine` (eliminates AGPL-3.0 exposure completely; higher engineering effort).
   - *Option 3:* Open-source ApexChart under AGPL-3.0-only.
2. **Decision B — TradingView Lightweight Charts Attribution:**
   - Re-enable `attributionLogo: true` OR keep custom ApexChart logo and ship a user-reachable **Settings → About / Licences** page with `NOTICE.txt` + `https://www.tradingview.com/` link (and update `poc/unit.test.ts` checks accordingly).
3. **Decision C — Renderer Boundary Exceptions:**
   - Confirm whether renderer-level unsupported items in `chartCapabilities.ts` (indicator band fill, replay hover guide line, Footprint/Renko/TPO chart types) remain deferred or are explicitly approved for isolated `overlayRenderer.ts` / `mainSeries.ts` extensions later.

---

## Phased Delivery Plan

### Phase 1: Foundation, Security & Compliance (No Visual Changes)
- Run `npm install`, `npm run notices:sync`, `npm run lint`, and baseline tests (`npm run test:unit`, `test:pine`, `test:backtest`, `test:mt5`).
- Investigate and fix the 14 baseline browser test misses documented in `APEXCHART_DEVELOPMENT_STATE.md` (currently 84/98 passing).
- Execute Owner Decision B (`NOTICE.txt` + Licences/About dialog).
- Move `runPine()` into a dedicated Web Worker (`pineWorker.ts`) with hard `worker.terminate()` timeouts.
- Remove main-thread `new Function` execution (`apex/src/engine/pineRuntime.ts:761`) and sandbox legacy fallback.
- Add `DataSource` integrity unit tests (gap backfill, duplicate merge, out-of-order rejection, no silent symbol substitution).

### Phase 2: Modular State Extraction & Multi-Chart Sync
- Extract `workspaceStore` and `syncBus` out of `apex/src/App.tsx` (reducing the 3,073-line monolith cleanly without altering UI behavior).
- Add `3x3` (9-chart) layout and custom grid layout support alongside existing `1x1`..`4x2`.
- Add isolated per-group sync toggles (`symbol`, `timeframe`, `crosshair`, `dateRange`, `drawings`, `replay`).
- Verify changing slot A never leaks state into unsynced slot B.

### Phase 3: Professional Drawing Engine Upgrade
- Extract `drawingStore.ts` (command-based undo/redo inspired by Apache-2.0 `klinechart-ui-core/undoRedoStore.ts`).
- Add **multi-selection** (Shift-click + marquee), **copy/paste/duplicate** (Ctrl/Cmd+C/V/D), and bulk lock/hide/delete actions.
- Upgrade Object Tree into a dockable desktop panel with drag z-order, groups, search, and visibility/lock toggles.
- Add automated geometry & coordinate-persistence tests covering timeframe switches, zoom, resize, replay cutoffs, and all Fib/Gann/Elliott/position/VP tools.
- Verify touch ergonomics on real mobile Safari/iOS and Chrome/Android devices.

### Phase 4: Indicator Engine & Pine Compatibility Suite
- Move indicator computation into a memoized Web Worker cache (keeping existing `indicators.ts` math pure).
- Add **multi-timeframe indicator support** (non-repainting closed-bar HTF alignment) and indicator templates management.
- Wire live-chart `request.security()` feed bridge (respecting replay cutoff caps!).
- Build an executable **50–100+ script Pine v5/v6 compatibility corpus** (`tests/pine-corpus/`) producing an honest, auto-generated compatibility matrix.
- *(If Decision A = Option 2)*: Begin incremental clean-room TypeScript port of MIT `OpenBar/work/pine` behind `PineEngineProvider`.

### Phase 5: Strategy Backtesting & Bar Replay Upgrades
- Move `runStrategyTest` and `runOptimization` into a Web Worker pool with real cancellation.
- Add optional **1-minute intrabar magnifier** for realistic stop-vs-target collision handling.
- Add **walk-forward (in-sample/out-of-sample)** validation and **Monte Carlo** trade-shuffling reports.
- Replace regex `bakeInputs()` patching with safe input-override storage.
- Upgrade Bar Replay with **`retreatReplay` (step backward)**, event-sourced `ReplayTradeLedger` rollback, live-tick buffering (`ReplayDataGate`), hide-future-drawings toggle, synced multi-chart replay, date jump picker, and end-of-session replay statistics scorecard.

### Phase 6: Market Data & Workstation Polish
- Verify live credentials/feeds for **Capital.com**, **Bybit/Binance TradFi**, **Deriv**, **cTrader**, **FXCM**; add **OANDA** connector using MIT `OpenBar/work/market/oanda.go` as spec/blueprint.
- Add independent **Alert Engine** evaluating price, indicator, and Pine script alerts continuously with audio/webhook/notification history.
- Enhance **Order Book / Market Depth**, **Volume Profile / Fixed-Range VP** accuracy tests, trading-session highlighting metadata, screenshot export polish, and full end-to-end persistence verification (local IndexedDB + optional Cloud SQL sync).

---

## Success Criteria & Release Gate

- **Zero visual regressions** in `LightweightChartCanvas.tsx` (pixel-diff verified against baseline light & dark snapshots).
- **100% pass rate** on unit, drawing-coordinate, Pine corpus, backtest determinism, replay anti-leakage, and data-integrity suites.
- **Zero unresolved AGPL/GPL violations** and complete `THIRD_PARTY_NOTICES.md` + user-reachable Licences page.
- **Zero main-thread `new Function` execution** of untrusted script strings.
- **Verified on real desktop & mobile browsers** (Chromium, Safari/iOS) with live feeds.
