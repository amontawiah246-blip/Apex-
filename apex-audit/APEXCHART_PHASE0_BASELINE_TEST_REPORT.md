# ApexChart — Phase 0 Baseline Test Report

**Date:** 2026-12-19  
**Git Baseline:** `888011847c01125f5def71d392eeeea1be3790bc` (tag: `phase0-baseline`)  
**Dependencies:** Installed cleanly via `npm --prefix apex ci --no-audit --no-fund` (`367 packages`)

> Classification legend: `PASS`, `FAIL — pre-existing`, `FAIL — newly introduced`, `BLOCKED — environment limitation`. Zero blocked or failing checks are classified as passing.

---

## 1. Summary Table

| Category | Suite / Command | Exit | Counts | Classification |
|---|---|---|---|---|
| TypeScript & Lint | `npm --prefix apex run lint` (`tsc --noEmit`) | `0` | 0 errors (down from 61 when `node_modules` was missing) | **PASS** |
| Client Build | `apex/node_modules/.bin/vite build apex --config apex/vite.config.ts --outDir /tmp/apex-phase0-dist` | `0` | 2,203 modules, 2.32s | **PASS** (2 warnings noted below) |
| Server Bundle | `apex/node_modules/.bin/esbuild apex/server.ts --bundle --platform=node --format=esm --packages=external --outfile=/tmp/apex-phase0-server.js` | `0` | 83.3 kB, 21ms | **PASS** (only `// apex/...` path comments differ vs tracked `server.js`) |
| Unit (`test:unit` 1/4) | `poc/unit.test.ts` | `1` | 47 passed, **2 failed** | **FAIL — pre-existing** |
| Unit (`test:unit` 2/4) | `poc/controller.test.ts` | `0` | 59 passed, 0 failed | **PASS** |
| Unit (`test:unit` 3/4) | `poc/overlay.test.ts` | `0` | 18 passed, 0 failed | **PASS** |
| Unit (`test:unit` 4/4) | `poc/youtube.test.ts` | `0` | passed (`youtube` + `compose`) | **PASS** |
| Pine (`test:pine`) | `poc/pine.test.mts` | `0` | 16 passed, 0 failed | **PASS** |
| Backtest (`test:backtest`) | `poc/backtest.test.mts` | `0` | 20 passed, 0 failed | **PASS** |
| MT5 (`test:mt5`) | `poc/mt5.test.mts` | `0` | 34 passed, 0 failed | **PASS** |
| Dukascopy (`test:dukascopy`) | `poc/dukascopy.test.ts` | `0` | 9/9 `ok` | **PASS** |
| Dukascopy 2h (extra) | `poc/dukascopy2h.test.mts` | `0` | 5/5 `ok` | **PASS** |
| Pine Inputs E2E (extra) | `poc/inputs-e2e.mts` | `0` | `OVERRIDES APPLY`, bad value ok | **PASS** |
| History (`test:history` 1/3) | `poc/history.test.ts` | `0` | 17 passed, 0 failed | **PASS** |
| History IDB (`test:history` 2/3) | `poc/historystore.test.ts` | `0` | 22 passed, 0 failed | **PASS** |
| History AI (`test:history` 3/3) | `poc/history_ai.test.ts` | `0` | 4 passed, 0 failed | **PASS** |
| Stored Feed (`test:stored`) | `poc/stored_feed.test.mts` | `0` | 27 passed, 0 failed | **PASS** |
| Library (`test:library`) | `poc/library.test.mts` | `0` | 33 passed, 0 failed | **PASS** |
| TradFi (`test:tradfi`) | `poc/tradfi.test.mts` | `0` | `tradfi: all pass` | **PASS** |
| Saved View (`test:view`) | `poc/savedview.test.mts` | `0` | `savedView: all pass` | **PASS** |
| Broker (`test:broker`) | `poc/broker.test.mts` | `0` | 25 passed, 0 failed | **PASS** |
| Capital (`test:capital`) | `poc/capital.test.mts` | `0` | 41 passed, 0 failed | **PASS** |
| Bybit (`test:bybit`) | `poc/bybit.test.mts` | `0` | `bybit: all pass` | **PASS** |
| Replay (extra) | `poc/replay.test.ts` | `0` | 16 passed, 0 failed | **PASS** |
| Watchlist Order (extra) | `poc/watchlist-order.test.ts` | `0` | 14 passed, 0 failed | **PASS** |
| Binance Custom (extra) | `poc/binance-custom.test.ts` | `0` | 7 passed, 0 failed | **PASS** |
| Python browser suite (8 scripts) | `poc/run_browser_tests.py` + `poc/e2e_*.py` | n/a | 0/8 run natively in Python | **BLOCKED — environment limitation** (`pip`/`ensurepip`/`playwright`/`PIL` absent in Python 3.11.2) |
| Node Playwright LWC harness port | `/tmp/pw/run_phase0_browser.mjs` | `0` | 23/33 harness assertions passed, **10 failed** (details in Browser Verification Report) | **FAIL — pre-existing** (warmup-bar count drift + pan delta) |
| Node Playwright real UI smoke (4 viewports/themes) | `/tmp/pw/run_phase0_ui_shots_v2.mjs` | `0` | 4/4 rendered (11 canvases, 0 page errors) | **PASS** (visual defects recorded in Browser Verification Report) |

