# ApexChart — Gemini Handover Professional Visual Quality Audit

**Audit Date:** 2026-12-19  
**Prepared By:** Primary Implementation & Testing Agent  
**Reference Notice (Important Limitation):** The handover prompt refers to *"supplied TradingView and ApexChart screenshots"*, **but zero image/screenshot attachments were present in the handover prompt or anywhere inside `/apex/`** (verified via recursive search for `*.png`, `*.jpg`, `*.jpeg`, `*.webp`). Every visual finding below is therefore derived directly from **forensic inspection of the actual Canvas2D rendering code, CSS tokens, and React overlay components**, compared against known TradingView visual conventions. Once screenshots are supplied or Playwright/Chromium captures are enabled, this audit should be cross-checked pixel-by-pixel against them.

**Protection Boundary:** All visual improvements identified below live in `overlayRenderer.ts`, `drawingRenderer.ts`, `drawingDefaults.ts`, `pineTsAdapter.ts`, `ChartPane.tsx`, `DrawingEditor.tsx`, `ChartHud.tsx`, and CSS/modal components. **Zero changes to Lightweight Charts candle rendering are required.**

---

## 1. Root Cause Matrix: Why ApexChart Looks Less Professional Than TradingView

| Visual Area | Exact Symptom | Root Cause in Code | Severity |
|---|---|---|---|
| **Trade Position Drawings (Long/Short R:R)** | Profit box looks **royal blue**, stop box looks **muddy grey**, pills disappear when unselected, pills clip off top/bottom and collide on tight stops | `drawingDefaults.ts:5–6` (`POSITION_PROFIT_COLOR = '#1848CC4F'`, `POSITION_STOP_COLOR = '#4A4A4A4A'`); `drawingRenderer.ts:1582` (`opaque()` ignores `rgba()`), `:1606–1607, :1648` (double translucent fill stacking), `:1666` (`if (!selected) return;`), `:1669` (`riskPercent ?? 25`), `:1704–1723` (no vertical clamping or pill de-overlap) | **CRITICAL** |
| **Live Trading Lines & Alerts** | Inconsistent Long (`#2962FF`) / Short (`#F59E0B`) colors vs TP (`#089981`) / SL (`#F23645`); badges stack on top of each other and cover live candles and VPVR | `drawingRenderer.ts:1810–1868` (`renderTradingLines`) — drawn as right-aligned pane pills (`paneWidth - tw - 12`) with zero collision avoidance, no price-axis integration, no close/reverse controls, and alert labels drop condition text (`Alert <price>`) | **HIGH** |
| **Pine / SMC Labels (`label.new`, `BOS`, `CHoCH`, `EQH`, `EQL`)** | Sharp boxy rectangles, raw `'11px sans-serif'`, ignored `size` / `textalign` / `style`, zero collision offset causing piles of overlapping text | `overlayRenderer.ts:269–281` (`drawPineDrawings`) uses raw `ctx.fillRect(x - w/2, ...)` with no rounded corners, no pointer tail, no `style_label_center`/`left`/`right`, no `size` scale; `pineTsAdapter.ts:174–177` drops `size`, `textalign`, `tooltip`, `yloc` | **CRITICAL** |
| **Order Blocks, Supply/Demand & FVG (`box.new` + `rect`)** | Default manual rectangle is bright purple (`#9C27B0`, alpha `0.18`); Pine boxes ignore border dash/style, text alignment, text size, wrapping, and clipping; manual zone text defaults to **italic** and clips outside edges | `drawingDefaults.ts:84` (`rect: tinted('#9C27B0', 0.18)`); `overlayRenderer.ts:237–254` (centers all text at `x1+w/2, y1+h/2`, ignores `border_style`, `text_halign`, `text_valign`, `text_size`, `text_wrap`); `pineTsAdapter.ts:188–192` drops those fields; `drawingRenderer.ts:1538` defaults `italic` ON; `:1549–1550` only clamps left edge | **CRITICAL** |
| **Typography & Readability** | Mixed fonts across adjacent elements on the same chart (`DM Sans`, `JetBrains Mono`, `Plus Jakarta Sans`, raw `sans-serif`), dark-mode fallback text `'#D1D4DC'` leaks into light mode | `overlayRenderer.ts:71, 250, 269, 369, 386` vs `drawingRenderer.ts:339, 390, 824, 1506, 1686, 1774, 1808`; `index.html:16` loads all 3 webfonts properly, so the issue is inconsistent canvas font tokens and missing light-mode fallback (`isDark ? '#D1D4DC' : '#131722'`) | **HIGH** |
| **Indicator Information Legend Panels** | Opaque `bg-surface` pills stack vertically over candles in top-left; active Pine scripts show only 3 dots + name (no live numeric values!) | `ChartPane.tsx:517–521, 601, 732–735` use solid `bg-surface` rather than transparent-until-hover labels; `:722–770` never displays last plot value for Pine scripts | **HIGH** |
| **Floating Drawing Toolbar (`DrawingEditor`)** | Collides directly with `TopToolbar` on desktop single-chart layout; overflows horizontally off 375–390px phone screens; opens mobile bottom sheet even on desktop | `DrawingEditor.tsx:569` uses `top-2` (ignores `var(--chrome-top)`); `:572` lacks `max-w-[calc(100%-8px)] overflow-x-auto`; `:705–717` always portals a bottom sheet | **HIGH** |
| **Placement Banner (`ChartHud`)** | Collides with `TopToolbar` AND renders **white text on near-transparent light grey** in light mode | `ChartHud.tsx:149` uses `top-2` (ignores `--chrome-top`); `:154` combines `bg-fill` (`rgba(118,118,128,0.1)` in light mode) with `text-white` | **HIGH** |
| **Fibonacci / Gann / H-Line / H/L Labels** | Adjacent level labels collide vertically; H/L labels have no right-edge clamping or pill backdrop; Fibonacci lacks right-alignment and axis tags | `drawingRenderer.ts:490–507` (always `leftX + 4`, no collision check); `overlayRenderer.ts:173` (`Math.max(2, x - 20)` clips past `paneWidth`) | **MEDIUM** |
| **Pine Tables (`table.new`)** | Raw sharp rectangles, zero rounded corners, ignores padding/mobile viewport scaling, collides with legend/ApexChart logo | `overlayRenderer.ts:363–397` (`drawPineTable`) | **MEDIUM** |
| **Volume Profile (VPVR) Color Coupling** | Ignores user's bull/bear chart colors; collides with right-aligned trading line badges | `overlayRenderer.ts:98–99` hardcodes `rgba(8,153,129,0.28)` / `rgba(242,54,69,0.28)` instead of `scene.bull` / `scene.bear` | **MEDIUM** |
| **Plotshape / Plotchar Markers** | Every shape/char renders as the exact same solid triangle; ignores `text`, `size`, and shape type (`circle`, `cross`, `diamond`, `flag`, `square`) | `overlayRenderer.ts:156–157` | **MEDIUM** |
| **Selection & Editing Feedback** | No hover highlight cursor/glow on unselected drawings before clicking; handle size is good on touch (`8px`) vs mouse (`6px`), but no midpoint/resize tooltip preview | `drawingPrimitive.ts:75`, `drawingHandles.ts`, `LightweightChartCanvas.tsx:693` | **MEDIUM** |

