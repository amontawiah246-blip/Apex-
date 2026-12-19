# ApexChart — Phase 1A Remaining Issues & Deferred Items

Per Phase 1A scope discipline, only replay and paper-trading integrity defects were fixed. The items below remain open and are documented honestly for subsequent phases.

---

## 1. Pre-Existing Baseline Test Failures (Preserved Intentionally)

| Suite | Count | Status | Details |
|---|---|---|---|
| `poc/unit.test.ts` | 2 | Pre-existing | `LICENSE: attributionLogo is enabled` and `LICENSE: attributionLogo is never disabled anywhere` (intentional Round 20/21 product choice). Not suppressed or rewritten. |
| LWC Browser Harness (`B1`, `A4`, `T1 ×7`) | 9 | Pre-existing | `eng.studies` returns Lightweight Charts `series.data()`, which omits leading `null` warmup values (`ema1`: 481, `rsi1`: 486 on 500 bars) while legacy test expects 500/501. Protected `lwc/*` unchanged. |
| LWC Browser Harness (`D3`) | 1 | Pre-existing | Dragging `x=400→460` (`steps=10`, 6 px/step) pans `48 px` vs test expectation `60 px ±4`. Probed in Chromium: Lightweight Charts consumes ~6 px initial drag-activation threshold (12 px at `steps=10`, 0 px at `steps=1`, 54 px at `steps=60`). Expected library gesture behavior. |

---

## 2. Phase 1A Minor Observations (Non-Integrity / Deferred Out of Scope)

1. **Chart Pane Status Badge During Replay (Cosmetic):** In `02-slot1-replay-vs-slot2-live.png`, Slot 1's top-left pill still displays `• Live` (green WebSocket feed connection status) while the chart is in Replay mode, even though the floating `ReplayController` and bottom status bar clearly display `REPLAY` and `REPLAY PAPER`. Updating the pill label to show `Replay` is a visual change deferred to a future UI polish phase.
2. **Live Alert Lines Visible on Replay Charts (Visual):** Workspace alerts (`workspace.alerts`) continue to draw their price lines on replaying panes. They are **functionally isolated** (replay steps never trigger live alerts), but per-context alert line filtering can be considered in a later phase.
3. **Same-Bar Pending Fill + SL/TP Evaluation:** Consistent with the pre-existing paper engine, when a pending order fills on a bar inside `stepPaperAccountOnBar`, the SL/TP loop runs in the same bar pass conservatively (SL before TP). This matches existing behavior; bar-magnifier/intrabar fill ordering can be deepened in a future execution-realism phase if desired.
4. **Scoped Legacy Positions Without `slotId`:** Positions saved prior to Phase 1A lack `slotId`. They safely fall back to matching active replay session or `lastReplayPrice` (never live `latestPrices`). Newly opened positions always record `slotId` and `accountKey`.
5. **Browser Test Coverage Note:** Multi-chart scenario **D.3** (3+ panes with multiple live + 1 replay) and **D.5** (changing sibling symbol/timeframe mid-replay) were verified via deterministic unit tests (`poc/paper-replay.test.mts`) and code wiring rather than dedicated extra Chromium scripts.
6. **Vite Config Warning:** `vite.config.ts:22:40` logs a future-major deprecation warning regarding `__dirname` under `configLoader: 'native'`. Harmless today; left untouched in Phase 1A.
7. **Bundle Chunk Size Warning:** Client bundle `assets/index-*.js` is `513.67 kB` (slightly above Rollup's default `500 kB` advisory threshold). Performance/code-splitting is outside Phase 1A scope.

---

## 3. Ready State / Stop Point

Phase 1A is complete and committed on branch `phase1a/replay-paper-integrity` (`7a075999445aa4547b43faf1d791b6f06f859fc33a665684db801d9f71e073fc`).  
No visual redesign, drawing-tool polish, or unrelated feature phases have been started. Awaiting review and authorization before proceeding to the next phase.
