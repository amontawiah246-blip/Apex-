# ApexChart — Phase 1B Remaining Issues

- **Branch / Commit:** `phase1b/visual-engineering` (`623c738`)
- **Date:** 2026-12-19

---

## 1. Pre-Existing Issues (Unchanged — Outside Phase 1B Scope)

| ID | Area | Description | Status |
| --- | --- | --- | --- |
| `PRE-1` | `poc/unit.test.ts` | 2 pre-existing `LICENSE: attributionLogo` assertions fail (`attributionLogo is enabled`, `attributionLogo is never disabled anywhere`). All other 47 assertions pass. | Untouched (no licensing edits allowed in Phase 1B) |
| `PRE-2` | Browser harness (`B1`, `A4`, `T1 ×7`) | 9 pre-existing failures because `eng.studies` returns LWC `series.data()` omitting leading `null` warmup points. | Untouched |
| `PRE-3` | Browser harness (`D3`) | 1 pre-existing failure because Lightweight Charts consumes ~6px initial drag-activation threshold during pan (`dx=60` moves ~48px at `steps=10`). | Untouched (protected renderer) |

---

## 2. Minor Visual Observations / Polish Candidates for Future Phases

| ID | Area | Observation | Impact / Suggested Future Action |
| --- | --- | --- | --- |
| `VIS-1` | Mobile Pine table & legend (`390×844`) | When a Pine table is **expanded** on narrow 390px screens, its left edge can slightly overlap the right end of long indicator legend chips (`Smart Money Concepts [...]`). When collapsed (default on mobile), the `Table (1)` pill clears the `BTC/USDT` header cleanly (`y: 38`). | Low — optionally collapse/hide the legend automatically while the table is expanded on `<600px`, or render the expanded mobile table as a compact bottom drawer sheet. |
| `VIS-2` | Desktop selected position pill vs `PineTablesOverlay` | If a trader selects a Long/Short Position drawing whose Stop/Target pill sits directly beneath an expanded top-right Pine table (`desktop-tf-switched.png`), the table covers part of the pill until `Hide table` is clicked. | Low — trader can toggle `Hide table` in 1 click, or a future phase can make `PineTablesOverlay` draggable/dockable. |
| `VIS-3` | Inline structural label over candle wicks | When a Pine script places `CHoCH` / `BOS` vertically inside an active candle body/wick range (`45300`), the crisp inline text can share pixels with the wick/body (matching TradingView's raw anchor fidelity). | Very Low — could optionally apply a subtle 1–2px text halo via canvas shadow in a future non-protected overlay pass if desired; exact anchor coordinates should stay preserved. |
| `VIS-4` | Custom very-light user colors on selected Position pills | `paintPosition()` renders `#FFFFFF` pill text on default deep cobalt `#1D4ED8` / rose `#E11D48` (high contrast). If a user manually picks a very bright pastel custom `profitColor` or `stopColor`, selected pill text contrast could dip. | Very Low — can reuse `contrastRatio()` from `visualPolish.ts` to auto-switch pill text to `#0F172A` when background luminance > 0.45. |
| `VIS-5` | `Weak High` near top auto-scale ceiling | When a Pine script places a label above the highest high (`hi + 40`), Lightweight Charts' default auto-scale margin can clip the top few pixels of text near the pane edge. | Very Low — protected `lwc/chartOptions.ts` untouched; users can increase **Chart Settings → Canvas → Top margin %**. |
| `VIS-6` | Mobile floating bar default overlap with volume bars | On `390×844` phones with BOTH floating toolbars enabled (`showFavoritesFloatingBar` + `showFavoriteTimeframesBar`), default positions (`y: 582` / `y: 628`) sit cleanly below `Volume (20)` and above the time axis, crossing the volume bars themselves (transparent frosted glass keeps bars faintly visible). | Low — expected for floating on-chart toolbars; users can drag or dismiss either bar anytime. |
| `VIS-7` | Offline WebSocket spinner | In offline/mocked tests, closing the WebSocket triggers the existing `Reconnecting` badge and subtle loading spinner ring. | Cosmetic in offline tests only; disappears during live market connectivity. |

---

## 3. Readiness & Next Step

Phase 1B visual engineering is complete, committed on `phase1b/visual-engineering` (`623c738`), regression-tested (24/25 suites green; 0 new failures), visually verified across desktop/mobile × light/dark in real Chromium, and verified 14/14 byte-for-byte identical on protected renderer files.

**Stopped per instructions awaiting user approval before starting any next phase.**