---

## 2. Deep-Dive Findings by Visual Dimension

### 2.1 Label Alignment, Positioning & Overlap Prevention
- **No unified label layout engine exists** anywhere in `overlayRenderer.ts` or `drawingRenderer.ts`.
- In Smart Money Concepts (SMC) scripts that emit dozens of `BOS`, `CHoCH`, `MSS`, `EQH`, `EQL`, `IDM`, `OB`, and `FVG` labels across visible bars:
  - Labels draw at exact `(x, y)` with zero bounding-box collision registry.
  - `label.new` only differentiates `label_up` vs everything else (`overlayRenderer.ts:273: const up = t.style?.includes('label_up');`), placing `label_down`, `label_center`, `label_left`, `label_right`, and `style_none` all at `y - 13`.
  - Labels off-canvas are NOT culled before `ctx.measureText()`.
- `High/Low` visible-range labels (`overlayRenderer.ts:173`) clamp `left` to `2px`, never clamp `right` to `paneWidth - textWidth - 2`, and have no subtle pill contrast against candles.
- `paintShapeText` for `rect` (`drawingRenderer.ts:1549–1550`) clamps `left` to `0`, leaves `right` unclamped, and draws without `ctx.clip()`, so zone titles bleed outside narrow zones or vanish off the right edge.

