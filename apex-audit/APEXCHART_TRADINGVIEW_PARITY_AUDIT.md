# ApexChart — TradingView Parity Audit (Phase A, Read-Only)

**Audit Date:** 2026-12-20  
**Scope:** Read-only forensic audit against `APEXCHART_TRADINGVIEW_SCREENSHOT_FORENSIC_SPECIFICATION_e6f5f366.pdf` (all 22 pages: 12 mobile screenshots + R1–R12 documentation + Desktop Parity & Chart Sizing Addendum).  
**Production Code Modified:** **None** (`0` source files edited).  
**Status:** Ready for owner review and approval before starting Phase B.

---

## 1. Executive Summary

ApexChart is already a feature-rich charting terminal built around a protected `lightweight-charts@5.2.1` renderer, with working multi-provider data feeds, Phase 1A replay/paper-trading isolation, Phase 1B visual engineering, and Phase 1C drawing lifecycle + Object Tree + context menus. **It is not a toy or blank shell — the core technical problem is workspace geometry, chrome placement, responsive sizing, hit-target ergonomics, and desktop/mobile parity polish.**

### Most Important Findings
1. **Why the chart looks tiny & cramped (measured live in Chromium):**
   - **Floating pills overlay the plot canvas** (`TopToolbar` `54px` tall at `y: 0..54`, `DrawingToolbar` `44px` wide at `x: 10..54`, `--chrome-top: 58px; --chrome-left: 62px;`) instead of docked TradingView-style regions. When the bottom drawer opens at `1280×800`, the main candle canvas shrinks to `882×366px` — leaving only **`~312px` (`39%` of viewport height)** unobstructed below the floating top bar!
   - **Forced open, non-resizable `RightPanel` (`330px` = `290px` + `40px` rail)** stays open all the way down to `600px` viewport width. At **`1024×768`**, canvas width drops to **`61.1%`** (`626px`) — failing the `≥65%` target. At **`768×1024`**, canvas width collapses to **`48.2%`** (`370px`)!
   - **Default `DEFAULT_VISIBLE_BARS = 120`** (inside protected `LightweightChartCanvas.tsx:54`) produces **`2.43px`/bar** on `360×800` phones (`292px` canvas), **`2.68px`/bar** on `390×844` phones (`322px` canvas), and **`3.08px`/bar** at `768×1024` (`370px` canvas). **Fixable outside the protected renderer** via `savedView` (`apex.chartView.v1`) / `syncTimeWindow(barWidth, rightOffset)`.
   - **Default scale font size is `11px`** (`storage.ts:49`), below the `12–13px` desktop readability target (even though `ChartSettingsModal.tsx:442` already lets users pick `8–13px`, there is no `14px` option and the default is `11px`).
   - **Volume sub-pane ratio:** protected `LightweightChartCanvas.tsx:947` uses `setStretchFactor(i === 0 ? 3.5 : 1)`, giving Volume `22.2%` height (`152px` on `390×844`, `105px` on `1280×800` with drawer open).
   - **Mobile `390×844` @ `dpr=2` headless Chromium observation:** all 11 `<canvas>` elements reported `canvas.width === cssWidth` (`ratioX = 1.00`) despite `window.devicePixelRatio === 2`. Needs re-verification on a real 2×/3× device / headed Chromium in Phase B before blaming `lightweight-charts`.
2. **Desktop hit targets are below TradingView/PDF targets (`32–40px`):**
   - `TopToolbar` buttons measured **`22–26px` tall** (`Search 130×24`, `1m/5m/1h/4h/1d 26×24`, `TF chevron 22×22`, `Chart style 46×22`, `Compare 30×22`).
   - `DrawingToolbar` rail buttons measured `32×32px` at `900px`/`800px` height, **shrinking to `32×27px` at `1440×720`** due to `apple.css:77–80` (`@media (max-height: 760px)`).
   - `ObjectTreePanel` row action buttons are **`16×16px` (`w-4 h-4`)**.
3. **Top-priority legal/compliance & repo caveats carried forward:**
   - **Git metadata is absent** in this container (`fatal: not a git repository` on both `/` and `/apex`) because container restore strips `.git`. Previous commit hashes (`phase0-baseline`, `7a07599`, `623c738`, `738556c`) are documented in earlier `/apex-audit/` reports, not verifiable locally via `git log`.
   - **Licensing blockers remain open** (see Section 8): `pinets@0.13.1` is **AGPL-3.0-only**, and `lightweight-charts@5.2.1` has `attributionLogo: false` with no user-reachable About/Licences `NOTICE.txt` page yet (causing the 2 pre-existing `poc/unit.test.ts` failures).

