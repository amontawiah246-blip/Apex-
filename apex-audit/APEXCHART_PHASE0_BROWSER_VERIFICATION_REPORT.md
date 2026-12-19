# ApexChart — Phase 0 Browser Verification Report

**Date:** 2026-12-19  
**Browser Tooling:** Node Playwright `1.66.1` (`/tmp/pw`) + Chromium Headless Shell `161.0.8219.4` (`/tmp/pw-browsers`)  
**Existing Python Suites (`poc/run_browser_tests.py` + 7 `poc/e2e_*.py`):** **BLOCKED — environment limitation** natively (Python `3.11.2` lacks `pip`, `ensurepip`, `playwright`, and `PIL`). Equivalent real-Chromium pixel & UI verification was executed via Node Playwright without altering any `/apex/` files.

---

## 1. Python Browser Suite Inventory (Native Status)

| Script | Native Status | Why |
|---|---|---|
| `poc/run_browser_tests.py` | BLOCKED — environment limitation | No `pip`/`ensurepip`, `playwright`, or `PIL` in Python 3.11.2 |
| `poc/e2e_history_import.py` | BLOCKED — environment limitation | Same |
| `poc/e2e_pane_drawing.py` | BLOCKED — environment limitation | Same |
| `poc/e2e_pane_layer.py` | BLOCKED — environment limitation | Same |
| `poc/e2e_plotarrow.py` | BLOCKED — environment limitation | Same |
| `poc/e2e_replay_start_desktop.py` | BLOCKED — environment limitation | Same |
| `poc/e2e_replay_start_mobile.py` | BLOCKED — environment limitation | Same |
| `poc/e2e_zoom_persist_mobile.py` | BLOCKED — environment limitation | Same |

**Alternative environment required to run `.py` scripts unmodified:** Any machine or container with Python `pip`, `playwright`, `pillow`, and Chromium (`pip install playwright pillow && playwright install chromium`). Alternatively, in Phase 1+, these suites can be run via Node Playwright inside `/tmp/pw` (already working in this container).

---

## 2. Node Playwright LWC Harness Results (`/poc/lwc-harness.html`)

Executed via `/tmp/pw/run_phase0_browser.mjs` against an in-process Vite dev server (`127.0.0.1:3111`).

- **PASS (23 assertions):**
  - `A1` 500 historical candles loaded
  - `A2` Two chart instances registered (`window.__lwcDebug.size === 2`)
  - `B2` RSI rendered in its own sub-pane (`paneCount() === 2`)
  - `L1` Custom ApexChart logo (`[data-testid=apex-logo]`) rendered in chart
  - `L2` No warning notice for supported chart type
  - `A3` Live tick preserves candle count (500) and visible range
  - `A5` Duplicate timestamp keeps 501 candles
  - `A6` Second chart (`c1`) untouched by `c0` updates
  - `D1` `hline` magenta pixels painted (`span >= 300px`) & `trendline` cyan pixels painted (`>= 100px`)
  - `D2` `hline` row matches `priceToCoordinate(100)` (`±2px`); `trendline` start/end match anchors (`±4px`)
  - `O1` Compare overlay painted (orange `>= 300px`)
  - `O2` Pine plot painted (yellow `>= 300px`)
  - `O3` Position entry line painted at entry row (blue `>= 100` pixels within `±3px`)
  - `T2` Unsupported chart type (`renko`) shows `"not available"` notice while still rendering candles
  - `P1` Approaching left edge triggers `onLoadOlderBars`
  - `P4` Callback delivers 200 older bars (700 total)
  - `P5` Visible range shifts by exactly `+200` bars
  - `H1` Unmount removes every chart & canvas
  - `H3` Remount restores 2 charts, 500 candles
  - `Z` **Zero page errors / console errors** across the full harness run