### 2.2 Typography & Contrast
- **Four mismatched font declarations** appear in the chart canvas:
  1. `"Plus Jakarta Sans"` — watermark (`overlayRenderer.ts:71`)
  2. `"DM Sans"` — `bars_pattern`, `anchored_vwap`, `arrow_marker`, `pin`, `paintNote`, `paintShapeText`, `paintPosition` (`drawingRenderer.ts`)
  3. `"JetBrains Mono"` — `info_line`, `hline`, `hray`, `fib_*`, `gann_*`, `projection`, `sector`, `fixed_vp`, `table`, `tag`, `paintPattern`, `renderRulerOverlay`, `renderTradingLines`, `H/L` labels
  4. Raw `'11px sans-serif'` — **all** Pine `box.new`, `label.new`, and `table.new` text (`overlayRenderer.ts:250, 269, 369, 386`)
- **Hardcoded dark-mode text fallback:** `overlayRenderer.ts:250, 279, 386` fall back to `#D1D4DC` even in **light mode**, producing near-invisible light grey text on white backgrounds when a script omits `textcolor`.
- **Default italic text:** `drawingRenderer.ts:1505` and `:1538` force `italic` whenever `d.style.italic !== false`, making clean institutional zone labels (`Demand`, `1H OB`, `Liquidity`) look dated and harder to scan.
- **Pine `text_size` ignored:** `tiny`, `small`, `normal`, `large`, `huge` are respected in `drawPineTable` (`overlayRenderer.ts:364`) but completely ignored in `label.new` and `box.new`!

### 2.3 Order-Block & Supply/Demand Zone Styling
- Manual zones (`rect` tool) start as bright purple `#9C27B0` at `0.18` opacity (`drawingDefaults.ts:84`) — harsh compared to neutral slate/teal/rose institutional zones.
- Missing optional **50% Equilibrium / Mean Threshold midline** toggle (dashed hairline) inside rectangles.
- Pine `box.new` (`overlayRenderer.ts:237–254`):
  - Ignores `border_style` (`dashed`/`dotted`).
  - Forces centered text (`textAlign: 'center'`, `textBaseline: 'middle'`) even when an SMC script sets `text_halign = text.align_right` or `text_valign = text.align_top` to keep candle bodies readable!
  - Draws unclipped text even when the box is 15px wide and text is 80px wide.
  - Because `pineTsAdapter.ts:188–192` drops `border_style`, `text_halign`, `text_valign`, `text_size`, and `text_wrap`, even well-authored TradingView SMC scripts lose their clean formatting inside ApexChart.

### 2.4 Trade-Position Drawings (Long / Short R:R) & Bullish/Bearish Consistency
- **Inconsistent Semantic Palette:**
  - Candles / Ruler / VPVR / Indicator badges / Position dialog buttons: **Emerald `#089981` (bull/long)** and **Coral `#F23645` (bear/short)**
  - `POSITION_PROFIT_COLOR` / `POSITION_STOP_COLOR` (`drawingDefaults.ts:5–6`): **Blue `#1848CC4F`** and **Grey `#4A4A4A4A`**
  - `renderTradingLines` (`drawingRenderer.ts:1843`): **Blue `#2962FF` (long)** and **Amber `#F59E0B` (short)**, while TP is `#089981` and SL is `#F23645`
