# ApexChart Rendering Protection Map

**Audit Date:** 2026-12-18  
**Scope:** Exact identification of protected chart-rendering files, components, functions, and boundary adapters in `/apex/`.

---

## 1. Critical Finding: `SuperChartCanvas` vs Actual Renderer

Your prompt refers to preserving `SuperChartCanvas`. Forensic inspection of the uploaded ApexChart repository (`/apex/`) confirmed **zero references** to `SuperChartCanvas` anywhere in `apex/src/` or `apex/server*`.

Per `apex/APEXCHART_DEVELOPMENT_STATE.md` (lines 6–7 & 115–116):
- A previous patch (`apexchart-fixes.patch`) targeted an older branch that still had `SuperChartCanvas.tsx`, which was **already migrated away** before this upload.
- The **actual live chart rendering engine** in this codebase is **TradingView Lightweight Charts 5.2.1** (`lightweight-charts: "5.2.1"` in `apex/package.json:42`), mounted by:
  `apex/src/components/chart/LightweightChartCanvas.tsx` (1,274 lines).

**Protection Ruling:** Every rule you mandated for `SuperChartCanvas` applies 1:1 to `LightweightChartCanvas.tsx` and the `lwc/` rendering modules listed below. Do **not** replace `LightweightChartCanvas.tsx`, do **not** migrate to KLineChart/Vela/OpenBar, and do **not** introduce a second canvas renderer.

---

## 2. Strictly Protected Files (Do Not Modify Visual/Rendering Logic)

| File | Lines | Protected Responsibility | Allowed Touch Policy |
|---|---|---|---|
| `apex/src/components/chart/LightweightChartCanvas.tsx` | 1,274 | `createChart` lifecycle, main candle/line/area series, price & time scales, zoom/pan, crosshair, panes, study series attachment, `takeScreenshot`, `lwcDebugRegistry` | **LOCKED** — Changes require explicit owner approval and visual regression check. |
| `apex/src/components/chart/lwc/chartOptions.ts` | 85 | `themeOptions()`, `priceScaleOptions()`, `tickLabel()`, `lineStyleFor()`, `widthFor()`, `scaleModeFor()` — owns colors, grid, crosshair, fonts, scale margins, time-axis labels | **LOCKED** (Note: `attributionLogo: false` at line 51 is flagged as a **legal compliance decision item**, not changed during audit.) |
| `apex/src/components/chart/lwc/mainSeries.ts` | 122 | Main OHLC/candlestick/bar/area/line/baseline series creation and styling | **LOCKED** |
| `apex/src/components/chart/lwc/seriesFeeder.ts` | 151 | Feeds normalized bars & real-time updates into Lightweight Charts series | **LOCKED** |
| `apex/src/components/chart/lwc/timeAdapter.ts` | 65 | Timestamp conversion between app UTC ms and Lightweight Charts time axis | **LOCKED** |
| `apex/src/components/chart/lwc/timeMapping.ts` | 27 | `timeToLogicalIndex()` fractional index mapping across gaps/future | **LOCKED** |
| `apex/src/components/chart/lwc/overlayRenderer.ts` | 397 | `drawBackground()`, `drawOverlay()` pane-level rendering loop inside LWC's canvas | **LOCKED** (Call existing hooks; only extend via adapter if approved.) |
| `apex/src/components/chart/lwc/drawingPrimitive.ts` | 253 | `DrawingsPrimitive` (`ISeriesPrimitive`), `LayerRenderer` (`IPrimitivePaneRenderer`), `buildMapper()`, candle countdown axis view | **ADAPTER BOUNDARY** — Do not alter coordinate math or clipping pipeline. |
| `apex/src/components/chart/lwc/savedView.ts` | 44 | Persisted logical range / zoom restoration | **LOCKED** |
| `apex/src/components/chart/chartColors.ts` | — | `backgroundColors()` and chart surface color resolution | **LOCKED** |
| `apex/src/components/chart/chartTypes.ts` | — | Chart-type definitions consumed by `mainSeries.ts` | **LOCKED** |
| `apex/src/engine/chartTransforms.ts` | 345 | OHLC series transformations (Heikin Ashi, etc.) fed into `mainSeries.ts` | **LOCKED** |

---

## 3. Protected Functions & Contracts

Inside the locked files, these exact symbols define the non-negotiable visual identity and interaction feel:

