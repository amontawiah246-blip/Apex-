# ApexChart — Phase 1A Test Report

**Branch:** `phase1a/replay-paper-integrity`  
**Commit:** `7a075999445aa4547b43faf1d791b6f06f859fc33a665684db801d9f71e073fc`

---

## 1. Static Checks & Production Builds

| Check | Result | Details |
|---|---|---|
| TypeScript (`npm --prefix apex run lint` / `tsc --noEmit`) | **PASS** | Exit 0, zero errors after aligning `poc/paper-replay.test.mts` fixtures with exact `PaperAccountState`, `ChartSlotConfig`, and `Bar` types. |
| Vite client build (`--outDir /tmp/apex-p1a-dist`) | **PASS** | Exit 0 (`1667 modules transformed`, `index.html` 1.24 kB, CSS 71.89 kB, JS 513.67 kB). Built to `/tmp` and cleaned up so tracked files stayed untouched. |
| esbuild server bundle (`--outfile=/tmp/apex-p1a-server.js`) | **PASS** | Exit 0 (`83.3kb`). Built to `/tmp` and cleaned up. |

---

## 2. Automated TS/MTS Test Suites (24 Suites Executed)

**Summary:** **23 PASS**, **1 FAIL — pre-existing** (`poc/unit.test.ts`, exact same 2 `attributionLogo` assertions as Phase 0). **0 newly introduced failures.**

| Suite | Status | Notes |
|---|---|---|
| `poc/paper-replay.test.mts` (**NEW**) | **PASS (14/14)** | Full Phase 1A rules A–E + all 7 multi-chart isolation scenarios |
| `poc/binance-custom.test.ts` | PASS | |
| `poc/controller.test.ts` | PASS | |
| `poc/dukascopy.test.ts` | PASS | |
| `poc/history.test.ts` | PASS | |
| `poc/history_ai.test.ts` | PASS | |
| `poc/historystore.test.ts` | PASS | |
| `poc/overlay.test.ts` | PASS | |
| `poc/replay.test.ts` | PASS | Existing replay utility suite intact |
| `poc/watchlist-order.test.ts` | PASS | |
| `poc/youtube.test.ts` | PASS | |
| `poc/backtest.test.mts` | PASS | |
| `poc/broker.test.mts` | PASS | |
| `poc/bybit.test.mts` | PASS | |
| `poc/capital.test.mts` | PASS | |
| `poc/dukascopy2h.test.mts` | PASS | |
| `poc/library.test.mts` | PASS | |
| `poc/mt5.test.mts` | PASS | |
| `poc/pine.test.mts` | PASS | |
| `poc/savedview.test.mts` | PASS | |
| `poc/stored_feed.test.mts` | PASS | |
| `poc/tradfi.test.mts` | PASS | |
| `poc/inputs-e2e.mts` | PASS | |
| `poc/unit.test.ts` | **FAIL — pre-existing** | Exact 2 known baseline failures: `LICENSE: attributionLogo is enabled` and `LICENSE: attributionLogo is never disabled anywhere` (not suppressed or modified). |

### Phase 1A New Suite Breakdown (`poc/paper-replay.test.mts` — 14/14 PASS)
- `A1` Exact bar close `<= cutoffTime`, future bars ignored.
- `A2` Intrabar 1m sub-bars strictly `<= cutoffTime`, future sub-bars ignored.
- `A3` Safe rejection for missing cutoff, empty bars, pre-history cutoff, `0`/`NaN` close.
- `A4` Replay market order fills strictly from `replayPrice`, ignores live bid/ask, `latestPrices`, and decoy `limitPrice`.
- `A5` Replay market order rejects safely when no valid `replayPrice` exists even if live prices exist.
- `A6` Replay manual close ignores live `latestPrices` and rejects when no valid replay mark exists.
- `B1/C1` Account routing, marks, unrealized P/L, equity, and `resolveOwningAccount` stay isolated.
- `D1` 1 replay slot + 1 live slot on same symbol stay isolated across live ticks and replay steps.
- `D2` 2 replay charts on same symbol at different timestamps do not cross-trigger SL/TP or borrow sibling marks when one stops.
- `D3/D4` Multiple live + 1 replay and toggling active slot live ↔ replay return accurate view state.
- `D5` Changing sibling symbol/tf leaves replaying slot intact; changing replaying slot clears only its own session.
- `D6` Initial seek anchors without retroactive fills; forward steps yield newly completed bars chronologically.
- `D7` Pruning hidden replay slot on layout shrink preserves active replay slot.
- `E1` Full execution lifecycle: invalid qty/price rejection, limit/stop/stop_limit create & fill, conservative SL-before-TP, SL/TP edit guards, cancel pending, isolated reset, isolated fee/slippage settings.