---

## 2. Environment, Build & Baseline Integrity

| Check | Result | Notes |
| --- | --- | --- |
| Live Dev Server (`http://127.0.0.1:3000/`) | **PASS** | Serving ApexChart Terminal cleanly (`200 OK`, no-cache HTML, `allowedHosts: true`, zero WS port `24678`). |
| TypeScript (`npm --prefix apex run lint` → `tsc --noEmit`) | **PASS** | Exit code `0`, zero errors. |
| Git Working Tree / Tags | **UNAVAILABLE** | `.git` directory is stripped on container restore (`fatal: not a git repository`). Cannot verify `phase0-baseline` tag or commit hashes via Git CLI. |
| Playwright Headless Chromium | **PASS (via explicit path)** | `playwright-core` defaults to missing `chromium-1248`, but `/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell` runs cleanly. |
| Console / Page Errors on Load | **1 Observed** | `PAGE_ERRORS: ['WebSocket closed without opened.']` when external live market WS disconnects/fails. |
| Pre-Existing Test Failures (from Phase 1A/1B/1C reports) | **12 Known** | `poc/unit.test.ts` (2 `LICENSE: attributionLogo` checks), LWC harness `B1/A4/T1×7` (9 warmup-null count checks), `D3` (1 drag threshold `48px` vs `60±4px`). |

### Protected Renderer SHA-256 Verification (14 / 14 Exact Match)

Verified directly via `sha256sum` during Phase A — **zero bytes changed vs Phase 0 baseline**:

| File | SHA-256 | Match |
| --- | --- | --- |
| `apex/src/components/chart/LightweightChartCanvas.tsx` | `9e529027a01e9d741b73411da65ae20ec0a96fd4a60f86061f984cd735d7746e` | ✅ EXACT |
| `apex/src/components/chart/lwc/ChartHud.tsx` | `7cc300e12fcc3a585b5e29434f62c9f76f84746748fa601e3497c001184a8908` | ✅ EXACT |
| `apex/src/components/chart/lwc/chartOptions.ts` | `bd71b3038e2443177d5329f63d847accc6a104186103eeee1ba8af45e2e4010d` | ✅ EXACT |
| `apex/src/components/chart/lwc/drawingController.ts` | `8d4127efa22791a17e67bae87442cac2179ae14937e62623d2c138bd9d021373` | ✅ EXACT |
| `apex/src/components/chart/lwc/drawingPrimitive.ts` | `a7872ea80eb6e32d575f02cfd54aafc3d60f881042779e41b7900bb4334801a1` | ✅ EXACT |
| `apex/src/components/chart/lwc/mainSeries.ts` | `cfa12237fe4c506b1cbbb4db26c91277e1603b8673a0c956a9ed717f1cda8e32` | ✅ EXACT |
| `apex/src/components/chart/lwc/overlayData.ts` | `e9d56f805de349a478e4b63e2c2e771ba9c8bb618659efb92cf88dbf6fb30ebe` | ✅ EXACT |
| `apex/src/components/chart/lwc/overlayRenderer.ts` | `06653fd9cb1ee5ce63ea6e1f4082153eb61291d7e3d8ce92179f2f4d00fffb4a` | ✅ EXACT |
| `apex/src/components/chart/lwc/pointerRouter.ts` | `508df76f83788e1de6c1e773cb55040382251b9df17c93ff5bec16e4b96c8b98` | ✅ EXACT |
| `apex/src/components/chart/lwc/savedView.ts` | `d1de655ac32ce14a66121c8e9478506e812279228de40f6d57a2425b9c28088d` | ✅ EXACT |
| `apex/src/components/chart/lwc/seriesFeeder.ts` | `8e433c901f1f4b72ef249c2c91a8cebc0523a7a1ec700602413962b7a56bc1e0` | ✅ EXACT |
| `apex/src/components/chart/lwc/straighten.ts` | `85b3a6fc32713f7df89e6ee4ca654a9c8c46696c826ed730facd834fd24b3aab` | ✅ EXACT |
| `apex/src/components/chart/lwc/timeAdapter.ts` | `ff6c4372f5bc8fae733c8fff0bf151885c2ffa355a5c7a813e9e10b4782d1620` | ✅ EXACT |
| `apex/src/components/chart/lwc/timeMapping.ts` | `03421e02a1d1f44c99e82c7686f96edbda2f6191d33823e21f5c2fe852e37231` | ✅ EXACT |

---

