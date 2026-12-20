# ApexChart — Complete TradingView UI/UX Reconstruction Plan (Phase A)

**Date:** 2026-12-20  
**Scope:** Phase A read-only architectural audit & full TradingView-style UI/UX reconstruction blueprint.  
**Production Code Modified:** **None** (`0` source files edited).  
**Primary Reference:** `APEXCHART_TRADINGVIEW_SCREENSHOT_FORENSIC_SPECIFICATION_e6f5f366.pdf` (22 pages: 12 mobile screenshots + R1–R12 docs + Desktop Parity Addendum).  
**Application Root:** `/apex/` (React 19 + Vite 8 + Tailwind v4 + `lightweight-charts@5.2.1`), served via root `/server.ts`.  
**Brand:** **ApexChart** — cobalt-blue (`#2962FF` / `#0071E3`) & crisp white (light) / TradingView-grade charcoal-slate (dark), original ApexChart logo & assets only.

---

## 1. Why a Full Reconstruction Is Required

The current ApexChart UI is built around an **iOS/Apple floating-glass aesthetic** (`apex/src/ui/apple.css`, `apex/src/ui/theme.css`):
- Floating rounded glass pills (`TopToolbar`, `DrawingToolbar`, `MobileNavBar`) **sit on top of the chart canvas** (`--chrome-top: 58px; --chrome-left: 62px;`).
- Multi-chart layouts waste `62px` top + `62px` left padding (`.stage-multi`).
- `RightPanel` is fixed `330px` (`290px` + `40px` rail), non-resizable, and **forced open down to `600px`** (crushing plot width to `61.1%` at `1024px` and **`48.2%` at `768px`**).
- `BottomDrawer` is fixed `300px` tall and spans the full viewport width while the floating `DrawingToolbar` (`606px` tall) **bleeds directly over it**.
- Modals (`ChartSettingsModal`, `IndicatorsModal`, `AnalysisHubSheet`, `MobileViews`) use rounded-28px iOS sheets with colored square `ui-tile` icons instead of flat, high-density TradingView desktop dialogs and compact mobile sheets.
- Buttons shrink to **`22–26px` tall** in `TopToolbar` and **`27px`** in the left rail on shorter laptops (`h ≤ 760px`).
- `DEFAULT_VISIBLE_BARS = 120` in the protected renderer produces **2.4–2.7px wide candles** on 360–390px phones when no saved view exists.

**Goal of this reconstruction:** Replace the *entire shell, chrome, navigation, toolbar placement, panel geometry, modal structure, visual language, and mobile/tablet layouts* with TradingView's recognizable workspace architecture—while **preserving 100% of ApexChart's working engines and the 14 protected renderer files**.

---

## 2. Protected Engine & Core Systems (MUST Remain Untouched)

Verified byte-for-byte against Phase 0 baseline in Phase A (`sha256sum`):

| Layer | Protected Files / Modules | Policy |
| --- | --- | --- |
| **Chart Renderer (14 files)** | `apex/src/components/chart/LightweightChartCanvas.tsx` + all 13 files in `apex/src/components/chart/lwc/*` | **DO NOT MODIFY** (unless a blocking gap is proven, explicitly justified, and approved first). |
| **Market Data Feeds** | `apex/src/services/*` (Binance, Bybit, Deriv, Dukascopy, broker APIs), `apex/server/*` | Preserve completely. |
| **Replay & Paper-Trading Engines** | Phase 1A isolation logic (`replayPaperAccount` vs `paperAccount`, slot-scoped pricing/positions/SL/TP/orders, `replaySessions`) | Preserve completely; re-wire into new workspace panels without altering behavior. |
| **Indicators & Drawing Core** | `apex/src/engine/*`, `drawingGeometry.ts`, `drawingHandles.ts`, `drawingLevels.ts`, `drawingRenderer.ts`, `drawingDefaults.ts`, `drawingOps.ts` | Preserve calculations, coordinate transforms, and undo/redo semantics. |
| **Pine Script & Backtesting** | `pinets` adapter, Strategy Tester runner, backtest metrics | Preserve completely *(note AGPL-3.0 licensing gate in Section 8)*. |
| **Persistence** | `apex/src/utils/storage.ts`, `indexedDb.ts`, `apex.chartView.v1`, workspace export/import | Preserve backward-compatible loading of existing saved workspaces & drawings! Add new layout fields safely with defaults. |

