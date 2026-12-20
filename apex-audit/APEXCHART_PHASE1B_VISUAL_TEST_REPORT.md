# ApexChart — Phase 1B Visual Test Report

- **Branch / Commit:** `phase1b/visual-engineering` (`623c738`)
- **Date:** 2026-12-19

---

## 1. Typecheck & Production Builds

| Check | Command / Target | Result |
| --- | --- | --- |
| TypeScript check | `npm --prefix apex run lint` (`tsc --noEmit`) | **PASS** (exit 0, 0 errors) |
| Client production build | `vite build apex --config apex/vite.config.ts --outDir /tmp/apex-p1b-dist` | **PASS** (2206 modules transformed, 2.23s) |
| Server production bundle | `esbuild apex/server.ts --bundle --platform=node --format=esm --packages=external` | **PASS** (83.3kb, 25ms) |

*(Temporary `/tmp/apex-p1b-*` build outputs removed immediately after verification; tracked `apex/server.js` untouched.)*

---

## 2. Automated Unit & Regression Suites (25 Total)

- **Result:** **24 / 25 suites PASSED**, **1 pre-existing suite failure** (exact same 2 pre-existing `LICENSE: attributionLogo` assertions in `poc/unit.test.ts` — untouched per baseline policy).
- **New Phase 1B suite:** `poc/visual-polish.test.mts` — **10 / 10 PASS**:
  - `parseRgba / formatRgba / stripAlpha` (hex, `#RRGGBBAA`, `rgba()`, `transparent`, invalid input)
  - `isStructuralLabelText` (SMC structural tokens vs arbitrary labels)
  - `polishLabels` removes opaque boxes behind structural SMC labels & guarantees `>= 4.2` contrast on light (`#FFFFFF`) and dark (`#0C0E12`) canvases
  - `polishLabels` preserves bullish/bearish semantic hue
  - `polishLabels` deduplicates exact duplicates and nudges vertical collisions while preserving horizontal anchor `x`
  - `polishLabels` softens non-structural pill labels and preserves `>= 4.2` text contrast
  - `polishBoxes` deduplicates, caps background alpha (`<= 0.11` light / `<= 0.14` dark), softens borders (`<= 1px`), and preserves `borderWidth: 0`
  - `polishLines` deduplicates, caps width `<= 1.25px`, and preserves exact endpoints/styles
  - `polishTables` adapts dark tables to light theme with readable ink and compacts font sizes on mobile
  - `polishPineResults` is pure and never mutates input or alters `plots`, `markers`, or `hlines`
- **Phase 1A replay/paper integrity suite:** `poc/paper-replay.test.mts` — **PASS**

### Full Suite Breakdown
- PASS: `binance-custom.test.ts`, `controller.test.ts`, `dukascopy.test.ts`, `history.test.ts`, `history_ai.test.ts`, `historystore.test.ts`, `overlay.test.ts`, `replay.test.ts`, `watchlist-order.test.ts`, `youtube.test.ts`, `backtest.test.mts`, `broker.test.mts`, `bybit.test.mts`, `capital.test.mts`, `dukascopy2h.test.mts`, `library.test.mts`, `mt5.test.mts`, `paper-replay.test.mts`, `pine.test.mts`, `savedview.test.mts`, `stored_feed.test.mts`, `tradfi.test.mts`, `visual-polish.test.mts`, `inputs-e2e.mts`
- PRE-EXISTING FAIL (unchanged): `unit.test.ts` (47 passed, 2 failed: `LICENSE: attributionLogo is enabled`, `LICENSE: attributionLogo is never disabled anywhere`)

---

## 3. Real Chromium Visual Verification Matrix

Executed against the live Vite dev instance for `/app/applet/apex` with Playwright headless Chromium (deviceScaleFactor `2`), deterministic mocked Binance REST klines (`200` 15m bars & `150` 1h bars, external WebSockets blocked), a real Pine v5 indicator script emitting harsh opaque bright-blue `BOS` boxes, overlapping Order Blocks, Supply/Demand zones, structural lines, colliding labels, and a dark strategy HUD table, plus real seeded Long Position, Short Position, and Rectangle drawings.

| Capture | Viewport | Theme | Console / Page Errors | Key Observations |
| --- | --- | --- | --- | --- |
| `desktop-light.png` | `1440×900` | Light | `0 / 0` | `overlaps: []`. Box-free inline `BOS`, `CHoCH`, `EQL`, `Strong Low`. Translucent layered Order Blocks & Supply/Demand zones. Long/Short position boxes show crisp cobalt/rose fills and unselected `R:R 2.19` / `R:R 2.17` badges. Frosted white `PineTablesOverlay` (`Hide table ^`) sits cleanly at `(856, 66)`, completely clear of the top toolbar. |
| `desktop-dark.png` | `1440×900` | Dark | `0 / 0` | `overlaps: []`. Frosted obsidian `PineTablesOverlay` with crisp green/cobalt/rose metrics, sharp contrast across all inline SMC labels, restrained translucent zones, balanced cobalt/rose position boxes. |
| `mobile-light.png` | `390×844` | Light | `0 / 0` | Header (`y: 8..34`) clear of `Table (1)` chip (`y: 38`). `Volume (20)` legend clear. Both floating toolbars stacked cleanly at `y: 582` and `y: 628` above the time axis and mobile action bar. Inline SMC labels legible. |
| `mobile-dark.png` | `390×844` | Dark | `0 / 0` | Same clean mobile geometry with dark frosted `Table (1)` chip and high-contrast dark-mode labels/zones. |
| `desktop-position-selected.png` | `1440×900` | Light | `0 / 0` | Clicking rectangle renders crisp cobalt selection handles and floating `DrawingEditor` cleanly centered below the top toolbar (`overlaps: []`). |
| `mobile-table-expanded.png` | `390×844` | Light | `0 / 0` | Tapping `Table (1)` expands the frosted white strategy HUD table cleanly below the `BTC/USDT` header row. |
| `desktop-tf-switched.png` | `1440×900` | Light | `0 / 0` | After pan + zoom + `15m → 1h` timeframe switch, all drawings, inline labels, zones, and `PineTablesOverlay` persist cleanly. Selected Short Position renders crisp cobalt/rose `Stop`, `Closed PnL / Risk/Reward`, and `Target` pills with hairline rims and zero clipping. |

### Bugs Found & Fixed During Visual Inspection
1. **Top-right Pine table clipped behind desktop toolbar and colliding with mobile header:** Fixed by adding `PineTablesOverlay.tsx` rendered cleanly below `--chrome-top` (expanded on desktop, collapsed by default on mobile `<600px` at `top+38px`) and passing `tables: []` to the canvas renderer copy.
2. **Mobile floating bars inheriting desktop default coordinates (`72,150` / `72,206`):** `hydrateWorkspace()` populated those defaults from desktop template, bypassing `||` fallbacks. Fixed in `App.tsx` by detecting untouched desktop defaults on `<600px` viewports and remapping them to `{ x: 8, y: 582 }` and `{ x: 8, y: 632 }`.
3. **Long mobile legend chip stretching across the chart:** Fixed in `ChartPane.tsx` by capping non-selected legend chip text width (`max-w-[180px]` compact / `max-w-[280px]` desktop).
4. **Type mismatch in `PineTablesOverlay.tsx` and `poc/visual-polish.test.mts`:** Caught by `tsc --noEmit` (`PineTable` has no `id`; exact `PinePlotOutput` / `PineHLineOutput` / marker fields) and fixed before final passing verification.

Screenshots stored in `/app/applet/apex-audit/phase1b-screenshots/`.