## 3. Live Chromium Sizing Measurements & Tiny-Chart Root-Cause Analysis

All measurements below were captured read-only from the live running server (`http://127.0.0.1:3000/`) with default fresh workspace state (no prior `localStorage`).

### 3.1 Measured Geometry Across Required Viewports

| Viewport (CSS, DPR) | `main` (`w×h`) | `RightPanel` (`w`) | Primary Candle Canvas (`w×h`) | Canvas Width % of Viewport | Top Chrome (`h`) | Left Rail (`w×h`) | Drawer (`h`) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `1440×900` (DPR 1) | `1110×868` | `330px` (22.9%) | `1042×653` | **72.4%** ✅ | `54px` (overlay) | `44×606` (overlay) | `32px` |
| `1280×800` (DPR 1) | `950×768` | `330px` (25.8%) | `882×575` | **68.9%** ✅ | `54px` (overlay) | `44×606` (overlay) | `32px` |
| `1280×800` (Bottom Open) | `950×500` | `330px` (25.8%) | **`882×366`** | **68.9% w / 45.8% h** ⚠️ | `54px` (overlay) | `44×606` (overflow!) | `300px` |
| `1024×768` (DPR 1) | `694×736` | `330px` (32.2%) | **`626×550`** | **61.1%** ❌ (<65%) | `54px` (overlay) | `44×606` (overlay) | `32px` |
| `768×1024` (DPR 1) | `438×992` | `330px` (43.0%) | **`370×749`** | **48.2%** ❌ (<65%) | `54px` (overlay) | `44×606` (overlay) | `32px` |
| `390×844` (DPR 2) | `390×712` | Hidden (sheet) | `322×531` (`pxW=322`) | **82.6% w / 62.9% h** | None | None (sheet) | None |
| `360×800` (DPR 2) | `360×668` | Hidden (sheet) | `292×497` | **81.1% w / 62.1% h** | None | None (sheet) | None |

**Measured vertical breakdown on `390×844` mobile:**
- Main candle canvas: `y: 0..531` (`531px`) — header + legends + floating `Table (1)` pill share top pixels.
- Volume sub-pane canvas: `y: 532..684` (`152px` = `22.2%` of plot height). **Note:** default `FloatingFavoritesBar` (`264×42px`) sits at `y: 582..624`, directly over the volume bars!
- Time axis canvas: `y: 684..712` (`28px`).
- Bottom chart action bar (`glass`, `BTCUSDT / 15m / AI / Draw / fx / ...`): `y: 718..766` (`48px`), occupying the `mb-[60px]` reservation under `main`. *(Correction from initial assumption: the gap is intentional for this bar, not accidental double-margin.)*
- `MobileNavBar`: `y: 778..836` (`58px`).

**Measured hit targets:**
- `TopToolbar` buttons (`1440×900`, `1280×800`, `1024×768`): Search `130×24`, `1m/5m/1h/4h/1d` **`26×24`**, `15m` `33×24`, TF chevron **`22×22`**, Chart style **`46×22`**, Compare **`30×22`**, AI `30×30`, Indicators `92×24` (`30×22` at `768px`). **Target: `32–40px`.**
- `DrawingToolbar` rail buttons: `32×32` at `900px`/`800px` height; **`32×27` at `1440×720`** (triggered by `apple.css:77–80`). **Overflow hazard:** at `1280×800` with bottom drawer open (`main.h = 500px`), `leftRail` remains `606px` tall (`y: 62..668`), overlapping into the bottom drawer by **`168px`!**

### 3.2 Exact Technical Root Causes (Checklist (a)–(i) from PDF Addendum p.21)