---

## 3. Target Workspace Architecture (TradingView Grid Model)

### 3.1 Desktop (`≥ 1024px` — CSS Grid, Zero Floating Occlusion)

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ TOP TOOLBAR (44px, docked, full-width, border-b)                             │
│ [Apex Logo/Menu] [🔍 Symbol] [+] | [1m 5m 15m 1h 4h D ▾] | [Candles ▾] |     │
│ [fx Indicators] [⊞ Templates] | [⏰ Alerts] [⏪ Replay] | [↶ ↷] |            │
│ [Layout ▾] [☁ Save ▾] | [🔍] [⚙] [⛶] [📷] [☀/☾] [Export/Trade]              │
├────┬────────────────────────────────────────────────────────────┬──────┬─────┤
│ L  │ CENTRAL CHART WORKSPACE (flex-1, zero overlay chrome)      │ R    │ R   │
│ E  │ ┌────────────────────────────────────────────────────────┐ │ I    │ A   │
│ F  │ │ Flat OHLC Status Line: BTCUSDT · 15m · Binance • O H L C│ │ G    │ I   │
│ T  │ │ Collapsible Indicator Legend (inline eye/gear/x)        │ │ H    │ L   │
│    │ │                                                        │ │ T    │     │
│ R  │ │         LightweightChartCanvas (UNTOUCHED)             │ │      │ 44px│
│ A  │ │         + Right Price Scale + Sub-panes                │ │ P    │     │
│ I  │ │         + ReplayController bar (when active)           │ │ A    │ Watch│
│ L  │ ├────────────────────────────────────────────────────────┤ │ N    │ Alert│
│    │ │ DATE-RANGE BAR (30px): 1D 5D 1M 3M 6M YTD 1Y ALL 📅   │ │ E    │ Tree│
│48px│ │                        HH:MM:SS TZ  |  % log auto lock │ │ L    │ Data│
│    │ ├══════════════════ DRAG RESIZE HANDLE ══════════════════┤ │      │ Book│
│    │ │ BOTTOM PANEL (34px collapsed | 180–480px open)         │ │320px │ Scrn│
│    │ │ [Trading Panel] [Strategy Tester] [Pine Editor]        │ │(280- │ Idea│
│    │ │ [Screener] [Heatmap] [Replay Trading]     [⤢] [⌄]      │ │440px)│     │
└────┴────────────────────────────────────────────────────────────┴──────┴─────┘
```

- **CSS Grid guarantees zero collision:**
  - `TopToolbar` owns row 1 across `100%` width (`44px`).
  - `LeftRail` owns column 1 (`48px`), bounded strictly between `TopToolbar` and viewport bottom — **never overlaps `BottomPanel`**.
  - `Central Column` (`1fr`, `min-w-0`) contains: Chart Stage (`1fr`) → `DateRangeBar` (`30px`) → Resize Handle (`4px`) → `BottomPanel` (`34px` collapsed / persisted `180–480px` open).
  - `RightPanel` (`0px` collapsed / persisted `280–440px` open, **drag-resizable**) sits inside its own column with a `4px` left resize handle.
  - `RightRail` (`44px`) owns the far-right edge.
- **Unobstructed plot width:**
  - `1920×1080`: `1508px` (**78.5%** w/ RightPanel open) / `1828px` (**95.2%** closed)
  - `1440×900`: `1028px` (**71.4%** open) / `1348px` (**93.6%** closed) — exceeds `≥65% / ≥80%` target!
  - `1280×800`: `868px` (**67.8%** open) / `1188px` (**92.8%** closed) — exceeds `≥65% / ≥80%` target!
  - `1024×768`: Auto-collapses `RightPanel` by default (opens cleanly as a docked or slide-over panel on click), giving **`932px` (`91.0%`!)** chart width!
  - `768×1024`: Compact `44px` LeftRail + `44px` RightRail, RightPanel slides over cleanly when opened, giving **`680px` (`88.5%`!)** chart width instead of the broken `370px` (`48.2%`)!

### 3.2 Design System Tokens (Replacing Apple Glass in `theme.css`)

| Token | Light Theme (TradingView-Crisp + Apex Cobalt) | Dark Theme (TradingView Slate + Apex Cobalt) |
| --- | --- | --- |
| `--tv-bg` (panel surface) | `#FFFFFF` | `#131722` |
| `--tv-pane-bg` (chart canvas) | `#FFFFFF` | `#131722` |
| `--tv-toolbar-bg` | `#FFFFFF` | `#131722` |
| `--tv-divider` (1px crisp hairlines) | `#E0E3EB` | `#2A2E39` |
| `--tv-hover` | `#F0F3FA` | `#2A2E39` |
| `--tv-active-bg` | `#E3ECFF` | `rgba(41, 98, 255, 0.22)` |
| `--tv-text` | `#131722` | `#D1D4DC` |
| `--tv-text-muted` | `#6A6D78` | `#787B86` |
| `--tv-accent` (ApexChart Cobalt) | `#2962FF` | `#2962FF` |
| `--tv-accent-hover` | `#1E53E5` | `#4075FF` |
| `--tv-bull` / `--tv-bear` | `#089981` / `#F23645` | `#089981` / `#F23645` |
| Border radius | Sharp `4px` buttons, `6px` menus, `8px` dialogs (NO `28px` capsules!) | Same |
| Shadows | Flat panels w/ `1px` borders; subtle crisp shadow on popovers/modals only | Same |
| Typography | Inter/SF UI + tabular monospace (`font-variant-numeric: tabular-nums`); **scale text default `12px`** (options `10, 11, 12, 13, 14px`) | Same |
| Hit targets | Desktop toolbar/rail **`34–38px`** (min `32px`); Mobile **`44–48px`** | Same |