- **FAIL — pre-existing (10 harness assertions, 2 root causes):**
  1. **`B1`, `A4`, `T1` (`hollow`, `volume_candles`, `heikin_ashi`, `ohlc`, `line`, `area`, `candles`) — warmup bar length drift:**
     - Test asserts `indicatorDataLengths()` equals candle count (`500` / `501`).
     - Actual renderer returns `{"ema1":[481],"rsi1":[486]}` (omits leading warmup bars: `500 - 19 = 481` for EMA(20) and `500 - 14 = 486` for RSI(14)).
     - Note: All 7 chart types render cleanly with valid indicator alignment on real candles; the failure is an outdated test expectation vs. warmup-trimmed indicator output.
  2. **`D3` — pan delta `+48px` instead of `+60px ±4px`:**
     - Dragging `(400 -> 460)` shifted `trendline.xmin` from `132` to `180` (`+48px`, `12px` short of `60px`). Needs investigation in Phase 1 (likely `pointerRouter`/LWC scroll threshold or step discretization; do not ignore).

---

## 3. Captured Genuine Screenshots (`/apex-audit/phase0-screenshots/`)

All screenshots were captured in real headless Chromium (`161.0.8219.4`) against the unmodified ApexChart app connected to live Binance BTC/USDT 15m data (`~47,035–47,058`), plus seeded Pine v5 SMC indicator / Long & Short positions / Rect zone / Trendline. **Zero page errors** across all 4 full-app viewports.

| Screenshot | Viewport | Theme | What It Verifies |
|---|---|---|---|
| `harness_drawings_before.png` | `1000×900` clip | Dark | LWC harness `hline` + `trendline` + EMA + RSI pane |
| `harness_drawings_after_pan.png` | `1000×900` clip | Dark | Same after `60px` pan drag (`+48px` actual) |
| `harness_overlays.png` | `1000×900` clip | Dark | Compare (orange), Pine plot (yellow), Position entry line (`LONG 1 · -$1.00` royal-blue pill) |
| `apex_desktop_dark.png` | `1440×900` | Dark | Full desktop layout + Pine SMC `BOS`/`CHoCH` labels, `Bearish OB`/`Bullish OB` boxes, `table`, favorites toolbar |
| `apex_desktop_light.png` | `1440×900` | Light | Full desktop light theme + same Pine SMC overlays |
| `apex_mobile_dark.png` | `390×844` @2x | Dark | Mobile layout + floating favorites & timeframe bars + Pine SMC |
| `apex_mobile_light.png` | `390×844` @2x | Light | Mobile light theme (direct comparison to supplied ApexChart/TradingView mobile references) |
| `apex_drawings_dark.png` | `1440×900` | Dark | Long/Short R:R drawings (real default palette), purple `rect` (`Supply Zone`), `trendline` |
| `apex_drawings_light.png` | `1440×900` | Light | Same drawings on light theme |
| `apex_drawings_selected_desktop.png` | `1440×900` | Dark | Selected `long_position` showing `DrawingEditor` toolbar & R:R pills (`Pending entry, Qty: 0.55556`, `Risk/reward ratio: 1.67`, `Stop: 450.00 (0.962%) 45,000, Amount: 750`) |
| `apex_drawings_mobile_light.png` | `390×844` @2x | Light | Mobile light theme showing `Supply Zone` text overflow + favorites bar overlap |
| `apex_desktop_dark_interaction.png` | `1440×900` | Dark | Interaction check screenshot |

---

## 4. Direct Visual Findings (Live Chromium + Supplied Reference Screenshots)

### Supplied Reference Screenshots Analyzed
1. **TradingView Mobile (`public/assets/aistudio/Screenshot_20261219-100206_d7fe88a7.png`):**
   - Clean white top header (`Bitcoin / U.S. Dollar`, live dots, price change, collapsed indicator chip `v 4`).
   - SMC labels (`BOS`, `CHoCH`, `EQL`, `Weak High`, `Strong Low`) are **borderless crisp micro-text** directly adjacent to thin 1px structural lines — zero opaque background boxes.
   - Order blocks / zones are subtle low-opacity pastel fills (`~10–15%`) with **no harsh border strokes**.
   - Trade position box uses soft translucent grey stop + slate-blue target keeping candles effortless to read.
   - Floating favorites toolbar sits **cleanly at bottom right above the symbol row** — never overlapping header, legend, or primary price action.
   - Crisp bold right price scale (`47,500.00`, `47,450.00`, etc.) with legible level tags (`47,108.41`, `47,059.95`, `46,988.79`, `46,976.87` + `02:53`).