- `LightweightChartCanvas` (`forwardRef<ChartCanvasHandle, ChartCanvasProps>`) in `LightweightChartCanvas.tsx:123`
- `studySignature()` & `createStudyEntry()` in `LightweightChartCanvas.tsx:1235–1243` (controls sub-pane creation & overlay series styling)
- `themeOptions()`, `priceScaleOptions()`, `tickLabel()` in `lwc/chartOptions.ts:20–84`
- `LayerRenderer.draw()` & `DrawingsPrimitive.buildMapper()` in `lwc/drawingPrimitive.ts:36–69` (uses `target.useMediaCoordinateSpace` and fractional bar-index `indexToX` / `timeToIndex`)
- `timeToLogicalIndex()` in `lwc/timeMapping.ts`

---

## 4. Boundary & Extension Interfaces (Safe Integration Points)

New/upgraded subsystems must communicate strictly through these existing or new adapter contracts — never by rewriting `LightweightChartCanvas.tsx`:

| Subsystem | Existing Boundary | Safe Upgrade Seam |
|---|---|---|
| **Drawing Engine** | `lwc/drawingController.ts` (722 lines), `lwc/pointerRouter.ts` (359 lines), `drawingCapabilities.ts`, `drawingDefaults.ts`, `drawingGeometry.ts`, `drawingHandles.ts`, `drawingLevels.ts`, `drawingRenderer.ts` | Add multi-select, copy/paste, lock/hide, and object-tree commands in a headless drawing store + controller; pass `DrawingObject[]` and selection state into `DrawingsPrimitive` unchanged. |
| **Indicator Engine** | `src/engine/indicators.ts` (981 lines) -> `LightweightChartCanvas.tsx` passes `computed` series via `createStudyEntry()` | Move heavy/MTF/custom indicator calculations into a Web Worker cache that returns `Map<string, IndicatorComputation>` matching the existing interface. |
| **Pine Script Runtime** | `src/engine/pineRun.ts` -> `pineTsAdapter.ts` -> `ChartPane.tsx:366` | Run native Pine strictly inside an isolated Web Worker with explicit CPU/memory limits; return identical `PineExecutionResult`. |
| **Strategy Backtesting** | `src/engine/testerRun.ts`, `mt5Report.ts`, `strategyTools.ts` | Completely decoupled from canvas; only consumes `Bar[]` / `StoredFeed`. |
| **Bar Replay** | `src/utils/replay.ts` (100 lines) -> `ChartPane.tsx:353` -> `effectiveBars` | Note coupling below: both `ChartPane.tsx` and `LightweightChartCanvas.tsx:167–172` filter by `replayCutoffTime`. Replay upgrades (step-back, replay paper stats, isolated replay state) stay outside `LightweightChartCanvas.tsx`. |
| **Market Data** | `src/services/marketDataAdapter.ts` (`DataSource` interface) -> `hooks/useChartData.ts` | Add reconnection, gap backfill, deduplication, and new providers strictly behind `DataSource` and `server/brokers.ts`. |
| **Multi-Chart & Sync** | `App.tsx` slot array + `SyncOptions` + `ChartPane.tsx` | Extract `workspaceStore` + `syncBus` outside `App.tsx` while keeping `ChartPane` props stable. |

---

## 5. Known Architectural Coupling / Flags Requiring Owner Review Before Changes

1. **Dual Replay Filtering:** `ChartPane.tsx:353–357` builds `effectiveBars` with `buildReplayBars(...)`, and `LightweightChartCanvas.tsx:167–172` filters `props.bars` again by `props.replayCutoffTime`. Safe today, but any change to `LightweightChartCanvas.tsx` requires approval.
2. **In-Component Indicator Computation:** `LightweightChartCanvas.tsx` runs `computeIndicator(...)` inside `useMemo` on the main thread. For large indicator counts or multi-timeframe studies, offloading computation to `ChartPane` / worker while passing precomputed series would be ideal — **stopped and flagged here** because modifying `LightweightChartCanvas.tsx` requires approval.
3. **`attributionLogo: false`:** Both `lwc/chartOptions.ts:51` and `LightweightChartCanvas.tsx:274` set `attributionLogo: false` (replacing TradingView's mark with the ApexChart mark). This breaks 2 static checks in `poc/unit.test.ts:194–195` and creates an Apache-2.0 NOTICE obligation (detailed in `APEXCHART_LICENSE_COMPLIANCE.md`). Do not flip without owner decision on TradingView attribution placement.
4. **Renderer-Unimplemented Chart Types (`chartCapabilities.ts:21–26`):** Footprint, Renko, Kagi, Line Break, Point & Figure, Range, TPO, session volume profile, order-flow `aggTrades` rendering, replay hover guide line, and indicator band fill are explicitly marked unsupported on the current renderer. Implementing any of those **inside** the canvas would touch `mainSeries.ts` / `overlayRenderer.ts` and therefore requires explicit approval before starting.