---

## 4. Complete Component-by-Component Mapping (Remove / Replace / Reposition / Redesign / Preserve)

### 4.1 Shell & Layout (`apex/src/components/layout/` + `apex/src/ui/`)

| Existing File | Action | Target Role in Reconstruction |
| --- | --- | --- |
| `src/ui/apple.css` | **REMOVE / REPLACE** | Replace Apple frosted-glass pill rules, `--chrome-top: 58px`, `--chrome-left: 62px`, `.stage-multi` `62px` padding, and `@media (max-height: 760px)` `27px` button shrink with crisp flat TradingView layout CSS (`src/ui/workspace.css`). |
| `src/ui/theme.css` | **REDESIGN** | Swap iOS tokens (`#f2f2f7` / `#1c1c1e`, `20–28px` radii, heavy card shadows) to crisp TradingView `#FFFFFF`/`#131722` + `#E0E3EB`/`#2A2E39` + ApexChart cobalt `#2962FF` tokens. Remove iOS inset-list/glass overrides that break flat desktop density. |
| `src/ui/chromeAutoHide.ts` | **REMOVE FROM DESKTOP** | TradingView desktop toolbars stay docked & rock-solid (never slide off screen when hovering the chart). Keep optional toggle only for mobile full-screen focus mode if desired. |
| `src/App.tsx` | **REDESIGN SHELL** | Replace floating absolute-positioned chrome layout with the 2D CSS Grid TradingView shell (Top row, Left rail, Central chart+footer+bottom-panel column, Right resizable panel, Right rail). Add persisted panel state (`rightWidth`, `rightCollapsed`, `rightTab`, `bottomHeight`, `bottomOpen`, `bottomTab`, `pineFloating`, `toolbarOverflow`). Seed responsive initial `barSpacing` via `savedView` / `syncTimeWindow` when absent so candles are immediately readable on `360/390/430/768/1024/1440/1920px`. |
| `src/components/layout/TopToolbar.tsx` | **REWRITE / REDESIGN** | Full-width docked `44px` single-row TradingView toolbar (`border-b`), `34–36px` hit targets, crisp vertical `1px` dividers, exact TradingView grouping + responsive overflow menu (`•••`) so zero items clip or hide invisibly at `1024–1440px`. Add **ApexChart Account/Workspace menu** (New/Save/Open/Export/Import/Licences/Theme) on the left, **Compare `+`** next to Symbol, **Templates**, **Fullscreen**, **Quick Search**. |
| `src/components/layout/DrawingToolbar.tsx` | **REWRITE / REDESIGN** | Docked full-height `48px` left vertical rail (`border-r`, scrollable only if viewport height < tool stack, **never shrinks below `32px`**). Exact TradingView tool family flyouts with hover/arrow affordance, search box inside flyouts, **cobalt** favorite stars, tooltips w/ keyboard shortcuts, and bottom Favorites Floating Bar toggle. |
| *(new)* `src/components/layout/DateRangeFooter.tsx` | **CREATE** | Docked `30px` bar directly beneath the chart canvas: `1D 5D 1M 3M 6M YTD 1Y ALL` range buttons (computing visible range / calling `goToTime` + `syncTimeWindow`), Go-to-date icon, live UTC/local clock + timezone selector, and always-visible `%` / `log` / `auto` / `lock` / `invert` scale toggles (moving them out of the hidden hover pill!). |
| `src/components/layout/MobileNavBar.tsx` | **REDESIGN** | Flat docked TradingView mobile bottom bar (`52px`, `border-t`, zero floating pill/margins): `Watchlist`, `Chart`, `Explore`, `Ideas`, `Menu` matching PDF Ref 01–02. |
| `src/components/layout/MobileDrawingsSheet.tsx` | **REDESIGN (POLISH)** | Align to PDF Refs 03–08: flat crisp sheet styling, **cobalt favorite stars** (instead of amber), **search aliases & descriptions** (`"fib"`, `"rr"`, `"vpvr"`, `"smc"`), count/scope confirmation modal on **Remove drawings**, disabled state on **Zoom Out** when at min zoom, honest badges on volume tools. |
| `src/components/layout/SymbolWheel.tsx`, `TimeframeWheel.tsx`, `WheelPopup.tsx` | **PRESERVE / RESTYLE** | Keep fast wheel pickers for mobile bottom bar (`BTCUSDT | 15m | Draw | fx | ••• | ↶ | ↷`), restyled cleanly to flat TradingView surfaces. |

