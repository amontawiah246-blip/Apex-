# ApexChart — Gemini Handover Baseline Test Report

**Audit Date:** 2026-12-19  
**Prepared By:** Primary Implementation & Testing Agent  
**Constraint Honored:** Zero production files modified in `/apex/`; zero packages installed into `/apex/`.  
**Verification Standard:** Every result below was **actually executed** in this sandbox on 2026-12-19. Tests that could not run due to missing dependencies are explicitly marked **BLOCKED**, never assumed passing.

---

## 1. Environment & Git State

| Check | Actual Result |
|---|---|
| Node.js | `v22.24.0` |
| npm | `10.9.9` |
| `tsx` (global) | `/usr/local/bin/tsx` |
| `bun` (global) | `/usr/local/bin/bun` |
| Python | `3.11.2` |
| `apex/node_modules` | **MISSING** (`No such file or directory`) |
| Root Git (`/app/applet`) | `fatal: not a git repository (or any of the parent directories): .git` |
| Apex Git (`/app/applet/apex`) | `fatal: not a git repository (or any of the parent directories): .git` |
| Git History | **Unavailable** (project was supplied as a ZIP archive without `.git`) |
| Lockfiles Present | `apex/package-lock.json` and `apex/bun.lock` (`bun.lock` flagged stale in `APEXCHART_DEVELOPMENT_STATE.md:64`) |
| Supplied Reference Screenshots | **None found** anywhere in workspace or handover message |

---

## 2. TypeScript Check (`tsc -p apex/tsconfig.json --noEmit`)

Executed using the host environment's installed TypeScript compiler against `apex/tsconfig.json`:

| Metric | Count | Details |
|---|---:|---|
| **Total TS Errors** | **61** | Exit code 2 |
| Missing module / type declaration (`TS2307`, `TS7016`, `TS2882`) | **31** | Missing `apex/node_modules` packages: `lightweight-charts`, `fancy-canvas`, `motion/react`, `pinets`, `fflate`, `dukascopy-node`, `pg`, `mysql2/promise`, `jose`, `firebase/app`, `firebase/auth`, `fake-indexeddb/auto`, `@types/ws` |
| Cascading implicit-`any` (`TS7006`, `TS7031`) | **28** | Parameters inside callbacks whose library types are absent (`LightweightChartCanvas.tsx`, `drawingPrimitive.ts`, `MobileDrawingsSheet.tsx`, `AnalysisHubSheet.tsx`, `ChartSettingsModal.tsx`, `HistoryDataSheet.tsx`, `SymbolDetailModal.tsx`, `SymbolSearchModal.tsx`, `server/capital.ts`, `server/ctrader.ts`, `poc/broker.test.mts`, `poc/capital.test.mts`) |
| Other TS Errors (`TS1355`) | **2** | `apex/src/components/chart/lwc/chartOptions.ts(47,19)` and `(48,19)`: `A 'const' assertion can only be applied to references to enum members...` (caused by unresolved `CrosshairMode` / `LineStyle` enum types from missing `lightweight-charts`) |

**Key Takeaway:** Zero standalone TypeScript syntax or domain logic errors were detected outside missing-package cascades, **but a clean `tsc --noEmit` baseline is BLOCKED until `npm install` is run inside `/apex/`.**

---

## 3. Production Build Check (Dry Run)

Executed read-only against `/apex` outputting to `/tmp/apex-real-dist` (cleaned up immediately; nothing written to `/apex/dist` or `/apex/server.js`):

```text
npx vite build apex --config apex/vite.config.ts --outDir /tmp/apex-real-dist
```

- **Status:** **FAIL (Exit 1)**
- **Exact Error:**
  ```text
  Error: [vite]: Rolldown failed to resolve import "motion/react" from "/app/applet/apex/src/components/modals/PineEditorSheet.tsx".
  ```
- **Non-fatal warning:** `apex/vite.config.ts:22:40` uses `__dirname`, which emits a Vite future-native-config warning (`import.meta.dirname` recommended later).
- **Root Cause:** `apex/node_modules` is not installed, so Vite cannot resolve ApexChart-specific dependencies (`motion`, `lightweight-charts`, `fflate`, `pinets`, `firebase`).

---

