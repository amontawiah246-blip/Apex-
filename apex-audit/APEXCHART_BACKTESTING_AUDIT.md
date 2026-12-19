# ApexChart Strategy Backtesting Engine Audit

**Audit Date:** 2026-12-18  
**Current Implementation:** `apex/src/engine/testerRun.ts` (149 lines), `mt5Report.ts` (249 lines), `strategyTools.ts` (254 lines), `storedFeed.ts` (196 lines), `pineTsAdapter.ts` (339 lines), `components/modals/StrategyTesterSheet.tsx`, `components/views/StrategyReport.tsx`.

---

## 1. Current Capabilities Matrix

| Capability | ApexChart Status | Evidence / Notes |
|---|---|---|
| Historical paging up to 400,000 bars | Present | `testerRun.ts:12–38` (`downloadHistory`, `MAX_TEST_BARS = 400_000`) |
| Multi-timeframe `request.security` data | Present in Tester | `StoredFeed` passed to `PineTS` (`testerRun.ts:65`, `pineTsAdapter.ts:145–150`) |
| Market / Limit / Stop orders | Delegated to `pinets` | Native Pine `strategy.entry` / `strategy.exit` / `strategy.close` |
| Stop-loss / Take-profit / Trailing stops | Delegated to `pinets` | Legacy `pineRuntime.ts` checks stops before limits on intra-bar exits (lines 336+) |
| Partial exits & pyramiding | Delegated to `pinets` | Depends on `strategy(..., pyramiding=N)` line |
| Commission & slippage | Present | `applyStrategySettings()` writes values into `strategy(...)` header (`strategyTools.ts:77`) |
| Trade history & open trades | Present | `mapTrades()` in `pineTsAdapter.ts:38–59` |
| Equity curve & Balance/Equity drawdown | Present | `equityPerBar()` & `buildMt5Report()` in `mt5Report.ts:120–200` (absolute, maximal, relative) |
| Win rate, Profit factor, Expected payoff | Present | `mt5Report.ts` + `strategyTools.ts:134` |
| Sharpe, Recovery factor, LR correlation | Present | `mt5Report.ts` (Note: `pineTsAdapter.ts:98` uses `sqrt(n)` rather than annualized bar/time scaling — document clearly!) |
| Grid parameter optimization | Present | `runOptimization()` (`testerRun.ts:87–109`, capped at 200 combos, yields between passes) |
| Saved reports & monthly heatmap | Present | `StrategyReport.tsx`, `monthlyReturns()` (`strategyTools.ts:172`) |
| **Walk-forward / Out-of-sample split** | **MISSING** | Noted as unbuilt in `APEXCHART_DEVELOPMENT_STATE.md:138` |
| **Monte Carlo resampling** | **MISSING** | Noted as unbuilt in `APEXCHART_DEVELOPMENT_STATE.md:138` |
| **Independent Deterministic JS/TS Broker Simulator** | **PARTIAL** | Legacy simulator lives inside `pineRuntime.ts` (`new Function`); native strategies depend entirely on `pinets` (AGPL-3.0) |
| **Live-to-backtest fill verification / order journal** | **MISSING** | Strong blueprint exists in MIT `OpenBar/work/strategy_runs.go` (2,528 LOC) & `strategy_journal.go` |

---

## 2. Lookahead Bias, Fill Realism & Risk Findings

1. **Bar-by-Bar vs Tick-by-Tick Modeling:**
   - Currently explicitly disclosed as bar-by-bar modeling (like TradingView), ignoring spread widening and intrabar tick paths (`testerRun.ts:129`, `APEXCHART_DEVELOPMENT_STATE.md:186`).
   - **Upgrade:** Add optional **1-minute intrabar magnifier** (reusing ApexChart's `downloadHistory` + `StoredFeed`) to resolve stop-vs-target collisions deterministically using real lower-timeframe bars instead of OHLC assumptions.
2. **Closed-Bar `request.security()` Discipline:**
   - `OpenBar/work/pine/security.go` (426 LOC, MIT) enforces explicit closed-bar HTF mapping to prevent repainting on historical bars. Add automated lookahead unit tests verifying that shifting/appending future candles never alters prior historical trades or equity points.
3. **Sharpe Ratio Annualization Consistency:**
   - `pineTsAdapter.ts:98` computes `(mean / sd) * Math.sqrt(n)` using trade count `n`, which can distort comparisons between high-frequency and swing strategies. Standardize on calendar-time annualized returns (daily equity curve series) in `mt5Report.ts` alongside trade-level expectancy/SQN.
4. **Regex-Based `bakeInputs()` & `applyStrategySettings()` Fragility:**
   - `testerRun.ts:139–149` mutates source code via regex to bake default inputs. Multi-line `input(...)` declarations, comments containing quotes, or duplicate local variable names in user functions can miss or alter the wrong line. Replace with AST-aware token patching or pass runtime input overrides directly without rewriting source code.
5. **Non-Blocking Optimization:**
   - `runOptimization()` currently runs on the main thread with `setTimeout(..., 0)` between passes. Moving execution into a **Web Worker pool** keeps the chart responsive and lets users cancel runaway passes instantaneously.

---

## 3. Recommended Reference Blueprints

- **`OpenBar/work/pine/strategy.go` (1,533 LOC, MIT):** Clean-room order book, pending stop/limit matching, margin/position sizing, and pyramiding logic with 655 lines of tests (`strategy_test.go`).
- **`OpenBar/work/strategy_runs.go` & `strategy_journal.go` (MIT):** Session-safe arming lock (`Writing/Pending` serialization preventing overlapping orders) and disk-persisted order journal.
- **`degenview` (GPL-3.0, concept only):** Do not copy code; borrow zero code.

---

## 4. Verification & Test Plan (Future Implementation Stage)

Create `tests/backtest-determinism.test.ts` validating:
1. Prefix invariance (running on bars `[0..k]` produces identical entries/exits for all closed trades before bar `k` as running on `[0..N]`).
2. Worst-case intrabar stop-before-limit fill ordering.
3. Exact commission, slippage, and partial-exit accounting against hand-computed ledger spreadsheets.
4. Repeatability (identical hashes across repeated runs on the same dataset and seed).
5. Cross-market / multi-timeframe `request.security()` closed-bar non-repainting check.