### 4.2 Chart Workspace (`apex/src/components/chart/`)

| Existing File | Action | Target Role in Reconstruction |
| --- | --- | --- |
| `LightweightChartCanvas.tsx` + `lwc/*` (14 files) | **PROTECTED — UNTOUCHED** | Core chart renderer. |
| `ChartPane.tsx` | **REDESIGN OVERLAY CHROME** | Remove `--chrome-top` / `--chrome-left` offsets (now `0px`!). Render crisp **flat TradingView top-left status line** (symbol title, TF, exchange, live/replay status dot — fixing `Live` → `Replay` badge clarity!), default-ON OHLC & Change readout (`O H L C  +Δ (+%)`), collapsible inline indicator legend with hover actions (`eye`, `settings`, `•••`, `remove`). Keep `BUY/SELL` quick-trade buttons styled like TradingView's crisp top-left blue/red quote buttons. Clean up multi-chart active pane border (`1px` cobalt accent) + per-pane maximize button! |
| `ReplayController.tsx` | **REPOSITION & RESTYLE** | Convert floating rounded pill into a crisp TradingView **docked/anchored replay bar** sitting cleanly above `DateRangeFooter` (`✂ Select bar`, `Play/Pause`, `Step`, `Speed`, `1m/TF`, `Jump to real-time`, `Settings`, `Exit`) with explicit `REPLAY` badge & Replay Paper equity readout. |
| `FloatingFavoritesBar.tsx` & `FloatingTimeframeBar.tsx` | **RESTYLE & FIX DEFAULTS** | Crisp sharp-cornered draggable strips; **off by default on narrow mobile screens (`<600px`)** or anchored cleanly above the bottom action bar (no longer overlapping Volume bars at `y: 582`!). |
| `ChartContextMenu.tsx`, `DrawingEditor.tsx`, `DrawingSettingsDialog.tsx`, `PositionTradeDialog.tsx`, `ColorPanel.tsx`, `TemplateNameDialog.tsx`, `PineTablesOverlay.tsx` | **RESTYLE & POLISH** | Align colors, borders, spacing, typography (`4–8px` radii, flat surfaces, crisp separators) to TradingView dialog look while keeping all Phase 1C interactions. Fix `VIS-1` (mobile expanded Pine table vs legend overlap) and `VIS-4` (position pill contrast). |