## 4. Unit & Integration Tests Executed (`tsx apex/poc/*`)

All 24 executable `.ts`/`.mts` test files in `apex/poc/` were actually executed using global `tsx` (note: `_corpus.mts` and `_one.mts` are helper scripts, not standalone test suites).

### 4.1 Passing Suites (15 / 24)

| Test File | Exit | Executed Summary |
|---|---:|---|
| `poc/controller.test.ts` | 0 | **59 passed, 0 failed** |
| `poc/overlay.test.ts` | 0 | **18 passed, 0 failed** |
| `poc/youtube.test.ts` | 0 | `youtube tests passed` / `compose tests passed` |
| `poc/replay.test.ts` | 0 | **16 passed, 0 failed** |
| `poc/watchlist-order.test.ts` | 0 | **14 passed, 0 failed** |
| `poc/dukascopy.test.ts` | 0 | Passed (`ok dax`, `ok brent`, `ok client nq`) |
| `poc/history.test.ts` | 0 | **17 passed, 0 failed** (incl. 45,048-line 6y 1h parse in 186ms) |
| `poc/history_ai.test.ts` | 0 | **4 passed, 0 failed** |
| `poc/savedview.test.mts` | 0 | `savedView: all pass` |
| `poc/broker.test.mts` | 0 | **25 passed, 0 failed** |
| `poc/capital.test.mts` | 0 | **41 passed, 0 failed** |
| `poc/bybit.test.mts` | 0 | `bybit: all pass` |
| `poc/library.test.mts` | 0 | **33 passed, 0 failed** |
| `poc/binance-custom.test.ts` | 0 | **7 passed, 0 failed** |
| `poc/tradfi.test.mts` | 0 | `tradfi: all pass` |

### 4.2 Failing / Blocked Suites (8 / 24)

| Test File | Exit | Classification | Exact Executed Failure Cause |
|---|---:|---|---|
| `poc/unit.test.ts` | 1 | **PRE-EXISTING CODE FAILURE** | **47 passed, 2 failed:** `FAIL LICENSE: attributionLogo is enabled` and `FAIL LICENSE: attributionLogo is never disabled anywhere` (caused by `attributionLogo: false` in `chartOptions.ts:51` and `LightweightChartCanvas.tsx:274`) |
| `poc/dukascopy2h.test.mts` | 1 | **BLOCKED (missing dep)** | `ERR_MODULE_NOT_FOUND: Cannot find package 'dukascopy-node' imported from /app/applet/apex/server/dukascopy.ts` |
| `poc/historystore.test.ts` | 1 | **BLOCKED (missing dep)** | `ERR_MODULE_NOT_FOUND: Cannot find package 'fake-indexeddb' imported from /app/applet/apex/poc/historystore.test.ts` |
| `poc/stored_feed.test.mts` | 1 | **BLOCKED (missing dep)** | `ERR_MODULE_NOT_FOUND: Cannot find package 'fake-indexeddb' imported from /app/applet/apex/poc/stored_feed.test.mts` |
| `poc/mt5.test.mts` | 1 | **BLOCKED (missing dep)** | `Cannot find package 'pinets' imported from pineTsAdapter.ts` (`v4 RSI runs and draws`, `v4 strategy runs`, `plot offset moves the line 3 bars right`, plus `TypeError: Cannot read properties of undefined (reading 'colors')`) |
| `poc/pine.test.mts` | 1 | **BLOCKED (missing dep)** | `Cannot find package 'pinets'` + fallback mismatch (`fill is a band, not a plot`, `inputs: 3 settings read []`, `override changes the result 122.4868 vs 122.4868`, `colour override #2962FF`, `plotcandle`, `table / linefill / polyline captured`) |
| `poc/backtest.test.mts` | 1 | **BLOCKED (missing dep)** | **17 passed, 3 failed:** `starting capital 5000 is honoured`, `fees + slippage lower the result 25821.77 vs 25821.77`, `extra stats add up` (depends on PineTS engine when `pinets` is absent) |
| `poc/inputs-e2e.mts` | 0 | **PARTIAL / BEHAVIORAL WARNING** | Exited 0, **but printed:** `default last 114.419 #2962FF \| override last 114.419 #2962FF NO EFFECT` (confirming input override had no effect without `pinets`) |

