# ApexChart — Phase B Completion Report: Core Workspace Reconstruction

**Date:** 20 December 2026  
**Status:** Phase B Complete — Verified (TypeScript, Vite Build, Server Bundle, 14/14 Protected SHA-256 Checksums, Headless Chromium Visual & Interactive Matrix across 6 Viewports in Light & Dark Themes)  
**Primary Reference:** `APEXCHART_TRADINGVIEW_SCREENSHOT_FORENSIC_SPECIFICATION_e6f5f366.pdf` (22 pages, Refs 01–12 + R1–R12 + Desktop Parity Addendum)  
**Branding:** ApexChart (`#2962FF` cobalt-blue accent, crisp `#FFFFFF` light / `#131722` dark slate surfaces, original ApexChart assets only)

---

## 1. Executive Summary

Phase B completely replaced the legacy Apple/iOS floating-glass shell with a **docked, TradingView-style multi-pane workspace** across desktop, tablet, and mobile:

- **Full-width docked `TopToolbar` (`44px`)** with responsive visibility so `768px` and `1024px` tablets show zero clipped controls.
- **Docked full-height left `DrawingToolbar` (`44px` tablet / `48px` desktop)** with `34×34px` hit targets, cobalt favorite stars, and viewport-fixed flyouts that are never clipped by vertical scrolling.
- **Central chart stage** consuming **71.4%–78.5% plot width** on wide desktops (`1440px` / `1920px` with Watchlist open), **88.5%–91.0%** on tablets (`768px` / `1024px` with auto-collapsed right rail), and **100%** on mobile (`390px` / `430px`).
- **Docked `DateRangeFooter` (`30px`)** below the chart stage (`1D`–`ALL`, Go-to-date, responsive `Reset`, live clock + timezone picker, `%` / `log` / `auto` / `inv` scale toggles, fullscreen).
- **Drag-resizable docked `RightPanel` (`260–460px`, default `320px`)** with `44px` `RightRail` on desktop (`>=1024px`), converting to a **non-squeezing slide-over drawer** on tablet portrait (`600–1023px`, exact `top: 44px; bottom: 0` viewport fit).
- **Drag-resizable docked `BottomDrawer` (`160–520px`, default `260px`)** mounted strictly inside the central column (never overlaps LeftRail or RightPanel), with Maximize/Restore and cobalt active tab underline (`Trading Panel` / `Replay Trading`, `Strategy & Pine`, `Screener`, `Heatmap`).
- **Flat mobile workspace (`<600px`)**: `48px` docked action bar (`BTCUSDT`, `15m`, AI orb, Drawings, `fx`, Analysis Hub `•••`, Undo/Redo) above a flat `50px` 5-tab `MobileNavBar` (`Watchlist`, `Chart`, `Explore`, `Ideas`, `Menu`), zero floating pill clutter, and zero floating favorites overlap by default.
- **Zero modifications to the 14 protected renderer files** (`14/14` SHA-256 checksum match).
- **All existing real functionality preserved**: live/historical feeds, drawing tools, Object Tree, indicators, chart settings, multi-chart layouts (`1x1`, `2x2`, etc.), Bar Replay & live isolation, paper trading, positions/orders, Pine Editor, Strategy Tester, and workspace persistence.

---

## 2. Exact Files Changed (Phase B)

### Created
- `apex/src/ui/workspace.css` — Flat TradingView docked workspace tokens & resizer handle styles (replaced `apple.css`).
- `apex/src/utils/initialChartView.ts` — Responsive initial `barSpacing` / `rightOffset` seeding helper (runs once on load before `savedView.ts`, never overwrites user zoom) + `resetPaneToResponsiveView()` with persistence to `apex.chartView.v1`.
- `apex/src/components/layout/DateRangeFooter.tsx` — Docked `30px` date range, clock/timezone, scale toggles, and responsive `Reset` footer.
- `apex/public/NOTICE.txt` — Apache-2.0 attribution notice for `lightweight-charts@5.2.1` (and explicit disclaimer that `pinets@0.13.1` AGPL-3.0-only is a **separate public-distribution blocker** not resolved by a notice file).