| Cause | Present? | Exact Evidence (`file:line` / Measurement) | Fixable Outside Protected Renderer? |
| --- | --- | --- | --- |
| **(a) Container loses width/height to excess headers, padding, sidebars** | **YES — HIGH** | 1) `TopToolbar` (`54px`) + `DrawingToolbar` (`44px`, `left: 10px`) float **over** the chart canvas (`--chrome-top: 58px; --chrome-left: 62px;` in `apple.css:68–69`); `.stage-multi` adds dead `padding: 62px 0 0 62px`.<br>2) `RightPanel.tsx:1118` hardcodes `w-[290px]` + `w-10` rail = `330px` **non-resizable** and force-open down to `600px` (`48.2%` plot width at `768px`, `61.1%` at `1024px`).<br>3) `BottomDrawer.tsx:490` hardcodes `h-[300px]` (non-resizable), shrinking main candle pane to `366px` (`~312px` visible under floating top bar) at `1280×800`. | **YES** |
| **(b) Canvas CSS size vs device-pixel ratio** | **INVESTIGATE** | At `390×844` (`dpr = 2`), headless Chromium reported `pxW = 322, pxH = 531` (`ratioX = 1.00`) for all 11 canvases. Needs verification on real DPR≥2 hardware / headed Chromium before changing anything. | Check LWC option / shell resize timing |
| **(c) Price/time gutters too wide** | **PARTIAL** | Right price scale measures **`68px`** (`17.4%` of `390px` phone width, `18.9%` of `360px`). Time axis is `28px`. Acceptable on desktop, slightly wide on 360px phones (driven by label formatting/font inside LWC). | Partial (via scale font / label precision) |
| **(d) Bar spacing too low** | **YES — HIGH** | Protected `LightweightChartCanvas.tsx:54` sets `DEFAULT_VISIBLE_BARS = 120`. At `360px` (`292px` canvas) that is **`2.43px`/bar**; at `390px` (`322px`) **`2.68px`/bar**; at `768px` (`370px`) **`3.08px`/bar**. | **YES** (seed `apex.chartView.v1` / call `syncTimeWindow` on first load when no saved view exists!) |
| **(e) Auto-fit compresses price action** | **LOW / KNOWN** | `showHighLow` off by default; `topMarginPct: 5, bottomMarginPct: 6` (`storage.ts:57–58`). Phase 1B `VIS-5` noted labels above highest high can slightly clip near top ceiling. | **YES** (adjustable margins + auto-fit helper) |
| **(f) Candle bodies/wicks/lines too thin** | **YES (consequence of d)** | Direct result of `2.4–3.1px` bar spacing on narrow screens and `6–8px` on desktop when `120` bars fit by default. Raising initial bar spacing immediately widens candle bodies & gaps into the `5–9px` / `2–4px` target band. | **YES** (same as d) |
| **(g) Typography & contrast weak** | **YES — MEDIUM** | `storage.ts:49` sets `scales.textSize: 11` (below `12–13px` desktop target). `TopToolbar.tsx:221` hides brand wordmark + action labels below `1800px` (`hidden min-[1800px]:inline`). `statusLine.showOHLC/showChange/showVolume` default to `false` (`storage.ts:33–35`). | **YES** |
| **(h) Fixed-height wrappers / floating chrome consume plot area** | **YES — HIGH** | `DrawingToolbar` (`leftRail`) is fixed-height `606px` and **bleeds over `BottomDrawer`** when open on `1280×800`. `FloatingFavoritesBar` defaults to `{ x: 8, y: 582 }` and `FloatingTimeframeBar` to `{ x: 8, y: 632 }` (`App.tsx:2428, 2446`) overlapping volume sub-pane and colliding on shorter phones. | **YES** |
| **(i) Logical coordinates mismatch CSS display** | **NO** | Measured `canvases[0].cssW/cssH` matches container rects; Phase 1B/1C verified coordinate anchoring on desktop and mobile. | N/A |

---

## 4. PDF-to-Codebase Parity Matrix (All 22 Pages)

Status legend: **WORKING** (implemented & usable), **PARTIAL** (works with gaps vs PDF), **MISSING** (not implemented), **BROKEN** (layout/runtime defect).

### 4.1 Mobile Screenshot Specifications (Pages 3–14, Refs 01–12)

