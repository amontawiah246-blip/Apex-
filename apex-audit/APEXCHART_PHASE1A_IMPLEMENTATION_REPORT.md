# ApexChart — Phase 1A Implementation Report
## Replay and Paper-Trading Integrity

**Branch:** `phase1a/replay-paper-integrity`  
**Phase 1A Commit:** `7a075999445aa4547b43faf1d791b6f06f859fc33a665684db801d9f71e073fc008a13b99a80ef4d`  
**Protected Baseline Tag:** `phase0-baseline` (`3a665684db801d9f71e073fc008a13b99a80ef4d`, commit `888011847c01125f5def71d392eeeea1be3790bc`) — **untouched**  
**Scope:** Trading-integrity repair only (no visual redesign, no unrelated features, no renderer modifications).

---

## 1. Summary of Root Causes Resolved

| # | Defect Found in Phase 0 Audit / Phase 1A Trace | Resolution |
|---|---|---|
| 1 | `App.tsx` replay step effect called `pushLatestPrice(key, lastBar.close)`, contaminating live `latestPrices`, live alerts, and live mark prices with historical replay candles. | Removed all `pushLatestPrice` calls from replay paths. Replay marks now live exclusively inside each slot's `SlotReplaySession.lastReplayMark` and owning position's `lastReplayPrice`. |
| 2 | Replay market orders filled from live `bestQuotes` / `latestPrices` (and fallback `limitPrice`), and replay manual closes executed at live `latestPrices`. | All replay fills and closes strictly resolve historical bar close at or before the slot's `cutoffTime` via `resolveReplayBarAndPrice` (supporting 1m intrabar sub-bars when enabled). Missing/invalid replay prices reject safely with a clear alert toast. |
| 3 | Single global `replay` state (`replay.active`, `replay.slotId`) prevented simultaneous multi-chart replays and routed live sibling slots into `replayPaperAccount` whenever any slot was replaying. | Replaced with per-slot `replaySessions: ReplaySessionMap`. Every slot resolves its own account (`replayPaperAccount` vs `paperAccount`) independently, and multiple replay slots can run simultaneously at different historical timestamps (even on the same symbol). |
| 4 | `BottomDrawer`, `PositionTradeDialog`, `MobileMenuView`, and `App.tsx` equity calculations read live `latestPrices` / `bestQuotes` while in replay mode. | Added explicit `activeMarketPriceOverride` and `markPriceForPosition` props across `BottomDrawer` and `MobileMenuView`; disabled `bestQuotes` while replaying; guarded `PositionTradeDialog` against non-positive prices and invalid SL/TP prompt inputs. |
| 5 | `ChartPane.tsx` Quick BUY/SELL buttons priced off `displayBar.close`, which switched to `hoverBar` when hovering historical candles. | Changed Quick BUY/SELL buttons to always use `latestEffectiveBar.close` (never `hoverBar`). |
| 6 | Initial replay start/seek had no `lastEvaluatedBarTime` anchor; `handleLiveBarTick` closed over stale global replay state. | Anchored `lastEvaluatedBarTime` on initial start/seek without firing retroactive fills; forward steps evaluate newly completed bars chronologically (`resolveNewlyCompletedReplayBars`). `handleLiveBarTick` reads `replaySessionsRef.current`. |
| 7 | `getReplayMarkForPosition` could fall through to a sibling replay slot's mark if the owning slot stopped replaying while another slot replayed the same symbol at a different timestamp. | Scoped positions (`pos.slotId` set) now resolve strictly from their owning slot's session or their own stored `lastReplayPrice`, never borrowing a sibling replay slot's timestamp. |
| 8 | Async `onBarsLoaded` / `onSubBarsLoaded` callbacks recreated inline in `App.tsx` caused a React `Maximum update depth exceeded` loop when `replayDataVersion` bumped during Chromium verification. | Memoized `handleSlotBarsLoaded` and `handleSlotSubBarsLoaded` with `useCallback(..., [])` plus equality guards so async bar/sub-bar loads refresh replay marks cleanly without re-render loops. |
| 9 | Unscoped closing/cancelling/SL-TP editing risked acting on the wrong account when switching between live and replay slots. | Added `resolveOwningAccount` and stamped `slotId` and `accountKey` onto created orders and positions; close, cancel, SL/TP edit, reset, and settings operations always target the owning account explicitly. |
| 10 | Shrinking layout (e.g., `2x1` → `1x1`) or changing a replaying slot's symbol/timeframe could leave orphaned timers/cutoffs active. | Added `pruneHiddenReplaySessions` on layout shrink and `clearReplaySessionIfSlotChanged` when a replaying slot's provider, symbol, or timeframe changes. |

---

## 2. Files Changed (8 Files Total)

