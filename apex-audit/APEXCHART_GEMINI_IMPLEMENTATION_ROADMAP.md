# ApexChart — Gemini Handover Implementation Roadmap

**Prepared Date:** 2026-12-19  
**Status:** **PROPOSED PLAN ONLY — AWAITING USER APPROVAL (NO IMPLEMENTATION STARTED)**  
**Protected Core:** `LightweightChartCanvas.tsx` and `src/components/chart/lwc/*` (preserve TradingView Lightweight Charts 5.2.1 renderer, candles, scales, panning/pinch zoom, crosshair pipeline, and data feeds).

---

## Sequencing Principles

1. **Establish a green executable baseline first** before changing visual or behavioral code.
2. **Fix correctness, safety, and compliance blockers** before polishing aesthetics.
3. **Never touch `LightweightChartCanvas` candle rendering** — route all visual upgrades through `drawingDefaults.ts`, `drawingRenderer.ts`, `overlayRenderer.ts`, `pineTsAdapter.ts`, and React overlay/toolbar components.
4. **Ship small, independently verifiable phases** with explicit automated checks and real-browser pixel verification so the independent final auditing agent can verify every phase cleanly.

---

## Phase 0 — Executable Baseline & Source Control Setup (P0, Prerequisite)
**Goal:** Make tests, `tsc`, builds, and diff tracking real and reproducible.

- Initialize Git version control (if approved) and commit the unmodified handover snapshot as the baseline tag.
- Run `npm install` inside `/apex/` and resolve stale `bun.lock` (remove or regenerate).
- Verify baseline `npm run lint` (`tsc --noEmit`), `npm run build`, and every `npm run test:*` script.
- Set up Playwright + Pillow + Chromium in a test environment and run `poc/run_browser_tests.py` + `e2e_*.py` to capture **before** screenshots (desktop `1440×900` light/dark and mobile `390×844` light/dark).
- **Files touched:** Lockfile / tooling only; zero runtime behavior changes.
- **Exit Gate:** Real baseline logs and before-screenshots saved for comparison.

---

## Phase 1 — Compliance, Isolation & Safety Blockers (P0)
**Goal:** Close confirmed licensing, replay-isolation, and security defects without altering the chart renderer.

1. **Lightweight Charts Attribution Compliance (aligns with `poc/unit.test.ts`):**
   - Resolve the contradiction between `THIRD_PARTY_NOTICES.md:21` and `chartOptions.ts:51` / `LightweightChartCanvas.tsx:274` (`attributionLogo`). Either re-enable `attributionLogo: true` (recommended for clean compliance and passing the 2 failing `unit.test.ts` checks) or obtain explicit owner sign-off to keep it off *with* an accessible Settings → About / Licences page hosting the synced `NOTICE.txt` and `tradingview.com` link.
   - Run `npm run notices:sync` and add a user-reachable About/Licences modal linking `NOTICE.txt`.
2. **PineTS Licensing Decision (Owner Decision Gate):**
   - Document owner decision on `pinets@0.13.1` (AGPL-3.0 compliance vs LuxAlgo commercial license). Do NOT change the Pine engine without explicit approval.
3. **Bar Replay Paper-Trading Isolation (`src/App.tsx:1043–1188`):**
   - Pass active replay bar close price (`lastCompletedBar`) into `handlePlacePaperOrder` and `handleClosePosition` whenever `replay.active === true` instead of reading `bestQuotes` / `latestPrices`.
   - Guard multi-chart live ticks by `(provider, symbol)` replay lock so secondary slots showing the same symbol do not leak live fills into `replayPaperAccount` or trigger unintended alerts during replay.
   - Add unit tests proving replay fills and closes never read live quotes.
4. **Harden Legacy Pine Fallback (`src/engine/pineRun.ts`, `pineRuntime.ts`):**
   - Gate or deprecate `new Function(...)` execution (`pineRuntime.ts:328, 761`) behind an explicit non-default flag or safe AST interpreter (`pineInterpreter.ts`), ensuring untrusted/AI-generated scripts cannot execute arbitrary browser JS.
5. **Replace `window.prompt` / `window.confirm`:**
   - Inline SL/TP edit form in `PositionTradeDialog.tsx:110`; styled confirmation sheet in `ChartPane.tsx:760`.
- **Exit Gate:** `poc/unit.test.ts` passes 49/49; replay isolation tests pass; zero `window.prompt`/`window.confirm` calls in chart flows.

---

## Phase 2 — Chrome Positioning, Contrast & Legend Polish (P1)
**Goal:** Eliminate toolbar collisions, light-mode unreadable banners, and heavy opaque indicator legends.

- **`DrawingEditor.tsx:569–572`:**
  - Offset top position by `calc(var(--chrome-top, 0px) + 8px)` so it never overlaps `TopToolbar`.
  - Constrain mobile width (`max-w-[calc(100%-12px)] overflow-x-auto no-scrollbar`) so all buttons stay reachable on 375–390px viewports.
  - Render "More" menu as a compact pointer-anchored popover on desktop (`>=600px`) while keeping the bottom sheet on mobile.