| Ref | Feature Area | Status | Existing Implementation | Key Gaps vs PDF Spec |
| --- | --- | --- | --- | --- |
| **Ref 01** | Watchlist & market list | **PARTIAL** | `MobileWatchlistView.tsx`, `RightPanel.tsx` (multiple lists, create list, drag reorder, flags, sort, tabular last/chg%, 5-tab `MobileNavBar`) | Missing list rename/duplicate/delete/sections/import/export/clear; no explicit stale/disconnected quote badge per row; desktop `RightPanel` width fixed at `290px`. |
| **Ref 02** | Main chart workspace | **PARTIAL** | `ChartPane.tsx`, `App.tsx` (symbol header, right scale, countdown, floating favorites strip, bottom action bar, 5-tab nav) | **Tiny candles** on `360–390px` (120 bars default); `FloatingFavoritesBar` overlaps volume bars (`y: 582`); `statusLine` OHLC/change/volume OFF by default; `Slot` pill says `Live` during replay (`Phase 1A` note). |
| **Ref 03** | Drawings — Tools/Utilities | **PARTIAL** | `MobileDrawingsSheet.tsx:283–362` (Measure, Eraser, Keep drawing, Hide, Lock all, Magnet cycle, Remove drawings, Zoom In, Zoom Out) | No per-card overflow menu; **no tool descriptions/aliases** in search; **Remove drawings** clears immediately (`onRequestRemoveAll` needs count/scope confirm audit in Phase C); Zoom Out never shows disabled state at min zoom. |
| **Ref 04** | Favorites & quick-access strip | **PARTIAL** | `MobileDrawingsSheet.tsx:364–397` (grouped under original category headings, Recent tools section, "Show favorites on Chart" toggle) | Uses amber/gold star (`text-amber-400`) instead of PDF requirement: **ApexChart cobalt accent** (`Ref 04` p.6). |
| **Ref 05** | Pattern tools catalogue | **WORKING (Visual Audit Pending)** | `MobileDrawingsSheet.tsx:74–93` — all 14 PDF tools present (`XABCD`, `Cypher`, `H&S`, `ABCD`, `Triangle`, `Three drives`, all 5 `Elliott`, `Cyclic lines`, `Time cycles`, `Sine line`) | Needs multi-zoom geometry/label regression validation in Phase C; no per-tool anchor hint/preview caption. |
| **Ref 06** | Forecasting & measurement | **PARTIAL** | `MobileDrawingsSheet.tsx:95–113` — all 13 PDF tools present (`Long/Short position`, `Forecast`, `Projection`, `Bar pattern`, `Ghost feed`, `Sector`, `Anchored VWAP`, `Fixed/Anchored VP`, `Price/Date/Price&Date range`) | Verify honest handling when volume is tick-volume/unavailable (Deriv/Forex); `Position` risk/reward inputs + ghost feed non-live labeling need audit in Phase C. |
| **Ref 07** | Geometric shapes | **WORKING** | `MobileDrawingsSheet.tsx:115–136` — all 16 tools (`Brush`, `Highlighter`, `Arrow marker`, `Arrow`, `Arrow up/down`, `Rect`, `Rotated rect`, `Path`, `Circle`, `Ellipse`, `Polyline`, `Triangle`, `Arc`, `Curve`, `Double curve`) | Touch handle ergonomics & undo-last-point for multi-point tools need Phase C verification. |
| **Ref 08** | Annotations | **PARTIAL** | `MobileDrawingsSheet.tsx:138–156` — 13 tools (`Text`, `Anchored text`, `Note`, `Anchored note`, `Price note`, `Pin`, `Table`, `Callout`, `Comment`, `Price label`, `Signpost`, `Flag`, `Emoji`) | **Missing from PDF Ref 08:** `Image` attachment, `Post`, and `Idea` publishing annotations. |
| **Ref 09** | Analysis Hub | **PARTIAL** | `AnalysisHubSheet.tsx` (Layouts, Chart settings, Save PNG, Paper Broker CTA, Indicators, Compare, Alerts, Bar Replay, Chart type, Object Tree, View toggles, Go to date, Symbol details, Technicals, Pine Editor, Screener, Heatmap, Export CSV, Historical data, Save Idea) | **Missing/different:** `New / Save / Open` workspace buttons, `Indicator templates` card, `Financials` & `Forecast` (disabled w/ reason if unsupported), `Publish idea` distinct from journal `Save Idea`, explicit live/demo/paper indicator on Broker CTA. Also lists unsupported chart types (`renko`, `kagi`, `volume_footprint`, `session_vp`, `tpo`) without disabling/marking them! |
| **Ref 10** | Indicators, metrics & strategies catalogue | **PARTIAL** | `IndicatorsModal.tsx` (`Favorites`, `My scripts`, `Technicals` w/ sub-filters, `Templates`, search, config, favorite star) | **Missing:** `Fundamentals`, Community `Editors' picks / Top / Trending` sections, source/author/version metadata, separate Strategy badge/execution entry, worker-sandbox isolation indicator. |
| **Ref 11** | Indicator legend & visibility | **WORKING (Polish Needed)** | `ChartPane.tsx` (truncated rows, eye toggle, collapse chevron, `IndicatorSettingsSheet`, legend action sheet) | Long legend names + expanded mobile `PineTablesOverlay` can overlap on `390px` (`VIS-1`). Reorder via legend menu works; drag-reorder absent. |
| **Ref 12** | BOS/CHoCH & shaded overlays | **WORKING (Polish Needed)** | Phase 1B `visualPolish.ts` + `PineTablesOverlay.tsx` + protected `lwc/overlayRenderer.ts` | Inline labels over candle wicks (`VIS-3`) and `Weak High` ceiling clipping (`VIS-5`) remain minor polish items. |