- **Trade Position Box Defects (`drawingRenderer.ts:1586–1724`):**
  1. `if (!selected) return;` hides R:R ratio and P&L completely whenever you deselect the box.
  2. Default `riskPercent ?? 25` (`line 1669`) prints alarming unrealistic sizing numbers on fresh boxes.
  3. Double-filled exit region (`zone(tp.y, profit)` + `zone(exitY, winning ? profit : stop)`) creates muddy uneven alpha blocks.
  4. `opaque(color)` (`line 1582`) only handles 8-digit hex (`#RRGGBBAA`), not `rgba(...)`.
  5. Pills lack vertical pane clamping and collide with each other on tight SL/TP ratios or short positions (`entry.y + gap` overlaps `tp.y + gap`).
  6. Entry-bar wick stop/TP hits are skipped (`for (let i = touchedAt + 1; ...)`).
- **Interactive Trade Dialog (`PositionTradeDialog.tsx:110`):** Uses raw `window.prompt()` twice to edit SL/TP of an open linked position instead of inline numeric inputs.

### 2.5 Drawing Transparency & Visual Layering
- `overlayRenderer.ts:132–223` paints foreground layers in this fixed order:
  1. Compares
  2. Pine fills → Pine candles → Pine lines/boxes/labels → Pine linefills/polylines/tables → Pine plots → Pine markers
  3. H/L labels
  4. Trading lines (positions, orders, alerts)
  5. User drawings (sorted by `z`)
  6. Active draft / ruler / zoom box
- **Issue:** Pine `tables` (`drawPineShapes` at line 141) paint **under** user drawings, trading lines, and Pine plots (`line 143`) — so plotted lines and alert badges cut straight through dashboard tables!
- **Issue:** Pine `labels` (`line 140`) paint **under** Pine `plots` (`line 143`), so EMA/VWAP curves cut through `BOS`/`CHoCH` text labels.
- **Issue:** `drawBackground` (`VPVR`, `bgColors`) works well behind candles, though `sessionBreaks` lacks configurable label dates on the bottom.

### 2.6 Floating Toolbar Positioning & Mobile Chart Usability
- **`DrawingEditor.tsx:569`:** Uses `top-2` (`8px`) without `var(--chrome-top, 0px)`. On desktop single-chart mode (`--chrome-top: 58px`), the selected drawing toolbar renders directly on top of the floating `TopToolbar`!
- **`DrawingEditor.tsx:572`:** Single horizontal `whitespace-nowrap` row with no `max-w-[calc(100%-8px)] overflow-x-auto`. On 375–390px mobile viewports, tools with 8–10 action buttons overflow off both edges.
- **`ChartHud.tsx:149, 154`:** Placement banner also uses `top-2` instead of `--chrome-top`, AND applies `text-white` over `bg-fill` (low-contrast light grey in light mode).
- **`ChartPane.tsx:1085, 1135`:** Hardcodes right offsets (`86px`, `76px`) for the jump-to-latest and nav buttons instead of reading actual price-axis width (can overlap wide multi-decimal prices or leave excessive gap on narrow prices).
- **Mobile bottom stacking:** `LightweightChartCanvas.tsx:1207` places the ApexChart mark at `bottom: 32px` inside the chart container, which works well alongside `MobileNavBar` and docked symbol/timeframe pills — **but** Pine `table.new` positioned at `bottom_left` (`margin: 8px`) directly collides with the ApexChart mark!

### 2.7 Object Selection & Editing Feedback
- **Good foundations:** Touch handle radius enlarges automatically (`8px` touch vs `6px` mouse, `LightweightChartCanvas.tsx:693`), axis focus bands highlight the selected drawing's price/time span (`drawingPrimitive.ts:90–117`), and double-tap on Long/Short boxes opens `PositionTradeDialog`.
- **Missing polish:**
  - Zero hover cursor/glow cue on desktop when hovering over a selectable line or zone edge prior to clicking.
  - Clicking an item in the Object Tree (`RightPanel.tsx:1128`) does NOT highlight or select it on the chart.
  - No `locked` badge indicator on selected locked drawings (looks inert if a user tries to drag it without checking the Object Tree).
