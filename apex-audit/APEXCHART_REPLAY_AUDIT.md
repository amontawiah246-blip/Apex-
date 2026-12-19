# ApexChart Bar Replay Engine Audit

**Audit Date:** 2026-12-18  
**Protected Renderer Rule:** Replay upgrades must never alter `LightweightChartCanvas.tsx` rendering, candle visuals, or zoom/pan feel.

---

## 1. Current ApexChart Replay Implementation

ApexChart already has a clean, pure-logic replay core in `apex/src/utils/replay.ts` (101 lines), wired through `ChartPane.tsx` and `App.tsx`:

| File | Current Responsibility |
|---|---|
| `apex/src/utils/replay.ts` | `lastIndexAtOrBefore`, `nextBarTime`, `intrabarSupported` (5m–4h), `intrabarStepMs`, `advanceReplay`, `buildReplayBars`, `lastCompletedBar` |
| `apex/src/components/chart/ChartPane.tsx:321–367` | Fetches 1-minute `subBars` for intrabar replay, builds `effectiveBars`, passes `effectiveBars` to `runPine()` |
| `apex/src/components/chart/LightweightChartCanvas.tsx:167–172` | Second safety filter restricting `props.bars` to `<= replayCutoffTime`, plus scissors start-picking handle |
| `apex/src/components/chart/ReplayController.tsx` | Play/pause, speed, step forward, exit controls |
| `apex/src/types/trading.ts:882, 907–915` | `replayPaperAccount: PaperAccountState` (separate from live `paperAccount`) + `ReplayState` |

**Notable Strengths Already Built:**
- Gap-safe stepping (moves from real candle to real candle so weekends/holidays never stall replay).
- Intrabar replay grows the active bar from 1m sub-bars and shows a flat open bar while loading so **future high/low/close never leak**.
- Dedicated `replayPaperAccount` isolated from live `paperAccount`.

---

## 2. Gap Matrix vs Required Features & Reference Repos

| Replay Requirement | ApexChart Status | `OpenBar/work/replay*.go` (MIT) | `klinechart-ui-core` `useReplay.ts` (Apache-2.0) | Upgrade Action |
|---|---|---|---|---|
| Select historical starting point (click/drag bar) | Present (scissors picker; mobile tap-release) | Click bar with scissors cursor | Date/index picker | Add exact **date/time jump dialog** backed by `loadHistoryUntil`. |
| Play / pause & speed control | Present | Present | Present | Add preset speeds (`0.1x`–`10x`, bar/sec labels) and Space / Arrow hotkeys. |
| Step forward | Present (`advanceReplay`) | Present | Present | Keep existing gap-safe logic. |
| **Step backward** | **MISSING** in `replay.ts` (`advanceReplay` only advances forward!) | Present (`replay.go` — back button steps to prior bar & rolls back state) | Index decrement | Implement `retreatReplay(bars, cutoff, tfMs, intrabar)` + **snapshot/undo log** for replay paper orders and trade markers when stepping backward! |
| Historical candle progression | Present | Present | Present | Maintain current implementation. |
| Indicator synchronization | Present (indicators recompute on filtered `bars`) | Present | Present | Verify `computeIndicator` never reads unfiltered `props.bars`. |
| Drawing synchronization | Partial (drawings remain visible regardless of creation/anchor time) | Drawings keep to their times | — | Add optional **"Hide future drawings"** filter mode during replay so drawings placed on future dates don't spoil blind practice. |
| Strategy synchronization | Present (`ChartPane.tsx:366` runs `runPine` on `effectiveBars`) | Present | — | Pass replay cutoff explicitly to any live-chart `request.security()` feed so HTF candles are **strictly capped at `replayCutoffTime`** (critical anti-leakage check!). |
| Replay paper trading & trade markers | Partial (`replayPaperAccount` exists; verify order execution on `lastCompletedBar`) | Complete (`replay_trade.go`, 716 LOC — MIT!) | — | Port MIT replay trading UX ideas: pending limit/stop fills on stepped bar OHLC, breakeven button, realized/unrealized P&L bar, entry/exit markers, replay trade journal. |
| Replay statistics & session summary | **MISSING** | Present in replay session | — | Add end-of-session scorecard (trades, win rate, R:R, profit factor, max drawdown, equity curve) computed exclusively on replay trades. |
| Complete isolation from live market data | **PARTIAL** — verify WebSocket ticks do not mutate/append visible state or trigger live alerts during replay | Live bars buffered **behind the cut**, never shown until replay exits | Local array slice | Introduce an explicit `ReplayDataGate`: buffer incoming live candles separately, suppress live price alerts for the replaying slot, and restore seamlessly on exit. |

---

## 3. Critical Anti-Leakage Check (Must Fix Before Production)

1. **`request.security()` HTF Leakage Risk:** When live-chart `request.security()` is wired up in the Pine engine, fetching an un-trimmed higher-timeframe candle (e.g., the daily candle containing the current 15m replay bar) would leak the future Daily High/Low/Close! During replay, the feed adapter **must truncate and reconstruct** the active HTF candle strictly from lower-timeframe bars `<= replayCutoffTime`.
2. **Step-Backward State Consistency:** Stepping backward must roll back `replayPaperAccount` fills that occurred after the new cutoff (using a pure event-sourced trade log keyed by bar timestamp), never leaving ghost trades on hidden future bars.
3. **Replay-Scoped Multi-Chart Sync:** When multiple charts are open in a workspace, replay should support both **single-slot isolated replay** and **synchronized multi-slot replay** advancing all synced charts to the same UTC `cutoffTime` timestamp (matching each chart's native timeframe without leaking future bars).
4. **Replay Start Hover Guide Line:** Currently listed as unsupported in `chartCapabilities.ts:24` — stop and request owner review before modifying `overlayRenderer.ts` if a vertical ghost hover line is desired.