### Modified
- `apex/src/index.css` — Replaced `@import "./ui/apple.css";` with `@import "./ui/workspace.css";` and aligned Tailwind `@theme` tokens.
- `apex/src/ui/theme.css` — TradingView crisp light/dark palette + ApexChart Cobalt (`#2962FF`), sharp `4–8px` desktop radii, hairline dividers.
- `apex/index.html` — Removed hardcoded dark `bg-black text-[#F2F2F7]` body styling in favor of semantic `bg-page text-ink`.
- `apex/src/main.tsx` — Imported `./utils/initialChartView` on line 1 before `App.tsx` so initial seeding executes strictly before `savedView.ts` reads `localStorage`.
- `apex/src/utils/storage.ts` — Updated defaults (`scales.textSize: 12`, OHLC/Change/Volume status line enabled, `showFavoritesFloatingBar: window.innerWidth >= 600`).
- `apex/src/App.tsx` — Replaced floating-chrome shell with docked TradingView flex layout, persisted `{ rightWidth, rightCollapsed, bottomHeight }` in `apex.tvLayout.v1`, auto-collapsed `RightPanel` below `1280px`, wired `DateRangeFooter` & responsive Reset View, upgraded mobile docked action bar touch targets (`48px` height, `bg-line` hairline dividers, `aria-label`s).
- `apex/src/components/layout/TopToolbar.tsx` — Rebuilt single-row docked `44px` toolbar; responsive visibility tuned so `768px` and `1024px` have zero clipped controls; widened `More timeframes` button to `28px`.
- `apex/src/components/layout/DrawingToolbar.tsx` — Docked full-height left rail (`44/48px`), `34×34px` hit targets, viewport-fixed flyouts preventing `overflow-y-auto` clipping.
- `apex/src/components/layout/MobileNavBar.tsx` — Flat docked `50px` 5-tab bar with safe-area padding.
- `apex/src/components/panels/RightPanel.tsx` — Added vertical drag-resize splitter (`260–460px`), widened `RightRail` to `44px`, fixed tablet slide-over drawer height (`lg:h-full` so `top-[44px] bottom-0` sizes exactly inside viewport).
- `apex/src/components/panels/BottomDrawer.tsx` — Added horizontal drag-resize splitter (`160–520px`), Maximize/Restore toggle, flat `34px` tab strip with cobalt active indicator, hid `Open P&L` below `lg` so `768px` never clips.
- `apex/src/components/chart/FloatingFavoritesBar.tsx` — Restyled to flat hairline `6px`-rounded TradingView strip.
- `apex/src/components/chart/FloatingTimeframeBar.tsx` — Restyled to flat hairline `6px`-rounded TradingView strip.
- `apex/src/components/chart/ReplayController.tsx` — Restyled to flat bar positioned cleanly above `DateRangeFooter`.
- `apex/src/components/chart/ChartPane.tsx` — Cleaned status-line positioning (removed `--chrome-left`/`--chrome-top` glass offsets) and softened backdrop (`bg-surface/65 backdrop-blur-[2px]`).

### Unchanged / Protected
- **Zero edits** to `apex/src/components/chart/LightweightChartCanvas.tsx` or any of the 13 files in `apex/src/components/chart/lwc/*`.
- `apex/src/ui/chromeAutoHide.ts` retained solely because `AnalysisHubSheet.tsx` still imports it (cleanup deferred to Phase C).

---

## 3. Build & TypeScript Verification

Command executed: `npm --prefix apex run lint && npm --prefix apex run build`

- **TypeScript (`tsc --noEmit`):** **PASS** (0 errors)
- **Vite Production Build (`vite build`):** **PASS** (`✓ 2212 modules transformed`, built in `2.35s`)
  - Note: Vite emitted its standard chunk-size warning for `index` (`2,247.24 kB`) and `pinets` (`797.30 kB`) chunks (`> 500 kB`); code-splitting is optional follow-up work.
