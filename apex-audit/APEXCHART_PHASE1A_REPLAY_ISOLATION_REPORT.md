# ApexChart — Phase 1A Replay Isolation Report

This report maps every correctness rule from the Phase 1A authorization to concrete implementation guarantees and automated/browser verification evidence.

---

## Rule A — Replay Pricing Integrity

| Requirement | Guarantee | Evidence |
|---|---|---|
| Never use live best bid/ask | `placePaperOrder` never reads `liveBestQuotes` when `accountKey === 'replayPaperAccount'`. `BottomDrawer` suppresses `currentQuote` while `replayActive` is true. | `poc/paper-replay.test.mts` **A4**; Browser **B2d**, **B2e** |
| Never use live latest-price maps | `placePaperOrder`, `closePaperPosition`, `getPositionMarkPrice`, `BottomDrawer`, `PositionTradeDialog`, and `MobileMenuView` never read `latestPrices` for replay positions or orders. | `poc/paper-replay.test.mts` **A4**, **A6**, **B1/C1**; Browser **B2d**, **B2e** |
| Never use future candles or data beyond cutoff | `resolveReplayBarAndPrice` builds strictly via `buildReplayBars(bars, cutoffTime, ...)` and refuses any candle with `bar.time > cutoffTime`. Intrabar 1m sub-bars are filtered strictly `<= cutoffTime`. | `poc/paper-replay.test.mts` **A1**, **A2** |
| Reject safely if no valid replay price exists | Returns structured `{ ok: false, reason }` and fires a `Replay Order Rejected` / `Replay Close Rejected` toast when `cutoffTime` is missing (`pickingStart`), bars are empty, cutoff precedes loaded history, or close is `<= 0` / `NaN`. | `poc/paper-replay.test.mts` **A3**, **A5**, **A6**; Browser screenshot `04-dual-replay.png` (live rejection toast observed!) |
| Quick BUY/SELL reflects effective bar, not hover | `ChartPane.tsx` Quick BUY/SELL uses `latestEffectiveBar.close`, ignoring `hoverBar`. | Browser **B1a**, **B1b** |

---

## Rule B — Account Isolation

| Requirement | Guarantee | Evidence |
|---|---|---|
| Replaying slot → `replayPaperAccount` | `getAccountKeyForSlot(sessions, slotId)` checks per-slot membership in `replaySessions`. | `poc/paper-replay.test.mts` **B1/C1**, **D3/D4**; Browser **B2b** |
| Live slot → `paperAccount` | A live slot uses `paperAccount` even when sibling slots are simultaneously replaying. | `poc/paper-replay.test.mts` **D1**, **D3/D4**; Browser **B2g**, **B2h** |
| Operations act on owning account | `resolveOwningAccount` locates the true owner (`paperAccount` vs `replayPaperAccount`) for closes, cancels, and SL/TP edits; resets and fee/slippage updates accept explicit `accountKey`. | `poc/paper-replay.test.mts` **B1/C1**, **E1** |
| No cross-slot mark borrowing | Positions with `slotId` resolve replay marks only from their owning slot's session or their stored `lastReplayPrice`, never from a sibling replay slot on the same symbol at a different timestamp. | `poc/paper-replay.test.mts` **D2** |

---

## Rule C — Price Contamination Isolation

| Path | Before Phase 1A | After Phase 1A |
|---|---|---|
| Replay step effect → `latestPrices` | Called `pushLatestPrice(key, lastBar.close)` directly | **Removed** — zero writes to `latestPrices` from replay |
| Replay step effect → live alerts | Indirectly fired live alerts via `pushLatestPrice` | **Eliminated** — live alerts only evaluate on live ticks (`handleLiveBarTick`), never replay steps |
| Replay step effect → live `paperAccount` | Risked evaluating live orders if global replay flag changed | **Eliminated** — replay steps exclusively mutate `replayPaperAccount` with `slotId` scoping |
| Live WebSocket surge → replay slot | Contaminated replay fills, closes, equity, and marks | **Eliminated** — verified with live `98,500` surge against `33,540` replay slot (`02-slot1-replay-vs-slot2-live.png`, `03-both-positions-isolated.png`) |
| Live depth subscription while active slot replays | Remained subscribed on active replaying slot | **Guarded off** in `App.tsx` while active slot is replaying |

*Visual note:* Live alert price lines remain drawn on charts (same workspace alerts array), but replay ticks never trigger or fire live alerts.

---

## Rule D — Multi-Chart Isolation Matrix (All 7 Scenarios)

| # | Scenario | Unit Test | Browser Verification |
|---|---|---|---|
| D.1 | 1 replay + 1 live (same symbol `BTCUSDT`) | **PASS** (`D1`) | **PASS** (`B2d`–`B2h`, `02-slot1-replay-vs-slot2-live.png`, `03-both-positions-isolated.png`) |
| D.2 | 2 replay charts at different timestamps (same symbol `BTCUSDT`) | **PASS** (`D2`) | **PASS** (`B3a`, `04-dual-replay.png`: `33,630.00` vs `33,390.00`) |
| D.3 | Multiple live + 1 replay | **PASS** (`D3/D4`) | Verified structurally via per-slot `replaySessions` map |
| D.4 | Switching active slot live ↔ replay | **PASS** (`D3/D4`) | **PASS** (`B2g`, `B3a`, `B3b`) |
| D.5 | Changing sibling slot symbol/timeframe vs replaying slot | **PASS** (`D5`) | Structurally wired via `clearReplaySessionIfSlotChanged` |
| D.6 | Starting / pausing / seeking (no retroactive fills) / stepping / stopping replay | **PASS** (`D6`) | **PASS** (`B2b`, `B2c`, `B2f`, `B3b`) |
| D.7 | Closing / hiding a replay slot while another remains active (layout shrink `2x1` → `1x1`) | **PASS** (`D7`) | **PASS** (`B4`, `05-after-layout-shrink.png`) |

---

## Rule E — Execution Lifecycle

All lifecycle steps verified deterministically in `poc/paper-replay.test.mts` (`A4`–`A6`, `E1`) and partially exercised live in Chromium (`B2e`, `B2h`):
- Market order create & fill (replay historical close + slippage; live ask/bid + slippage)
- Pending `limit`, `stop`, and `stop_limit` creation & fill (invalid qty/price rejected)
- Open position tracking with `slotId`, `accountKey`, `lastReplayPrice`
- Update SL/TP (invalid non-positive values cleared safely, owning account resolved)
- Conservative Stop-Loss evaluation before Take-Profit on same bar
- Take-Profit trigger execution
- Manual close strictly against owning account & price source
- Cancel pending order strictly in owning account
- Reset isolated account (`replayPaperAccount` reset leaves `paperAccount` intact)
- Update fee/slippage settings isolated per account