---

## 5. Browser & Pixel Testing Capabilities

| Capability | Status | Details |
|---|---|---|
| Python `playwright` | **NOT INSTALLED** | `ModuleNotFoundError: No module named 'playwright'` |
| Python `PIL` (`pillow`) | **NOT INSTALLED** | `ModuleNotFoundError: No module named 'PIL'` |
| Chromium / Chrome binary | **NOT FOUND** | No `chromium`, `chrome`, or `headless_shell` binary located in container |
| Existing Browser Test Scripts | Present (8 files) | `poc/run_browser_tests.py` (98 checks), `e2e_history_import.py`, `e2e_pane_drawing.py`, `e2e_pane_layer.py`, `e2e_plotarrow.py`, `e2e_replay_start_desktop.py`, `e2e_replay_start_mobile.py`, `e2e_zoom_persist_mobile.py` |
| Executed Browser Tests Today | **0 / 8** | **BLOCKED** — requires `apex/node_modules`, `pip install playwright pillow`, and `playwright install chromium` |

### Historical Note (NOT re-verified today)
`APEXCHART_DEVELOPMENT_STATE.md:77` previously recorded `84 of 98` passing on `poc/run_browser_tests.py` with the same pre-existing failures (`B1, A4, D3, P4, P13, C7, T1 x7, F3`). Those numbers are **historical claims only** and have NOT been re-executed in this handover session.

---

## 6. Pre-Existing Functional Defects Verified by Static Inspection

| ID | Defect | Location | Impact |
|---|---|---|---|
| **D1** | `attributionLogo: false` contradicts `THIRD_PARTY_NOTICES.md` and fails 2 unit tests | `chartOptions.ts:51`, `LightweightChartCanvas.tsx:274`, `poc/unit.test.ts` | Licensing compliance + failing `test:unit` |
| **D2** | Replay market orders & closes read **live price** instead of replay bar close | `src/App.tsx:1048–1055`, `:1143` | Corrupts Bar Replay paper-trading P&L |
| **D3** | Legacy Pine runtime executes code via `new Function(...)` | `src/engine/pineRuntime.ts:328, 761` | Arbitrary code execution risk |
| **D4** | Alert webhooks fire client-side via `fetch()` and swallow errors | `src/App.tsx:1032–1038` | CORS failures, dead when tab closes, silent loss |
| **D5** | Built-in indicator `fillBetween` computed but never rendered | `LightweightChartCanvas.tsx:214–218` | Missing cloud/band fills on BB/KC/Ichimoku |
| **D6** | `DrawingEditor` and `ChartHud` placement banner ignore `--chrome-top` | `DrawingEditor.tsx:569`, `ChartHud.tsx:149` | Toolbar/banner collide with floating `TopToolbar` |
| **D7** | `ChartHud` placement banner uses `text-white` on light `bg-fill` | `ChartHud.tsx:154` | Unreadable in light mode |
| **D8** | `window.prompt` / `window.confirm` used in interactive chart dialogs | `PositionTradeDialog.tsx:110`, `ChartPane.tsx:760` | Poor UX / blocked in embedded webviews |
| **D9** | Object Tree omits active Pine scripts and cannot select drawings on chart | `RightPanel.tsx:1066–1225` | Incomplete object management |

---

## 7. Exact Commands Required to Establish Full Green Baseline (Once Approved)

1. Inside `/apex/`: `npm install` (and decide whether to remove or regenerate stale `bun.lock`).
2. `npm run notices:sync` (copies `lightweight-charts` `LICENSE` and `NOTICE` into `public/third-party/`).
3. `npm run lint` (`tsc --noEmit`).
4. `npm run build` (`vite build && esbuild server.ts ...`).
5. Run all pure/engine suites (`test:unit`, `test:pine`, `test:backtest`, `test:mt5`, `test:history`, `test:stored`, `test:dukascopy`, `test:broker`, `test:capital`, `test:bybit`, `test:tradfi`, `test:library`, `test:view`).
6. Install Playwright + Pillow + Chromium (in an environment that permits it), start `npm run poc:serve`, and execute `npm run poc:browser-test` plus the 7 `e2e_*.py` scripts to capture real screenshots for visual regression checks.