---

## 3. Real Chromium Browser Verification (Phase 1A App — 14/14 PASS)

Executed against the live ApexChart Vite app in headless Chromium (`Playwright 1.66.1`, `1440×900`) with deterministic mocked Binance REST (`data-api.binance.vision`, `api.binance.com`, `fapi.binance.com`) and mocked `window.WebSocket`:
- Bars `0..159`: historical regime `30,000`–`34,770`
- Bars `160..199`: live regime `90,000`–`93,900`
- Live WS surge injected mid-session: `98,500.00`

| ID | Check | Status |
|---|---|---|
| B1a | Initial Quick BUY shows deterministic live close (`93,900.00`) | **PASS** |
| B1b | Hovering historical candle leaves Quick BUY pinned to latest effective bar (`93,900.00`) | **PASS** |
| B2a | Both panes in `2x1` layout load `BTCUSDT` (`93,900.00`) | **PASS** |
| B2b | Starting Replay shows `ReplayController` and flips `BottomDrawer` to `Replay Paper` | **PASS** |
| B2c | Picking historical bar activates Slot 1 Replay cutoff | **PASS** |
| B2d | Live WS surge to `98,500` updates live Slot 2 ONLY; Slot 1 Replay stays `< 40,000` | **PASS** |
| B2e | Replay Market Buy fills at historical replay price (`33,546.71`), NOT live `98,500` | **PASS** |
| B2f | Stepping Slot 1 Replay 3x advances Replay price (`33,540` → `33,630`) and leaves live Slot 2 at `98,500` | **PASS** |
| B2g | Switching to live Slot 2 flips to `Paper Trading`, hides `ReplayController`, live balance untouched (`$100,000.00`) | **PASS** |
| B2h | Live Market Buy on Slot 2 fills at `98,519.70`, completely isolated from Slot 1 Replay | **PASS** |
| B3a | Two simultaneous replay charts on `BTCUSDT` stay active independently (`33,630.00` vs `33,390.00`) | **PASS** |
| B3b | Stopping Replay on Slot 1 leaves Slot 2 Replay active independently | **PASS** |
| B4 | Shrinking `2x1` → `1x1` while hidden Slot 2 replays causes zero errors and keeps Slot 1 live | **PASS** |
| B5 | Zero uncaught page errors and zero console errors | **PASS** |

*Note:* During the initial Chromium run, `B5` caught a real `Maximum update depth exceeded` infinite loop caused by inline `onBarsLoaded` / `onSubBarsLoaded` callbacks re-firing `ChartPane`'s effect when `replayDataVersion` bumped. Fixing with `useCallback(..., [])` + equality guards resolved it cleanly; the re-run passed `14/14` with zero console/page errors.

Screenshots saved under `/apex-audit/phase1a-screenshots/`:
- `01-2x1-live.png`
- `02-slot1-replay-vs-slot2-live.png`
- `03-both-positions-isolated.png`
- `04-dual-replay.png`
- `05-after-layout-shrink.png`

---

## 4. Independent Investigation of Pre-Existing Browser Harness Failures

No protected renderer code (`lwc/*`) and no existing harness tests (`poc/run_browser_tests.py`) were modified.

### `B1`, `A4`, `T1 ×7` (9 pre-existing failures)
- Confirmed root cause: `eng.studies` returns real Lightweight Charts `series.data()` which omits leading `null` warmup entries (`ema1`: 481 points, `rsi1`: 486 points on 500 bars) while the legacy harness asserts full 500/501 bar array length.

### `D3` (1 pre-existing failure — newly investigated in Phase 1A)
Measured directly in Chromium against `/poc/lwc-harness.html` (`pxPerBar = 6.558139534884049`, dragging `x=400 → 460`, `dx = +60px`):

| `mouse.move` steps | Step size | `barDelta` | Estimated pixels moved |
|---|---|---|---|
| `1` | `60 px` | `0.0000` | `0 px` |
| `5` | `12 px` | `5.4894` | `36 px` |
| `10` (matches `run_browser_tests.py`) | `6 px` | `7.3191` | **`48 px`** |
| `20` | `3 px` | `7.7766` | `51 px` |
| `60` | `1 px` | `8.2340` | `54 px` |

**Root Cause:** Lightweight Charts' built-in mouse pan handler consumes the initial drag-activation threshold (~6 px) before translating the visible range. With `steps=10` (6 px per step), 2 steps (12 px) are consumed activating the drag, leaving exactly `48 px` (`12 px` short of `60 px ±4`). This is expected library gesture-threshold behavior, not a drawing coordinate misalignment bug.