- **Server Bundle (`esbuild server.ts`):** **PASS** (`server.js  83.2kb`, `21ms`)
- **Dev Server (`restart_dev_server`):** Restarted cleanly, responding `HTTP/1.1 200 OK` on `http://127.0.0.1:3000/`.

---

## 4. Protected Renderer SHA-256 Checksum Verification (14 / 14 Match)

Verified via `sha256sum -c apex-audit/phase-b/protected-baseline.sha256`:

| File | SHA-256 | Status |
|---|---|---|
| `apex/src/components/chart/LightweightChartCanvas.tsx` | `9e529027a01e9d741b73411da65ae20ec0a96fd4a60f86061f984cd735d7746e` | **OK** |
| `apex/src/components/chart/lwc/ChartHud.tsx` | `7cc300e12fcc3a585b5e29434f62c9f76f84746748fa601e3497c001184a8908` | **OK** |
| `apex/src/components/chart/lwc/chartOptions.ts` | `bd71b3038e2443177d5329f63d847accc6a104186103eeee1ba8af45e2e4010d` | **OK** |
| `apex/src/components/chart/lwc/drawingController.ts` | `8d4127efa22791a17e67bae87442cac2179ae14937e62623d2c138bd9d021373` | **OK** |
| `apex/src/components/chart/lwc/drawingPrimitive.ts` | `a7872ea80eb6e32d575f02cfd54aafc3d60f881042779e41b7900bb4334801a` | **OK** |
| `apex/src/components/chart/lwc/mainSeries.ts` | `cfa12237fe4c506b1cbbb4db26c91277e1603b8673a0c956a9ed717f1cda8e32` | **OK** |
| `apex/src/components/chart/lwc/overlayData.ts` | `e9d56f805de349a478e4b63e2c2e771ba9c8bb618659efb92cf88dbf6fb30ebe` | **OK** |
| `apex/src/components/chart/lwc/overlayRenderer.ts` | `06653fd9cb1ee5ce63ea6e1f4082153eb61291d7e3d8ce92179f2f4d00fffb4a` | **OK** |
| `apex/src/components/chart/lwc/pointerRouter.ts` | `508df76f83788e1de6c1e773cb55040382251b9df17c93ff5bec16e4b96c8b98` | **OK** |
| `apex/src/components/chart/lwc/savedView.ts` | `d1de655ac32ce14a66121c8e9478506e812279228de40f6d57a2425b9c28088d` | **OK** |
| `apex/src/components/chart/lwc/seriesFeeder.ts` | `8e433c901f1f4b72ef249c2c91a8cebc0523a7a1ec700602413962b7a56bc1e0` | **OK** |
| `apex/src/components/chart/lwc/straighten.ts` | `85b3a6fc32713f7df89e6ee4ca654a9c8c46696c826ed730facd834fd24b3aab` | **OK** |
| `apex/src/components/chart/lwc/timeAdapter.ts` | `ff6c4372f5bc8fae733c8fff0bf151885c2ffa355a5c7a813e9e10b4782d1620` | **OK** |
| `apex/src/components/chart/lwc/timeMapping.ts` | `03421e02a1d1f44c99e82c7686f96edbda2f6191d33823e21f5c2fe852e37231` | **OK** |

Note: `.git` repository history is absent in this container environment (`fatal: not a git repository`), and no `.zip` archive files were present in the workspace root or `apex/`. Baseline protection was therefore enforced via SHA-256 checksums (`apex-audit/phase-b/protected-baseline.sha256`).

---

## 5. Browser Verification Matrix (Headless Chromium)

Executed with `playwright-core` against live `http://127.0.0.1:3000/`:

| Viewport | DPR | TopBar | LeftRail | RightPanel | Plot Width | Footer | Overflow-X | Seeded `barSpacing` / `rightOffset` | Buttons `<28px` |
|---|---:|---:|---:|---|---:|---:|---|---|---:|
| `1920×1080` | 1 | `44px` | `48px` | `320px` (docked) | **78.5%** (`1508px`) | `30px` | `false` | `13.33px` / `8` | `0` |
| `1440×900` | 1 | `44px` | `48px` | `320px` (docked) | **71.4%** (`1028px`) | `30px` | `false` | `8.89px` / `8` | `0` |
| `1024×768` | 1 | `44px` | `48px` | auto-collapsed | **91.0%** (`932px`) | `30px` | `false` | `8.00px` / `8` | `0` |
| `768×1024` | 1 | `44px` | `44px` | slide-over (`y:44 → 1024`) | **88.5%** (`680px`) | `30px` | `false` | `7.65px` / `8` | `0` |
| `390×844` | 2 | hidden | hidden | sheet | **100%** (`390px`) | hidden | `false` | `5.96px` / `6` | `0` |
| `430×932` | 2 | hidden | hidden | sheet | **100%** (`430px`) | hidden | `false` | `6.70px` / `6` | `0` |

### Interactive & Structural Evidence

1. **Bottom Panel Open & Non-Overlap (`1440×900`)**
   - `bottomDrawer`: `{ x: 48, y: 640, w: 1028, h: 260, right: 1076, bottom: 900 }`
   - `drawingToolbar`: `{ x: 0, y: 44, w: 48, h: 856, right: 48, bottom: 900 }`
   - `main` resized to `{ x: 48, y: 44, w: 1028, h: 566, right: 1076, bottom: 610 }`
   - `overlapsLeftRail`: **`false`** | `overlapsRightPanel`: **`false`**

2. **Drag-Resize Panels Without Overlapping Chart (`1440×900`)**
   - `RightPanel`: dragged `320px` → **`412px`** (persisted in `apex.tvLayout.v1`)
   - `BottomDrawer`: dragged `260px` → **`352px`** (persisted in `apex.tvLayout.v1`)
   - `main` cleanly shrunk to `{ x: 48, y: 44, w: 936, h: 474, right: 984, bottom: 518 }`
   - `canvasOverlapsRight`: **`false`** | `canvasOverlapsBottom`: **`false`**

3. **Tablet Slide-Over Drawer Non-Squeeze (`768×1024`)**
   - `mainWidthBefore`: **`680px`** | `mainWidthAfter`: **`680px`** (`chartNotSqueezed: true`)
   - Drawer fits cleanly from `top: 44px` to `bottom: 1024px` (fixed during verification after catching an initial `44px` bottom overflow caused by `h-full` overriding `bottom-0`).

4. **Zoom Persistence Across Reload (`1440×900`)**
   - Initial seeded: `{ barSpacing: 8.89, rightOffset: 8 }`
   - After wheel zoom: `{ barSpacing: 15.749177..., rightOffset: -11.351271... }`
   - After page reload: `{ barSpacing: 15.749177..., rightOffset: -11.351271... }` (`persistedAcrossReload: true`)

5. **Responsive Reset View — Single & Multi-Chart (`1440×900`)**
   - `1×1` active pane width `936px` (`plotW = 868px`): Reset set `{ barSpacing: 8.04, rightOffset: 8 }` (exact match to `868 / 108 = 8.037`).
   - `2×2` multi-chart active pane width `~468px` (`plotW = 400px`): Reset set `{ barSpacing: 7.41, rightOffset: 6 }` (exact match to `400 / 54 = 7.407`). All 4 panes rendered independently (`16` chart canvases total across price/volume/overlay layers).

6. **Mobile Theme Toggle & Live Chart Canvas Sync (`390×844` & `430×932`)**
   - Verified tapping real `Menu → Light` switched both UI chrome **and** chart canvas to pure white (`#FFFFFF`) with legible emerald/crimson candles and crisp hairline borders.

---

## 6. Issues Caught & Fixed During Phase B QA