### 4.2 Desktop Parity Addendum (Pages 20–22)

| Desktop Requirement | Target | Current Reality | Status |
| --- | --- | --- | --- |
| Full-width **docked** top toolbar | `44–52px` high, stable, no clipped labels | Floating glass pill overlaying chart (`54px` tall, `pt-2.5` + `h-11`); labels hidden below `1800px` | **BROKEN / PARTIAL** |
| **Docked** left drawing rail | `42–48px` wide, `18–20px` icons, `32–40px` hits | Floating glass pill (`44px`, `left: 10px`) overlaying chart; **bleeds over open bottom drawer (`606px` vs `500px`)**; shrinks to `27px` hits at `h ≤ 760px` | **BROKEN** |
| Resizable, collapsible right sidebar | `300–360px` open, persists width & tab | Fixed `290px` + `40px` rail (`330px`), **NOT resizable**, **no width persistence**, **stays forced open on `768px` & `1024px`**, no Screeners tab in rail | **PARTIAL / BROKEN** |
| Resizable, collapsible bottom panel | `220–320px` open, drag-resize, restore height | Fixed `h-[300px]` (`BottomDrawer.tsx:490`), **NOT resizable**, missing `Replay Trading` tab and `Data` tab | **PARTIAL** |
| Desktop plot width | `≥65%` right open / `≥80%` closed | `72.4%` (`1440px`), `68.9%` (`1280px`), **`61.1%` (`1024px`) ❌**, **`48.2%` (`768px`) ❌** | **BROKEN** (<1280px) |
| Price/time axis text | `12–13px` tabular | Default **`11px`** (`storage.ts:49`), max option `13px` (`ChartSettingsModal.tsx:445`) | **PARTIAL** |
| Control hit targets | `32–40px` desktop / `44–48px` mobile | TopToolbar buttons **`22–26px`**, compact rail **`27px`**, ObjectTree row buttons **`16px`** | **BROKEN** |
| Scale controls | Bar spacing, price scale, auto-fit, reset, lock, offset, regular/%/indexed100/log, invert | Bottom-right hover pill (`ChartPane.tsx:1661–1790`) has Zoom±, Reset, VPVR, %, log, 100, inv, auto; **missing explicit price-scale lock button**, **hidden until hover by default**, mobile relies on A/L on tap | **PARTIAL** |
| Docked/floating Pine Editor | Float, dock, or move to bottom, state persists | Exists as modal + BottomDrawer tab; no float/dock toggle or persisted geometry | **PARTIAL** |
| Object Tree & Data Window | Sync selection, group, reorder, search, bulk | Object Tree Phase 1C is **strong** (search, shift/ctrl multi-select, group/ungroup, rename, drag-reorder, undo/redo, lock/hide/delete). **Gaps:** `16px` action icons; indicators lack rename/settings/reorder/group in tree. | **WORKING (Polish)** |
| Strategy Tester | Overview, summary, trade list, equity curve, properties | Exists inside `BottomDrawer.tsx` + Pine Editor (`scriptSubView: 'report'`). Needs Phase F audit of trade-list detail & worker isolation | **PARTIAL** |
| Multi-chart grid & sync | 1x1..4x2, independent symbols/TFs, explicit sync toggles | `1x1, 1x2, 2x1, 1+2, 3x1, 2x2, 2x3, 4x2` + symbol/interval/crosshair/time/drawings sync. **Gap:** `.stage-multi` adds dead `62px` top+left padding; no multi-tab/multi-monitor linking. | **PARTIAL** |

### 4.3 Broader TradingView Parity Requirements (Page 16)

| Feature | Status | Notes / Evidence |
| --- | --- | --- |
| Symbol search & discovery | **WORKING** | Disambiguates provider (`binance`, `bybit`, `deriv`, etc.); adds to watchlist. |
| Compare symbols | **WORKING** | Modal + compare series on canvas (`same`/`separate`/`percent` — verify percent normalization edge cases in Phase E). |
| Chart types & intervals | **PARTIAL** | `AnalysisHubSheet.tsx:69–82` lists unsupported types (`renko`, `kagi`, `volume_footprint`, `session_vp`, `tpo`) that `chartCapabilities.ts:21–26` explicitly says render as candles! Must disable/label honestly in Phase D. |
| Alerts | **PARTIAL** | Price/indicator/drawing alerts + trigger log + modal exist. **Caveat:** alerts run client-side while app is open (not durable server-side when closed); live alert lines render visually on replay panes (functionally isolated per Phase 1A). |
| Bar Replay | **WORKING** | Phase 1A verified strict replay/live price & account isolation (`replayPaperAccount` vs `paperAccount`). Cosmetic: pane pill still displays `Live` during replay; replay transport controls need Phase F desktop polish. |
| Pine Editor & Strategy Tester | **PARTIAL** | Works via `pinets@0.13.1` (**AGPL-3.0 risk!**). Main-thread execution / cancellation limits & missing `request.security`/array parity remain open (Phase 1C note + Phase F). |
| Persistence | **WORKING (Local)** | `localStorage` + `IndexedDB` debounced 700ms + export/import JSON workspace. No cloud sync / multi-device backend (optional future scope). |