### 4.3 Right & Bottom Panels (`apex/src/components/panels/`)

| Existing File | Action | Target Role in Reconstruction |
| --- | --- | --- |
| `RightPanel.tsx` | **REWRITE / REDESIGN** | Split into crisp **docked `RightRail` (`44px`)** + **drag-resizable `RightPanel` (`280–440px`, default `320px`, persisted)**. Auto-collapses below `1024px` (`tablet` opens as overlay drawer). Watchlist tab adopts TradingView's **split Watchlist (top) + Symbol Details / 24h Range / Technicals Gauge (bottom, resizable)**. Add Watchlist actions: rename/duplicate/delete list, import/export CSV/TXT, section headers, stale/disconnected quote state. Rail tabs: `Watchlist`, `Alerts`, `Object Tree`, `Data Window`, `Order Book`, `Screeners` (quick shortcut), `Journal/Ideas`, bottom `About/Licences`. |
| `ObjectTreePanel.tsx` | **REDESIGN (POLISH)** | Keep full Phase 1C functionality (hierarchy, groups, drag-reorder, rename, search, shift/ctrl multi-select, undo/redo sync). **Upgrade row hit targets from `16px` (`w-4 h-4`) to `26–28px` desktop / `40px` touch**, add indicator **settings / rename / reorder** actions, and clearly separate **Indicators** vs **Drawings & Groups** with TradingView icons. |
| `BottomDrawer.tsx` | **REWRITE / REDESIGN** | Dock strictly inside the **Central Column** beneath `DateRangeFooter` (never full-viewport-wide under left rail or right panel). **Add top drag-resize handle (`180–480px`, persisted)**, **Maximize/Restore** button, and **TradingView tab order**: `Trading Panel` (Paper Trading / Replay Paper with unmistakable account badge + Order Ticket + Positions/Orders/History tabs), `Strategy Tester` (integrated report surface with Overview / Summary / Trades / Equity / Properties), `Pine Editor` (embedded quick editor + button to **float/detach**!), `Screener`, `Heatmap`, and `Replay Trading` (shown during replay). |

### 4.4 Modals & Mobile Views (`apex/src/components/modals/`, `apex/src/components/views/`)

