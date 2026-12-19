# ApexChart Modular Architecture Plan

**Audit Date:** 2026-12-18  
**Core Constraint:** Zero replacement or visual modification of `apex/src/components/chart/LightweightChartCanvas.tsx` and its protected `lwc/` rendering modules.

---

## 1. Current Coupling Diagnosis

- `apex/src/App.tsx` is **3,073 lines** and currently acts as an overloaded hub owning:
  - Undo/redo drawing stacks (`undoStack`, `redoStack`)
  - Object tree opening, AI drawing action application (`applyAiActions`)
  - Library/Explore persistence (`handleSaveScriptToExplore`, `handleToggleLibraryScript`, `handleSaveBacktest`)
  - Layout, multi-chart slot management, watchlist, alerts, and replay triggers
- Protected rendering (`LightweightChartCanvas.tsx`) directly computes indicators inside `useMemo` and performs a second replay-cutoff filter.
- Native Pine execution (`pinets`) runs on the main thread guarded only by `Promise.race`, and legacy `pineRuntime.ts` retains `new Function` fallbacks.

---

## 2. Target 10-Module Decoupled Architecture

```
┌────────────────────────────────────────────────────────────────────────────┐
│                     UI Shell (thin React components)                       │
│  TopToolbar · DrawingToolbar · RightPanel · BottomDrawer · Modals / Views │
└───────────────┬──────────────────────┬───────────────────────┬─────────────┘
                │                      │                       │
┌───────────────▼───────┐ ┌────────────▼────────┐ ┌────────────▼─────────────┐
│  1. Workspace Store   │ │  2. Sync Bus        │ │  3. Alert Engine         │
│  (slots, layouts 1-9, │ │  (symbol/tf/cross-  │ │  (price, indicator,      │
│   templates, persist) │ │   hair/range/replay)│ │   script alerts + log)   │
└───────────────┬───────┘ └────────────┬────────┘ └────────────┬─────────────┘
                │                      │                       │
┌───────────────▼───────┐ ┌────────────▼────────┐ ┌────────────▼─────────────┐
│  4. Drawing Engine    │ │  5. Bar Replay      │ │  6. Market Data Layer    │
│  (store, multi-select,│ │  (cutoff gate,      │ │  (normalized DataSource, │
│   undo/redo, clipbd,  │ │   step back/fwd,    │ │   WS manager, gap fill,  │
│   object tree, specs) │ │   replay ledger)    │ │   dedup, sessions)       │
└───────────────┬───────┘ └────────────┬────────┘ └────────────┬─────────────┘
                │                      │                       │
┌───────────────▼───────┐ ┌────────────▼────────┐ ┌────────────▼─────────────┐
│  7. Indicator Engine  │ │  8. Pine Runtime    │ │  9. Backtest Engine      │
│  (30+ built-ins, MTF, │ │  (Web Worker, hard  │ │  (deterministic ledger,  │
│   worker cache, TPL)  │ │   terminate, v5/v6) │ │   WFO, MC, optimizer)    │
└───────────────┬───────┘ └────────────┬────────┘ └──────────────────────────┘
                │                      │
┌───────────────▼──────────────────────▼─────────────────────────────────────┐
│   10. PROTECTED CHART RENDERING ADAPTER  (LightweightChartCanvas + lwc/*) │
│   Receives normalized bars, precomputed series, DrawingObject[], overlays │
│   NEVER replaced · Visual appearance & interactions preserved 100%        │
└────────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Clean Interface Contracts Between Modules & Protected Renderer

1. **`ChartRendererAdapter` (logical contract matching existing `ChartCanvasProps`):**
   - Inputs: `bars`, `indicatorOutputs` (backward-compatible), `pineOutputs`, `drawings`, `selectedDrawingIds`, `replayCutoffTime`, `syncCursor`.
   - Outputs: pointer/gesture callbacks, visible range changes, `takeScreenshot()`.
   - Zero changes to candle styling, price/time scales, crosshair look, zoom/pan physics.
2. **`DrawingEngine` (`src/modules/drawing/`):**
   - `drawingStore.ts` (headless state + bounded command undo/redo inspired by Apache-2.0 `klinechart-ui-core/undoRedoStore.ts`)
   - `selectionManager.ts` (single/multi-select, marquee, Shift toggle)
   - `clipboard.ts` (copy/paste/duplicate with safe offset & fresh IDs)
   - `objectTree.ts` (z-order, grouping, bulk lock/hide, search)
   - `hotkeys.ts` (keyboard controller decoupled from React)
3. **`IndicatorEngine` (`src/modules/indicators/`):**
   - Keep `src/engine/indicators.ts` pure functions intact.
   - Add `indicatorWorker.ts` + LRU memoization keyed by `(provider, symbol, tf, lastBarTime, lastBarClose, params)` so multi-pane/MTF indicators never stall scrolling.
   - Add indicator templates and cross-indicator dependency DAG (cycle-safe).
4. **`PineRuntime` (`src/modules/pine/`):**
   - `pineWorker.ts`: Dedicated Web Worker running the Pine engine with hard `worker.terminate()` watchdog, structured-clone I/O, and zero DOM/storage/network access.
   - Remove `new Function` main-thread fallback (`pineRuntime.ts:761`) completely.
   - Adapter interface `PineEngineProvider` allowing seamless swap between `pinets` (if commercially licensed) and a clean-room MIT TypeScript port of `OpenBar/work/pine` if AGPL is avoided.
5. **`BacktestEngine` (`src/modules/backtest/`):**
   - Worker-backed execution pool for `runStrategyTest` and `runOptimization`.
   - Event-sourced fill ledger supporting stop-first worst-case fills, optional 1m intrabar magnifier, walk-forward splits, and Monte Carlo resampling.
6. **`ReplayEngine` (`src/modules/replay/`):**
   - `ReplayDataGate`: isolates replay slots from live WebSocket ticks (buffering incoming bars behind cutoff like MIT `OpenBar/work/replay.go`).
   - Reversible event-sourced `ReplayTradeLedger` enabling clean step-backward rollback.
   - Multi-slot UTC-synchronized replay clock.
7. **`MarketDataInfrastructure` (`src/modules/marketdata/`):**
   - Unified `ProviderRegistry` behind existing `DataSource` interface: Deriv, Binance (Spot + TradFi), Bybit (Spot + TradFi), Capital.com, cTrader, Pepperstone, IC Markets, FXCM, plus modular connector pattern for OANDA (referenced from MIT `OpenBar/work/market/oanda.go`) and MT5 bridge.
   - **Data Integrity Pipeline:** monotonic sequence checks, duplicate timestamp merging, out-of-order tick quarantine, automatic WebSocket exponential-backoff reconnect, gap detection & REST backfill, session calendar metadata, and strict no-fake-fallback rule (explicit error state when a symbol/feed is unavailable).
8. **`Workspace & Sync` (`src/modules/workspace/`):**
   - Expand `LayoutMode` to include `3x3` (9-chart) and arbitrary `custom` CSS grid rows/cols presets.
   - Replace ad-hoc prop drilling with a typed `SyncBus` (`symbol`, `timeframe`, `crosshair`, `dateRange`, `drawings`, `replay`), keyed strictly by `syncGroupId` so changing one slot never mutates an unsynced slot.
9. **`AlertEngine` (`src/modules/alerts/`):**
   - Decoupled evaluator checking price alerts, indicator-condition alerts, and Pine `alert()` / `alertcondition()` events independently of chart render cycles.
   - Audio/toast/webhook delivery + persisted trigger log.
10. **License Compliance Surface:**
    - Add user-reachable **Settings → About / Licences** view displaying `THIRD_PARTY_NOTICES.md`, `lightweight-charts` NOTICE text (via `npm run notices:sync`), `https://www.tradingview.com/`, and attributions for any MIT (`OpenBar`) or Apache-2.0 (`klinechart-ui-core`) modules adapted.

---

## 4. Explicit Non-Goals (Out of Scope)

- Replacing `LightweightChartCanvas.tsx` or migrating to KLineChart / Vela / OpenBar UI.
- Altering candle rendering, scale typography, crosshair appearance, or chart margins/colors.
- Copying any code from `degenview` (`GPL-3.0-only`) or `open-source-tradingview` (`AGPL-3.0-only`).
- Introducing synthetic/mock market prices as live feed fallbacks.