---

## 5. Chart Settings & Drawing Capabilities Audit

### 5.1 Chart Settings (`ChartSettingsModal.tsx` + `storage.ts`)
- **Present & Working:** Symbol colors (body/border/wick/prevClose), Status line toggles, Scales side/invert/last price/countdown/high-low/indicator labels/plus button/**textSize `[8,10,11,12,13]`**, Canvas background/gradient/grid/crosshair/watermark/nav & pane button modes/top-bottom-right margins, Trading display toggles, Alert lines, Session breaks/tracker, Dark/Light/Default templates.
- **Missing / Weak:**
  1. Default `scales.textSize` is `11` (should default to **`12`** on desktop, keep `11–12` readable on mobile) and option `14` is absent.
  2. Default `statusLine.showOHLC`, `showChange`, `showVolume` are all `false` (users expect live OHLC/change readout like TradingView).
  3. No **price-scale lock** ratio setting or **bar spacing / zoom preset** control.
  4. No **per-scope persistence** (user default vs layout vs chart vs symbol).
  5. No **About / Third-Party Licences** entry point (required for Apache-2.0 `NOTICE.txt` compliance).

### 5.2 Drawing System & Object Tree (`ObjectTreePanel.tsx` + Phase 1C)
- **Already Strong:** 93+ drawing types metadata-driven via `drawingCapabilities.ts`, creation/selection/drag/resize/edit/duplicate/copy/paste/lock/hide/delete, Undo/Redo, Shift-click multi-select, `Ctrl/Cmd+A`, Escape deselect, `ChartContextMenu` (right-click & touch long-press), `ObjectTreePanel` hierarchical groups + drag-reorder + rename + search + bidirectional selection sync.
- **Remaining Gaps:**
  1. **Search aliases & descriptions:** `MobileDrawingsSheet.tsx:214` only matches `label` and `id` (no aliases like `"fib"`, `"rr"`, `"vpvr"`, `"smc"`, `"fvg"`).
  2. **Favorite star color:** amber instead of ApexChart cobalt (`Ref 04`).
  3. **ObjectTree row buttons:** `w-4 h-4` (`16px`) — too small for reliable desktop clicking and unusable on touch!
  4. **Indicators in Object Tree:** only eye/trash — missing settings, rename, reorder, and group/pane badges.
  5. **Destructive "Remove drawings" confirmation:** verify count/scope dialog before wiping all drawings.
  6. **Annotations gap:** `Image`, `Post`, and `Idea` drawing tools from Ref 08 are absent.
  7. **Canvas marquee box selection:** intentionally omitted in Phase 1C (conflicts with pan + `Shift+Drag` ruler in protected `pointerRouter.ts`).

---

## 6. Security, Licensing & Risk Notes

1. **CRITICAL — `pinets@0.13.1` (AGPL-3.0-only):** Network hosting/SaaS triggers AGPL-3.0 source-disclosure obligations unless commercially licensed from LuxAlgo or replaced by a clean-room MIT-inspired engine.
2. **HIGH — `lightweight-charts@5.2.1` (Apache-2.0 + NOTICE):** `attributionLogo: false` with no **Settings → About / Licences** page or synced `/third-party/lightweight-charts/NOTICE.txt`.
3. **MEDIUM — Market Data ToS / WS Stability:** `PAGE_ERRORS: ['WebSocket closed without opened.']` observed on load; verify graceful fallback/retry UI. Also review `dukascopy-node` / broker API redistribution rules before public deployment.
4. **MEDIUM — Pine Script Execution Safety:** Ensure untrusted/community scripts cannot freeze or access sensitive browser state on the main thread (Phase F worker isolation).
5. **LOW/MEDIUM — Missing `.git` History:** Without `.git` in the container, create verified file-checksum snapshots (ZIP/manifest) before each phase so rollbacks remain deterministic.

---

## 7. Phased Implementation Sequence (Phases B–F)

Zero production edits happen until **you approve** this audit and authorize **Phase B**.

| Phase | Scope | Dependencies | Risks | Exit Criteria |
| --- | --- | --- | --- | --- |
| **Phase B — Chart Sizing & Workspace Foundations** | 1) Convert floating desktop `TopToolbar` & `DrawingToolbar` into **docked** regions (`44–52px` top, `42–48px` left) removing overlay occlusion & `.stage-multi` dead padding.<br>2) Make `RightPanel` **drag-resizable** (`280–420px`, persisted) and **auto-collapse below `1100px`** (drawer overlay on tablet portrait `768px`!).<br>3) Make `BottomDrawer` **drag-resizable** (`160–420px`, persisted) and prevent rail bleed.<br>4) Increase initial responsive `barSpacing` via `savedView` / `syncTimeWindow` (without touching protected renderer!) so mobile `360–390px` renders readable candles (~50–65 visible bars instead of 120!).<br>5) Default `scales.textSize: 12`, add `14px` option, enable default `statusLine` OHLC/change readout.<br>6) Fix `TopToolbar` hit targets (`≥32px` desktop), remove `apple.css` `27px` shrink, fix mobile `FloatingFavoritesBar` default overlap & investigate `ratioX = 1.0` DPR=2 behavior. | Approval of Phase A audit | Must not break `useChromeAutoHide`, multi-chart resize observers, or drawing pointer offsets. | Before/after Chromium screenshots at `1440×900`, `1280×800`, `1024×768`, `768×1024`, `390×844`, `360×800` (light & dark); plot width `≥65%` open / `≥80%` closed on desktop; zero rail/drawer overlap; 14/14 SHA-256 unchanged. |
| **Phase C — Drawing System & Object Tree** | Unified metadata registry w/ search aliases & descriptions; cobalt favorite stars; enlarged `ObjectTreePanel` hit targets (`28–32px` desktop / `40px+` mobile); indicator settings/rename/reorder in Object Tree; confirmation w/ count on "Remove drawings"; honest volume-tool/ghost-feed labels; optional `Image` annotation (local IndexedDB). | Phase B layout stable | Avoid touching protected `lwc/drawingController.ts` or `pointerRouter.ts`. | Full drawing lifecycle & Object Tree tests pass on mouse + touch; 14/14 SHA-256 unchanged. |
| **Phase D — Toolbars, Menus & Chart Settings** | Reorganize `TopToolbar` (predictable primary group + clean overflow menu on narrow widths); disable/label unsupported chart types honestly (`chartCapabilities.ts`); complete `AnalysisHubSheet` cards (New/Save/Open, Indicator Templates, disabled Financials/Forecast w/ reason); add **About / Third-Party Licences** page (`NOTICE.txt` sync); add price-scale lock & per-scope settings persistence; polish Replay badge (`Replay` instead of `Live`). | Phase B & C | Keep mobile bottom action bar + `AnalysisHubSheet` ergonomic at `360×800`. | Every enabled control launches a working flow; zero inert/misleading buttons; 14/14 SHA-256 unchanged. |
| **Phase E — Indicators, Overlays & Multi-Chart** | Expand `IndicatorsModal` metadata (source/author/strategy badges, honest section framing); fix mobile expanded `PineTablesOverlay` vs legend overlap (`VIS-1`); improve selected-position pill contrast (`VIS-4`); verify Compare percent-mode normalization; polish multi-chart grid headers & sync indicators. | Phase B & D | Avoid altering indicator math or Phase 1B visual regressions. | Multi-chart mixed symbol/TF/replay matrix verified in Chromium; 14/14 SHA-256 unchanged. |
| **Phase F — Platform Parity & Release Hardening** | Replay transport UX & optional per-context alert line filtering; Pine Editor dock/float + worker execution/timeout guardrails; Strategy Tester report polish; Watchlist rename/duplicate/import/export; fix `WebSocket closed without opened.` unhandled error; final regression suite + all 10 required audit/verification reports. | Phases B–E | Owner decision required on `pinets` AGPL-3.0 vs commercial/replacement and `attributionLogo`/NOTICE. | All tests & multi-viewport/theme screenshots verified; remaining risks documented honestly; 14/14 SHA-256 unchanged. |

---

## 8. Approval Request

**Phase A is complete with zero production code changes.** Please confirm whether you approve this audit and would like me to proceed with **Phase B — Chart Sizing & Workspace Foundations** (including before/after browser screenshots across all 6 viewports in light & dark themes, keeping all 14 protected renderer files untouched).