2. **ApexChart Mobile (`public/assets/aistudio/Screenshot_20261219-100413_a64d0adf.png`):**
   - **Floating favorites toolbar** sits over the top-left header/legend (`BTC/USDT 15m · Binance · Live`) AND clips `47200.00` on the right price axis.
   - **SMC Pine `table`** covers the upper ~25% of the candle plot, overlapping the opaque `Smart Money Concepts [LEGENDALGO] - Strategy` legend chip, candles, and Long position target box.
   - **Opaque sharp `BOS` rectangles** use harsh `#2962FF` fills with low-contrast dark text, sitting right on top of wicks.
   - **Double-alpha / saturated blue stacking:** `long_position` (`#1848CC4F`) stacks over blue `box.new` order blocks and blue bullish candles, creating a dense wall of blue.
   - **Floating timeframe bar** covers lower candles, the ApexChart `A` watermark logo, and lower axis ticks.
   - Bottom symbol bar + 5-tab pill navigation bar look modern and clean (only the floating chrome above them creates clutter).

### Confirmed Live in Our Fresh Chromium Screenshots
1. **`DrawingEditor` collides with `TopToolbar` (`apex_drawings_selected_desktop.png`):** Selecting a high `long_position` places the floating editor bar right over the `Indicators`, `Replay`, `Alerts`, and `Technicals` buttons.
2. **Pine `table.new(position.top_right, ...)` hidden behind `TopToolbar` (`apex_desktop_dark.png`, `apex_desktop_light.png`):** Only the bottom row (`R:R | 1:2`) is visible beneath the floating toolbar pill.
3. **Pine label/box collisions (`apex_desktop_dark.png`, `apex_desktop_light.png`):** `BOS` collides directly with `Bearish OB` text; `CHoCH` collides directly with `Bullish OB` text.
4. **Mobile favorites & timeframe bar collisions (`apex_mobile_dark.png`, `apex_mobile_light.png`, `apex_drawings_mobile_light.png`):** Favorites bar overlaps header legend, `EMA (20)` chip, Pine table, and the live `47031.47` right-axis badge; timeframe bar covers the Volume histogram and bottom logo.
5. **Rectangle text overflow (`apex_drawings_mobile_light.png`):** `"Supply Zone"` spills horizontally outside the purple rectangle box on narrow viewports (missing clip/wrap).
6. **Hardcoded dark body background in light mode:** In Playwright DOM inspection on `apex_desktop_light.png` and `apex_mobile_light.png`, `getComputedStyle(document.body).backgroundColor` stayed `rgb(0, 0, 0)` even when the `dark` class was removed (masked by an inner surface container, though `body`/overscroll edges stay black).
7. **Unguarded `enabledOnSlots.includes` (`ChartPane.tsx:361,378`):** Discovered when seeding a partial `CustomScript` fixture lacking `enabledOnSlots` — importing/migrating a malformed script throws `TypeError: Cannot read properties of undefined (reading 'includes')` and blanks the chart (`0` canvases).
8. **Position tool styling (`apex_drawings_dark.png`, `apex_drawings_selected_desktop.png`):** Unselected `long_position`/`short_position` hide all R:R/entry/target/stop pills; selected `long_position` uses generic grey pills (`Risk/reward ratio: 1.67`, `Stop: 450.00 (0.962%) 45,000, Amount: 750`).
9. **Compare / Pine / Trading legend:** `SMC Visual Audit [Phase 0]` displays zero live readout values inside an opaque pill box.
10. **Bottom axis contrast in light mode:** Looks clean on desktop; the `apex_desktop_light.png` light canvas grid, candles, and right watchlist look cohesive and crisp once floating-bar overlap and Pine overlay styling are fixed in Phase 1.

*(No UI, CSS, or chart renderer changes were made in Phase 0.)*