### Added
- `src/engine/paperReplay.ts` — Pure, React-free replay session & paper-trading integrity engine (`SlotReplaySession`, `ReplaySessionMap`, `resolveReplayBarAndPrice`, `resolveNewlyCompletedReplayBars`, `getReplayMarkForPosition`, `getPositionMarkPrice`, `computeUnrealizedPnl`, `computeAccountEquity`, `stepPaperAccountOnBar`, `placePaperOrder`, `closePaperPosition`, `cancelPaperOrder`, `updatePaperPositionSLTP`, `resetPaperAccountState`, `updatePaperAccountSettingsState`, `pruneHiddenReplaySessions`, `clearReplaySessionIfSlotChanged`, `resolveOwningAccount`).
- `poc/paper-replay.test.mts` — 14 deterministic unit & multi-chart isolation tests covering rules A–E and all 7 multi-chart scenarios.

### Modified
- `src/types/trading.ts` — Added optional `slotId?: string`, `accountKey?: 'paperAccount' | 'replayPaperAccount'` to `PaperOrder` / `PaperPosition`, and `lastReplayPrice?: number` to `PaperPosition`.
- `src/App.tsx` — Replaced single global `replay` state with per-slot `replaySessions` (+ refs), removed inline duplicated `stepPaperAccountOnBar`, eliminated replay `pushLatestPrice`, guarded `subscribeBinanceDepth` off during replay, wired memoized `handleSlotBarsLoaded` / `handleSlotSubBarsLoaded` and `replayDataVersion`, fixed remaining mobile/hub replay props (`activeSlotIsReplay`, `toggleReplayForActiveSlot`), and routed all trading handlers through `src/engine/paperReplay.ts`.
- `src/components/chart/ChartPane.tsx` — Added `onSubBarsLoaded` callback and switched Quick BUY/SELL buttons from `displayBar.close` to `latestEffectiveBar.close`.
- `src/components/chart/PositionTradeDialog.tsx` — Blocked replay/market orders when `!(lastPrice > 0)`, used safe fallback for pending orders and P/L display, guarded SL/TP prompt input parsing.
- `src/components/panels/BottomDrawer.tsx` — Added `PaperPosition` import, `activeMarketPriceOverride`, and `markPriceForPosition`; suppressed live `latestPrices`/`bestQuotes` reads during replay mode.
- `src/components/views/MobileViews.tsx` — Added optional `accountLabel` and `markPriceForPosition` to `MobileMenuView` so mobile replay equity renders `"Replay Paper Equity"` using isolated replay marks.

**Untouched:** `package.json`, `package-lock.json`, `bun.lock`, `server.js`, all existing test suites, and all 14 protected renderer files.

---

## 3. Protected Renderer SHA-256 Verification

All 14 protected renderer files matched their Phase 0 baseline SHA-256 checksums byte-for-byte after Phase 1A completion:

| File | SHA-256 (Phase 0 & Post-Phase 1A — Match) |
|---|---|
| `src/components/chart/LightweightChartCanvas.tsx` | `9e529027a01e9d741b73411da65ae20ec0a96fd4a60f86061f984cd735d7746e` |
| `src/components/chart/lwc/ChartHud.tsx` | `7cc300e12fcc3a585b5e29434f62c9f76f84746748fa601e3497c001184a8908` |
| `src/components/chart/lwc/chartOptions.ts` | `bd71b3038e2443177d5329f63d847accc6a104186103eeee1ba8af45e2e4010d` |
| `src/components/chart/lwc/drawingController.ts` | `8d4127efa22791a17e67bae87442cac2179ae14937e62623d2c138bd9d021373` |
| `src/components/chart/lwc/drawingPrimitive.ts` | `a7872ea80eb6e32d575f02cfd54aafc3d60f881042779e41b7900bb4334801a1` |
| `src/components/chart/lwc/mainSeries.ts` | `cfa12237fe4c506b1cbbb4db26c91277e1603b8673a0c956a9ed717f1cda8e32` |
| `src/components/chart/lwc/overlayData.ts` | `e9d56f805de349a478e4b63e2c2e771ba9c8bb618659efb92cf88dbf6fb30ebe` |
| `src/components/chart/lwc/overlayRenderer.ts` | `06653fd9cb1ee5ce63ea6e1f4082153eb61291d7e3d8ce92179f2f4d00fffb4a` |
| `src/components/chart/lwc/pointerRouter.ts` | `508df76f83788e1de6c1e773cb55040382251b9df17c93ff5bec16e4b96c8b98` |
| `src/components/chart/lwc/savedView.ts` | `d1de655ac32ce14a66121c8e9478506e812279228de40f6d57a2425b9c28088d` |
| `src/components/chart/lwc/seriesFeeder.ts` | `8e433c901f1f4b72ef249c2c91a8cebc0523a7a1ec700602413962b7a56bc1e0` |
| `src/components/chart/lwc/straighten.ts` | `85b3a6fc32713f7df89e6ee4ca654a9c8c46696c826ed730facd834fd24b3aab` |
| `src/components/chart/lwc/timeAdapter.ts` | `ff6c4372f5bc8fae733c8fff0bf151885c2ffa355a5c7a813e9e10b4782d1620` |
| `src/components/chart/lwc/timeMapping.ts` | `03421e02a1d1f44c99e82c7686f96edbda2f6191d33823e21f5c2fe852e37231` |