| Existing File | Action | Target Role in Reconstruction |
| --- | --- | --- |
| `ChartSettingsModal.tsx` | **REWRITE LAYOUT** | Replace iOS drill-down sheet (`ui-tile` colored icons) with **TradingView desktop 2-column modal**: left sidebar (`Symbol`, `Status line`, `Scales and lines`, `Canvas`, `Trading`, `Alerts`, `Events`), crisp right form pane, bottom `Template ▾` + `Cancel` / cobalt `OK`. **Defaults:** `scales.textSize: 12` (add `14px` option), `statusLine.showOHLC/showChange: true`, add **Price-Scale Lock** & **About / Third-Party Licences (`NOTICE.txt`)** section. Mobile keeps clean scrollable sections. |
| `IndicatorsModal.tsx` | **REWRITE LAYOUT** | TradingView desktop 2-column dialog (`Indicators, metrics & strategies`): left sidebar `PERSONAL (Favorites, My scripts)` · `BUILT-IN (Technicals, Fundamentals [honest empty/info if N/A], Templates)` · `COMMUNITY (honest status label)`. Flat searchable rows with author/type badges (`Indicator` vs `Strategy`), cobalt favorite star, single-click add vs gear config. Mobile mirrors PDF Ref 10 full-screen catalogue cleanly! |
| `AnalysisHubSheet.tsx` | **REDESIGN (MOBILE + MENU)** | Flat TradingView Ref 09 layout: `Layouts | Manage | Settings`, `New | Save | Open`, full-width cobalt-outlined `Trade with Paper Broker (Live/Replay)`, `TOOLS`, `INFO` (disable `Financials`/`Forecast` with clear tooltip reason), `MORE` (`Pine Editor`, `Screener`, `Heatmap`, `Export CSV`, `Historical Data`, `Save Idea`, `Licences`). **Disable/label unsupported chart types** per `chartCapabilities.ts` (`renko`, `kagi`, `volume_footprint`, `session_vp`, `tpo`). |
| `SymbolSearchModal.tsx` | **REDESIGN** | Flat TradingView symbol search dialog with category tabs (`All`, `Crypto`, `Forex`, `Indices`, `Commodities`, `Synthetics`), provider badge column, instant keyboard navigation (`↑↓ Enter Esc`). |
| `PineEditorSheet.tsx` & `StrategyTesterSheet.tsx` | **RESTYLE + DOCK/FLOAT** | Allow Pine Editor to **dock inside Bottom Panel OR float as resizable overlay** with persisted geometry/state. Keep all existing AI/backtest/compile/library wiring intact. |
| `AlertModal.tsx`, `SymbolDetailModal.tsx`, `HistoryDataSheet.tsx`, `MarketPickerPanel.tsx` | **RESTYLE** | Align to flat TradingView crisp borders, typography, and cobalt accent; zero iOS `28px` glass sheets on desktop. |
| `MobileViews.tsx` (`MobileWatchlistView`, `MobileMenuView`) & `JournalAndLibrary.tsx` | **REDESIGN** | Match PDF Ref 01 (`Watchlist` utility row, list switcher, `+ Add list`, flat hairline-separated rows, bold ticker + desc, tabular last price + abs/% change, left flag marker) and flat TradingView `Explore` / `Ideas` / `Menu` tabs. |

---

## 5. Responsive Breakpoint Plan

| Breakpoint | Target Viewports | Shell Mode | Key Guarantees |
| --- | --- | --- | --- |
| **Wide Desktop (`≥ 1280px`)** | `1440×900`, `1920×1080` | Full TradingView grid: Top (`44px`) + LeftRail (`48px`) + Central Chart + DateRange (`30px`) + Bottom (`34px` / resizable) + RightPanel (`320px` resizable) + RightRail (`44px`). | Zero floating pills over candles; plot width **`≥ 67–78%`** open, **`≥ 92%`** closed; `barSpacing` readable (~80–100 bars at `1440px`). |
| **Compact Desktop / Tablet Landscape (`1024px–1279px`)** | `1024×768` | Full docked shell, **RightPanel auto-collapsed on initial load** (opens as overlay/docked drawer on rail click). Secondary TopToolbar items move into overflow menu (`•••`) cleanly. | Plot width **`~91%`** default; zero clipped buttons; all hit targets `≥ 32px`. |
| **Tablet Portrait (`600px–1023px`)** | `768×1024` | Docked Top (`44px`) + LeftRail (`44px`) + Central Chart + DateRange (`30px`) + Bottom tab strip (`34px`) + RightRail (`44px`). RightPanel opens strictly as **slide-over drawer** (never squeezes chart to 48%!). | Plot width **`~88%`** default; touch-friendly `36–44px` controls. |
| **Mobile (`< 600px`)** | `390×844`, `430×932` *(+ `360×800` sanity check)* | Faithful PDF Refs 01–12 mobile workspace: full-bleed chart + compact symbol/price/OHLC header + collapsible legend + compact **flat** action bar (`Symbol | TF | Draw | fx | ••• | ↶ | ↷`) + flat `52px` 5-tab bottom nav (`Watchlist | Chart | Explore | Ideas | Menu`). Bottom sheets for Drawings, Analysis Hub, Indicators, Settings, Object Tree, Trading Panel. | Responsive initial `barSpacing` (~**50–60 visible bars** on `390px` → **`~5.5–6.5px`/bar** readable candles instead of `2.4–2.7px`!); zero floating bar overlap; `44px+` touch targets. |