**Totals across the 24 TypeScript/MTS automated suites:** **23 PASS, 1 FAIL — pre-existing (`poc/unit.test.ts`, 2 attributionLogo assertions), 0 FAIL — newly introduced, 0 BLOCKED.**

---

## 2. Production Build Output & Warnings

Built to `/tmp/apex-phase0-dist` and `/tmp/apex-phase0-server.js` so tracked `apex/server.js` remained unmodified in Git (both temp artifacts cleaned up afterward).

- **Vite client bundle (`vite v8.4.1`, `2.32s`, `2,203 modules`):**
  - `index.html`: `1.74 kB` (gzip `0.84 kB`)
  - `assets/index-ELwFXCIO.css`: `87.47 kB` (gzip `17.12 kB`)
  - `assets/index.esm-BQIQ9WWF.js`: `0.12 kB`
  - `assets/index.esm-DRc_ra_N.js`: `28.05 kB`
  - `assets/index.esm-B2_A3Qk3.js`: `71.08 kB`
  - `assets/dukascopyCatalog-yrQ78AWx.js`: `145.03 kB` (gzip `29.87 kB`)
  - `assets/pinets.min.browser.es-CVtjJjPp.js`: `797.30 kB` (gzip `209.50 kB`)
  - `assets/index-mvz3DdEv.js`: `2,151.47 kB` (gzip `586.59 kB`)
- **Warnings:**
  1. `vite.config.ts:22:40` uses `__dirname`, unsupported by Vite's future native config loader (`import.meta.dirname` recommended in a later phase).
  2. Chunks > 500 kB after minification (`index-mvz3DdEv.js` 2.15 MB, `pinets.min.browser.es` 797 kB).
- **esbuild server bundle:** `83.3 kB` in `21ms`, diff against tracked `apex/server.js` shows only `// server.ts` vs `// apex/server.ts` banner comments.

---

## 3. Investigation of the Two Pre-Existing `attributionLogo` Failures

Neither protected renderer file nor `poc/unit.test.ts` was modified.

### Exact failing assertions (`poc/unit.test.ts`)
```text
FAIL LICENSE: attributionLogo is enabled
FAIL LICENSE: attributionLogo is never disabled anywhere
47 passed, 2 failed
```

### Exact source locations found via `grep -rn 'attributionLogo'`
1. `apex/poc/unit.test.ts:194`  
   `ok('LICENSE: attributionLogo is enabled', /attributionLogo:\s*true/.test(lwc));`
2. `apex/poc/unit.test.ts:195`  
   `ok('LICENSE: attributionLogo is never disabled anywhere', !files.some((f) => /attributionLogo:\s*false/.test(fs.readFileSync(f, 'utf8'))));`
3. `apex/src/components/chart/lwc/chartOptions.ts:51`  
   `attributionLogo: false,`
4. `apex/src/components/chart/LightweightChartCanvas.tsx:274`  
   `layout: { attributionLogo: false }, // replaced by the ApexChart mark below`
5. `apex/THIRD_PARTY_NOTICES.md:21`  
   Claims: `createChart(..., { layout: { attributionLogo: true } }) in LightweightChartCanvas.tsx; never set to false`
6. `apex/CHANGES_ROUND21.md:27`  
   Documents: *"Known, unchanged: 2 licence checks in poc/unit.test.ts fail on round 20 too (attributionLogo is switched off on purpose)."*

### Conclusion
These 2 failures are confirmed **pre-existing** from Round 20/21 when the author intentionally disabled TradingView's `attributionLogo` in favor of the custom ApexChart logo (`[data-testid=apex-logo]`), leaving both `poc/unit.test.ts` and `THIRD_PARTY_NOTICES.md` out of sync. Resolving this requires a **product/legal decision** (restore TradingView's Apache-2.0 attribution logo per `THIRD_PARTY_NOTICES.md`, or explicitly obtain compliance sign-off for replacing it with an attribution notice) and was intentionally left untouched in Phase 0.

---

## 4. Notable Runtime Improvement vs Pre-`npm ci` Handover Baseline

- `poc/inputs-e2e.mts` previously printed `NO EFFECT` when `pinets` was absent. With `pinets@0.13.1` installed, it now prints:  
  `len:int=14 [Main] | m:string="EMA" | col:color="#2962FFFF"`  
  `default last 114.419 #2962FF | override last 111.933 #FF0000FF OVERRIDES APPLY`
- All 6 previously blocked suites (`pine`, `backtest`, `mt5`, `dukascopy2h`, `historystore`, `stored_feed`) now run and **PASS 100%**.
- All 61 previously reported `tsc` errors disappeared completely (`tsc --noEmit` exits `0`).