- **`ChartHud.tsx:149–154`:**
  - Offset placement banner by `calc(var(--chrome-top, 0px) + 8px)`.
  - Fix light-mode contrast: replace `bg-fill text-white` with `bg-elevated/95 text-ink border border-line` (or dark pill `bg-[#1C1C1E]/92 text-white` consistently in both themes).
- **`ChartPane.tsx:504–525, 601, 722–770`:**
  - Change resting indicator legend rows from opaque `bg-surface` to subtle transparent backdrop (`hover:bg-surface/80`) matching TradingView so candlesticks remain visible behind the legend.
  - Display latest numeric values on active Pine script rows (not just 3 colored dots).
  - Read dynamic price-scale width (fallback safe) for bottom-right control positioning instead of hardcoded `76px`/`86px`.
- **Exit Gate:** Browser screenshots confirm zero overlap on `1440×900` and `390×844` in both light and dark modes.

---

## Phase 3 — Visual Rendering Upgrade for Zones, SMC Labels & Typography (P1)
**Goal:** Bring Canvas2D overlay quality (Pine SMC indicators, OB/SD/FVG zones, labels, tables, H/L markers) to TradingView polish — **entirely inside existing `ISeriesPrimitive` overlay files**.

1. **Unified Canvas Typography & Theme Fallbacks:**
   - Introduce a small shared helper (`overlayTypography.ts` or constants in `drawingRenderer.ts`) using consistent font families (`DM Sans` for UI labels, `JetBrains Mono` with tabular numerals for prices/ratios/metrics) and theme-aware fallbacks (`isDark ? '#D1D4DC' : '#131722'`).
   - Change `paintShapeText` default slant from `italic` to normal (`drawingRenderer.ts:1505, 1538`).
2. **Preserve Full Pine Drawing Style Metadata (`pineTsAdapter.ts:173–218`):**
   - Forward `size`, `textalign`, `tooltip`, `yloc` for `label.new`.
   - Forward `border_style`, `text_halign`, `text_valign`, `text_size`, `text_wrap` for `box.new`.
3. **Professional Pine Label, Box & Table Rendering (`overlayRenderer.ts:232–397`):**
   - Render rounded pill/speech-pointer shapes for `label_up` / `label_down` / `label_left` / `label_right` / `label_center`, honoring `size` (`tiny`..`huge`) and `textalign`.
   - Add a **per-frame label collision-avoidance pass** (vertical nudge / subtle clustering) so overlapping `BOS`/`CHoCH`/`EQH`/`OB` tags remain readable.
   - Add **box text clipping, alignment, wrapping, and dashed/dotted borders** in `box.new`.
   - Upgrade `drawPineTable` with rounded corners, hairline borders, responsive font scaling on narrow viewports, and safe bottom-left offset clearing the ApexChart mark.
   - Reorder overlay paint stack so **Pine labels and tables paint above Pine plots/lines** (preventing lines from slicing through text/dashboards).
   - Viewport-cull off-screen Pine boxes/labels before `measureText()`.
4. **Upgrade Manual Zones & Indicators:**
   - Change default `rect` tool (`drawingDefaults.ts:84`) to neutral institutional blue/slate or subtle teal with crisp opacity (`0.14`) and optional **50% equilibrium midline**.
   - Clamp `rect` and `H/L` labels to both `0` and `paneWidth`.
   - Support built-in `comp.fillBetween` rendering (BB, KC, Ichimoku clouds) via a lightweight overlay path without modifying candle series.
   - Sync VPVR colors (`overlayRenderer.ts:98–99`) with `chartSettings.bullBody` / `bearBody`.
   - Upgrade `plotshape` / `plotchar` marker rendering to honor `text`, `size`, and shape variants (`circle`, `diamond`, `cross`, `flag`, `square`).
- **Exit Gate:** Side-by-side SMC Pine script, manual OB/SD rectangle, Bollinger Bands, and VPVR captures show crisp alignment, readable contrast, and zero clipped/stacked labels in light and dark themes.

---

## Phase 4 — Trade-Position Overlays & Bull/Bear Color Consistency (P1)
**Goal:** Make Long/Short R:R drawings and live position/order/alert lines unmistakably clear and consistent.

- **Consistent Semantic Palette:**
  - Update `POSITION_PROFIT_COLOR` / `POSITION_STOP_COLOR` (`drawingDefaults.ts:5–6`) from blue/grey to translucent TradingView-style emerald (`#08998133` / `rgba(8,153,129,0.20)`) and coral (`#F2364533` / `rgba(242,54,69,0.20)`).
  - Align `renderTradingLines` (`drawingRenderer.ts:1843`) Long/Short entry colors with bull/bear semantics (or clear tinted accents distinct from amber alerts).