---

## 6. How Readable Candles Are Fixed Without Touching the Protected Renderer

`LightweightChartCanvas.tsx` reads `savedView.ts` (`localStorage['apex.chartView.v1']`) **before** falling back to `DEFAULT_VISIBLE_BARS = 120`.  
In **Phase B**, we add a tiny pure utility (`apex/src/utils/initialChartView.ts`) that runs ONLY when no user `apex.chartView.v1` exists yet:
- Computes target bar count from viewport/plot width:
  - `plotW < 450px` (mobile): target `52` bars → `barSpacing ≈ plotW / 58` (**`~5.6px`/bar** at `390px`, **`~6.2px`/bar** at `430px`!)
  - `450px ≤ plotW < 850px` (tablet): target `75` bars → **`~8–10px`/bar**
  - `plotW ≥ 850px` (desktop): target `105–120` bars → **`~8–12px`/bar**
- Never overrides saved user zoom, replay position, or manual pan/zoom.
- Also default `scales.textSize: 12` (mobile `11–12px`, desktop `12px`) and `statusLine.showOHLC: true`, `showChange: true`.
- *Note to investigate in Phase B:* Headless Chromium reported `ratioX = 1.00` at `dpr = 2` on mobile; verify on live canvas DPR/resize events in Phase B and report honestly.

---

## 7. Phased Implementation Sequence (Phases B–F)

Zero production edits until you approve this plan!

