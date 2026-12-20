# ApexChart — Phase 1B Visual Implementation Report

- **Branch:** `phase1b/visual-engineering`
- **Commit:** `623c7382ede8c68db12ef435e50549945200086c`
- **Parent (Phase 1A):** `phase1a/replay-paper-integrity` (`7a075999445aa4547b43faf1d791b6f06f859fc33a665684db801d9f71e073fc` / short `7a07599`)
- **Baseline (Phase 0):** tag `phase0-baseline` (`8880118`) — untouched
- **Protected Chart Renderer:** `src/components/chart/LightweightChartCanvas.tsx` and all 13 files in `src/components/chart/lwc/*` — **ZERO edits (14/14 SHA-256 checksums identical)**

---

## 1. Summary of Changes

All visual engineering upgrades were applied strictly outside the protected chart renderer, preserving ApexChart's cobalt-blue and white brand identity, indicator calculations, trading signals, Pine engine, and Phase 1A replay/paper-trading isolation.

| File | Change |
| --- | --- |
| `src/engine/visualPolish.ts` *(new)* | Pure, zero-React visual post-processor for Pine/SMC overlays. Strips opaque boxes behind structural labels (`BOS`, `CHoCH`, `MSS`, `EQH`, `EQL`, `Strong High/Low`, `Weak High/Low`, `BSL`/`SSL`, `PDH`/`PDL`, `OB`, `FVG`, `Sweep`, `Premium`, `Discount`, etc.) by setting `style: 'style_none'` & `color: undefined`; enforces WCAG-friendly contrast (`>= 4.2:1`) on both light and dark canvases while preserving semantic bull/bear/cobalt hues; deduplicates exact duplicate labels/boxes/lines; performs gentle vertical collision nudging while strictly preserving horizontal anchor `x`; caps Order Block / Supply / Demand / FVG opacity (`<= 0.11` light / `<= 0.14` dark) and borders (`<= 1px`, `borderWidth: 0` preserved); caps structural line thickness (`<= 1.25px`); adapts Pine tables to active theme and compacts text on narrow panes (`<600px`). |
| `src/components/chart/PineTablesOverlay.tsx` *(new)* | Renders polished Pine strategy/indicator HUD tables cleanly above the chart canvas and safely below the floating chrome toolbar (`--chrome-top`), replacing the clipped corner canvas table. Frosted theme-aware card with hairline borders and monospace tabular alignment. Starts **expanded** on desktop (`>=600px`) with a `Hide table` toggle, and **collapsed** to a compact `Table (N)` chip below the header row on mobile (`<600px`). |
| `src/components/chart/ChartPane.tsx` | Tracks compact pane width (`<600px`) via `ResizeObserver`; computes `polishedPineForCanvas` (with `tables: []` so the canvas renderer does not draw clipped duplicate tables) and `polishedPineTables` (handed to `PineTablesOverlay`) while keeping `onPineResults` returning raw unmodified `pineResults`. Tightens header/legend pill styling, caps mobile legend text truncation (`max-w-[180px]` compact / `max-w-[280px]` desktop), and updates replay status indicator to cobalt `• Replay`. |
| `src/components/chart/drawingDefaults.ts` | Refined default Long/Short position colors (`POSITION_PROFIT_COLOR`: `#1D4ED826`, `POSITION_STOP_COLOR`: `#E11D4824`) and rectangle fill (`#2563EB` at `12%` opacity) for restrained TradingView-grade overlays. |
| `src/components/chart/drawingRenderer.ts` | Upgraded `opaque()` to strip alpha from both `#RRGGBBAA` and `rgba(...)`, added `safeZoneColor()` capping fill opacity (`0.22` profit / `0.20` stop), added crisp subtle Entry/TP/SL boundary hairlines, unselected compact `R:R` badge, sharper selected pill typography with hairline rim and Entry/Target/Stop prices, and pane boundary clamping (`x` and `y`). All risk/reward and exit calculations remain unchanged. |
| `src/components/chart/DrawingEditor.tsx` | Anchored cleanly at `top-[calc(var(--chrome-top,0px)+8px)]` with `max-w-[calc(100%-12px)]`, horizontal scroll safety, and refined hairline border/shadow. |
| `src/components/chart/FloatingFavoritesBar.tsx` | Added `border border-line/70 shadow-sm`, `maxWidth: calc(100% - 8px)`, and horizontal scroll safety. |
| `src/components/chart/FloatingTimeframeBar.tsx` | Added `border border-line/70 shadow-sm` and `maxWidth: calc(100% - 8px)`. |
| `src/App.tsx` | Adjusted mobile `minTop` (`barTool ? 136 : 84`) and `bottomReserve` (`104`). Remaps untouched desktop default floating bar coordinates (`72,150` / `72,206`) on phones (`<600px`) to `{ x: 8, y: 582 }` and `{ x: 8, y: 632 }` so fresh mobile sessions place floating toolbars below the `Volume (20)` legend and cleanly above the time axis and mobile action bar. |
| `poc/visual-polish.test.mts` *(new)* | Dedicated 10-test unit suite verifying every helper, invariant, contrast threshold, deduplication rule, X-anchor preservation, table theming/compaction, and zero mutation of numeric plots/markers/hlines. |

---

## 2. Diff Stat (`phase1a/replay-paper-integrity..HEAD`)

```
 poc/visual-polish.test.mts                    | 218 ++++++++++++
 src/App.tsx                                   |  26 +-
 src/components/chart/ChartPane.tsx            |  96 +++++-
 src/components/chart/DrawingEditor.tsx        |   4 +-
 src/components/chart/FloatingFavoritesBar.tsx |   3 +-
 src/components/chart/FloatingTimeframeBar.tsx |   2 +-
 src/components/chart/PineTablesOverlay.tsx    | 142 ++++++++
 src/components/chart/drawingDefaults.ts       |   6 +-
 src/components/chart/drawingRenderer.ts       | 131 ++++++--
 src/engine/visualPolish.ts                    | 463 ++++++++++++++++++++++++++
 10 files changed, 1032 insertions(+), 59 deletions(-)
```

---

## 3. Out-of-Scope Confirmation

No changes were made to:
- `src/components/chart/LightweightChartCanvas.tsx` or `src/components/chart/lwc/*`
- Pine execution engine (`src/engine/pine*.ts`) or Pine licensing
- Indicator math, plot arrays, trading signals, or alerts engine
- Backtesting engine or multi-chart layout architecture
- Phase 1A replay/paper-trading isolation