- **Fix `paintPosition` (`drawingRenderer.ts:1586–1724`):**
  - Default `riskPercent` to `1`% (instead of `25`%).
  - Fix `opaque()` (`line 1582`) to also strip alpha from `rgba(...)` strings.
  - Eliminate double-alpha zone stacking on exited trades (paint entered/active region vs remaining target/stop cleanly).
  - Check entry-bar SL/TP wick hits conservatively (currently skipped via `i = touchedAt + 1`).
  - Show compact summary badge (`R:R`) on hover/always-optional toggle, not exclusively when selected.
  - Clamp TP/SL/Entry pills vertically inside `[4, paneHeight - h - 4]` and resolve vertical collisions between tightly spaced Entry/TP/SL pills.
- **Fix `renderTradingLines` (`drawingRenderer.ts:1792–1871`):**
  - Add vertical collision spacing for adjacent position/order/alert badges.
  - Include alert condition/note preview in alert line tags.
  - Add clean interactive close/edit affordance (or route double-click on badge to `PositionTradeDialog`).
- **Exit Gate:** Long, Short, tight-stop, wide-target, pending, closed, and multi-alert charts render cleanly without pill overlap or edge clipping on desktop and mobile.

---

## Phase 5 — Object Tree, Context Menus & Keyboard Workflow (P2)
**Goal:** Complete workstation-grade object management and reduce friction.

- **Object Tree (`RightPanel.tsx:1066–1225`):**
  - Add active Pine Scripts section with visibility/settings/edit/remove actions.
  - Wire `onSelectDrawing` so clicking any drawing row selects (and optionally focuses) it on the chart.
  - Add indicator settings trigger and indicator z-reorder controls.
  - Add quick search/filter and locked-state visual cue on selected locked drawings.
- **Sub-Pane Pine Drawings:**
  - Extend `LightweightChartCanvas.tsx:1043–1045` to route sub-pane Pine plots/drawings/hlines accurately to their owning pane primitive.
- **Keyboard Shortcuts & Context Menu:**
  - Add desktop right-click chart context menu (Reset view, Add alert at price, Paste drawing, Object tree, Settings).
  - Add `Ctrl/Cmd+C`, `Ctrl/Cmd+V`, `Ctrl/Cmd+D` (clone) for selected drawings.
- **Exit Gate:** Full drawing lifecycle verified end-to-end (create → select via chart & Object Tree → edit → copy/paste → lock → hide → undo/redo → timeframe switch → reload persistence).

---

## Phase 6 — Reliability: Server-Side Webhooks, Worker Isolation & `App.tsx` Modularity (P2–P3)
**Goal:** Harden production reliability before final independent audit.

1. **Server-Side Alert Webhook Proxy (`server.ts`):**
   - Add `POST /api/alerts/webhook` with strict SSRF protection (block private/loopback/metadata IP ranges, enforce HTTPS or explicit allowlist, timeout, payload size cap, delivery status return).
   - Surface delivery status and failure log in the Alerts → Log tab (no silent `.catch(() => {})`).
   - Tighten global `express.json({ limit: '60mb' })` (`server.ts:55`) so the 60 MB limit applies ONLY to `/api/ai/chat`.
2. **Web Worker Offload for PineTS & Strategy Optimization:**
   - Move `runPine` and `runOptimization` off the main UI thread so heavy SMC indicators and multi-pass optimization cannot freeze chart panning or zooming, and true timeout termination (`worker.terminate()`) works.
3. **Incremental `App.tsx` Decomposition:**
   - Extract replay controller state, paper-trading account actions, alert evaluation, and undo/redo history into focused hooks (`useReplay`, `usePaperTrading`, `useAlerts`, `useWorkspaceHistory`) without changing behavior.
4. **Full Verification & Independent Audit Pack:**
   - Re-run `npm run lint`, `npm run build`, all `test:*` suites, `poc/run_browser_tests.py` (investigate historical `B1, A4, D3, P4, P13, C7, T1 x7, F3` failures), and all 7 `e2e_*.py` scripts.
   - Generate updated before/after screenshots and handover summary for the independent final auditing agent.

---

## Summary Priority Order

| Priority | Phase | Risk Reduced |
|---|---|---|
| **P0** | Phase 0 — Git, `npm install`, Real Baseline & Screenshots | Blind edits / unverified regressions |
| **P0** | Phase 1 — Attribution, Replay Isolation, Legacy `new Function`, Prompts | Legal, data integrity & security |
| **P1** | Phase 2 — Floating Toolbars, Light-Mode Banner Contrast, Transparent Legend | Daily usability & visual collisions |
| **P1** | Phase 3 — Pine/SMC Labels, OB/SD/FVG Zones, Typography, Tables, Band Fills | Core visual professionalism |
| **P1** | Phase 4 — Trade-Position Overlays, R:R Defaults, Bull/Bear Consistency | Trading clarity & visual trust |
| **P2** | Phase 5 — Object Tree, Context Menu, Copy/Paste, Sub-Pane Pine Routing | Workstation completeness |
| **P2–P3** | Phase 6 — Webhook Proxy, Worker Isolation, `App.tsx` Hooks, Full E2E Pack | Production scalability & maintainability |