1. **`RightPanel` tablet slide-over overflow (`44px` clipped at bottom):** `h-full` overrode `top-[44px] bottom-0`. Fixed with `lg:h-full` in `RightPanel.tsx`.
2. **`TopToolbar` clipping at `768px` & `1024px`:** `Replay` / `More timeframes` slightly clipped next to Undo. Tuned responsive breakpoints (`lg:` / `xl:`) and bumped `More timeframes` from `26px` → `28px`.
3. **`BottomDrawer` `Open P&L` clipping at `768px`:** Hid `Open P&L` below `lg` so `$100,000.00` displays unclipped on tablet portrait.
4. **`DateRangeFooter` tight spacing at `768px`:** Hid parenthesized timezone label below `lg`.
5. **Reset View persistence:** Updated `resetPaneToResponsiveView()` in `initialChartView.ts` to persist reset `{ barSpacing, rightOffset }` back into `apex.chartView.v1`.
6. **Chart status-line visual weight:** Softened `bg-surface/85` → `bg-surface/65 backdrop-blur-[2px]` in `ChartPane.tsx`.

---

## 7. Screenshot Inventory (`apex-audit/phase-b/screenshots/`)

16 real headless Chromium captures visually inspected:
- **Desktop `1920×1080`:** `desktop-1920-dark.png` (`204K`), `desktop-1920-light.png` (`206K`)
- **Desktop `1440×900`:** `desktop-1440-dark.png` (`172K`), `desktop-1440-light.png` (`174K`), `desktop-1440-bottom-open-dark.png` (`182K`), `desktop-1440-resized-dark.png` (`185K`), `desktop-1440-multichart-dark.png` (`230K`)
- **Tablet `1024×768`:** `tablet-1024-dark.png` (`83K`), `tablet-1024-light.png` (`84K`)
- **Tablet `768×1024`:** `tablet-768-dark.png` (`85K`), `tablet-768-light.png` (`86K`), `tablet-768-right-drawer-dark.png` (`120K`)
- **Mobile `390×844` @2x:** `mobile-390-dark.png` (`174K`), `mobile-390-light.png` (`174K`)
- **Mobile `430×932` @2x:** `mobile-430-dark.png` (`183K`), `mobile-430-light.png` (`183K`)

---

## 8. Licensing Status (Honest Compliance Notes)

1. **TradingView Lightweight Charts (`lightweight-charts@5.2.1`) — Apache-2.0:**
   - Because `attributionLogo: false` is set in the protected renderer, `apex/public/NOTICE.txt` was added containing the required Apache-2.0 copyright/attribution notice referencing `node_modules/lightweight-charts/LICENSE`. Phase C should also expose a reachable **About / Third-Party Notices** screen in the UI.
2. **PineTS (`pinets@0.13.1`) — AGPL-3.0-only — SEPARATE PUBLIC-DISTRIBUTION BLOCKER:**
   - PineTS carries an **AGPL-3.0-only** copyleft licence. **Adding `NOTICE.txt` or an About/Licences page does NOT resolve AGPL-3.0 obligations.** Before any public distribution or network-service launch, ApexChart requires either: (a) a commercial licence from PineTS's copyright holder, (b) full AGPL-3.0 compliance (releasing corresponding source), or (c) replacement of the PineTS dependency.

---

## 9. Honest Limitations & Observations (Pre-Existing / Environment)

- **Headless DPR scaling (`ratioX = 1.00` at `dpr = 2`):** Playwright headless shell reported `canvas.width === cssWidth` even on `mobile-390`/`mobile-430` (`deviceScaleFactor: 2`). Needs verification on a real retina/physical device or full Chrome binary during Phase C (not altered since canvas sizing lives inside the protected renderer).
- **Mobile countdown pill slightly overlaps nearby price tick:** On `mobile-390-light.png` / `mobile-430-light.png`, the red/green live price+countdown label slightly overlaps the `46300.00` grid tick right below it — inside protected `lwc/*`, left untouched and noted.
- **Console errors during headless run:** Only Vite dev-server HMR WebSocket refusal (`ws://127.0.0.1:24678/?token=...` — HMR is disabled in this container). **Zero application JS runtime errors** observed.
- **No `.git` directory or original `.zip`:** Absent inside the container workspace; SHA-256 baseline enforcement substituted for protected renderer integrity.
- **Deferred to Phase C:** Dedicated About / Third-Party Notices modal, removing unused `chromeAutoHide.ts` import from `AnalysisHubSheet.tsx`, keyboard-shortcut polish, dialog/menu visual refinement, and code-splitting optimization.