| Phase | Scope | Key Deliverables | Risks & Safeguards |
| --- | --- | --- | --- |
| **Phase B — Core Workspace Reconstruction** | New TradingView CSS tokens (`theme.css` + `workspace.css`, replacing `apple.css` glass shell), 2D CSS Grid layout in `App.tsx`, new docked `TopToolbar` (`44px`), docked `DrawingToolbar` (`48px`), new `DateRangeFooter` (`30px`), docked resizable `RightPanel` + `RightRail` (`44px`), docked resizable `BottomPanel` frame (`34px`/drag-resize), flat `MobileNavBar`, responsive initial `barSpacing` helper, default `scales.textSize: 12` & `statusLine` OHLC. | Working desktop/tablet/mobile skeleton; before/after screenshots at `1440px`, `1920px`, `1024px`, `768px`, `390px`, `430px` (light & dark); zero protected-file edits. | Verify ResizeObserver triggers cleanly in LWC on panel drag-resize & multi-chart grid switch. |
| **Phase C — Chart Tools & Workspace Integration** | Redesign `ChartPane` flat status line + inline legend + `Replay` badge; reposition/restyle `ReplayController`, `FloatingFavoritesBar`, `FloatingTimeframeBar`, `ChartContextMenu`, `DrawingEditor`, `DrawingSettingsDialog`, `PositionTradeDialog`, `PineTablesOverlay` (`VIS-1`, `VIS-4`); redesign `MobileDrawingsSheet` (cobalt stars, search aliases, confirm remove, disabled zoom-out); upgrade `ObjectTreePanel` hit targets (`26–28px` / `40px`) + indicator actions; 2-column TradingView `ChartSettingsModal` (w/ `14px` option, scale lock, About/Licences `NOTICE.txt`) & `IndicatorsModal` + honest unsupported chart-type gating + `SymbolSearchModal`. | Full drawing/Object Tree/settings/indicator/multi-chart workflow inside the new shell; verified drag/edit/undo/redo & context menus. | Preserve all Phase 1C keyboard shortcuts, drawing IDs, undo stack, and coordinate accuracy. |
| **Phase D — Trading & Analysis Panels** | Complete TradingView-style `BottomPanel`: `Trading Panel` (Paper Trading / Replay Paper w/ explicit badge, clean horizontal order ticket + Positions/Orders/History tabs), `Strategy Tester` (integrated Overview/Summary/Trades/Equity/Properties), `Pine Editor` (docked OR floating resizable mode), `Screener`, `Heatmap`, `Replay Trading`. Complete `RightPanel` Watchlist split (list + Symbol Details/Technicals) + list management (rename/duplicate/delete/import/export) + Data Window + Order Book + Alerts. | Fully working trading/analysis workflows wired to existing engines (zero mock replacements). | Double-check Phase 1A replay/live account & price isolation inside redesigned `Trading Panel` and `PositionTradeDialog`. |
| **Phase E — Responsive Reconstruction** | Dedicated mobile polish matching PDF Refs 01–12 (`MobileWatchlistView`, flat `Chart` bottom bar, `AnalysisHubSheet` Ref 09, `Explore`/`Ideas`/`Menu`, `390px` & `430px` ergonomics, touch handles, safe-area insets) + tablet portrait/landscape (`768px`, `1024px`) slide-over panels & zero cramped controls. | Verified responsive usability across all 6 viewports in light & dark themes. | Verify no accidental clipping, horizontal overflow, or overlapping sheets/bars on `390×844` and `430×932` (and `360×800` sanity check). |
| **Phase F — Independent Verification & Reports** | Full Chromium browser verification across **`1440px`, `1920px`, `768px`, `1024px`, `390px`, `430px` × Light & Dark**; test workspace resize, symbol/TF, zoom/pan/reset, candle readability, drawing lifecycle, Object Tree sync, indicators/settings, multi-chart sync, replay isolation, paper order ownership, Pine & Strategy Tester, persistence, console errors (`WebSocket closed without opened.`), failed requests. Verify 14/14 protected SHA-256 hashes. Deliver final implementation report, files-changed list, test logs, screenshot gallery, known limitations, and TradingView PDF comparison. | Complete sign-off package with honest mock vs live labeling. | Document any unresolved licensing/network items honestly. |

---

## 8. Open Risks & Owner Decisions Needed

1. **Protected Renderer Strategy:** We expect **zero modifications** to all 14 protected renderer files. If any unforeseen issue arises during Phases B–F, we will pause and present the exact file, diff rationale, and regression risk before touching it.
2. **Licensing Gates (carried over from `APEXCHART_LICENSE_COMPLIANCE.md`):**
   - `pinets@0.13.1` is **AGPL-3.0-only** (commercial license or replacement needed before public SaaS hosting).
   - `lightweight-charts@5.2.1` requires Apache-2.0 `NOTICE` attribution (Phase C adds **Settings → About / Third-Party Licences** + runs `npm run notices:sync`).
3. **No `.git` History in Container:** Because container restore stripped `.git`, we will record SHA-256 checksum manifests before each phase so every change stays auditable.
4. **Live WS Disconnect Noise:** Headless Chromium recorded `PAGE_ERRORS: ['WebSocket closed without opened.']` on fresh load when external Binance WS closed; Phase F will inspect graceful error handling.
5. **Visual Scope Confirmation:** Confirm you approve removing the old iOS/Apple floating-glass aesthetic (`apple.css` glass pills, `28px` rounded sheets, `ui-tile` colored icons) and replacing it completely with the **flat, docked, crisp TradingView-style shell in ApexChart cobalt blue & white / dark slate** described above.

---

## 9. Next Step

Please review this Phase A Reconstruction Plan and confirm: **Approved to begin Phase B — Core Workspace Reconstruction.**
