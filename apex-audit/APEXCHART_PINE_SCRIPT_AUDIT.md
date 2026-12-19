# ApexChart Pine Script Engine Forensic Audit

**Audit Date:** 2026-12-18  
**Critical Security & Licensing Notice:** This audit identifies **one critical licensing blocker (`pinets` AGPL-3.0)** and **one critical execution-isolation gap (`new Function` in `pineRuntime.ts`)**.

---

## 1. Current ApexChart Pine Architecture

ApexChart currently routes scripts through a **three-layer stack** (`apex/src/engine/pineRun.ts`):

1. **Native Pine (v5/v6 + v1–v4 auto-upgrade):**
   - `apex/src/engine/pineV4.ts` (177 lines) upgrades v1–v4 syntax to v5.
   - `apex/src/engine/pineTsAdapter.ts` (339 lines) calls **`pinets@0.13.1`** (LuxAlgo, lazy-loaded ~800 kB chunk) with `pine.setMaxLoops?.(2_000_000)` and an 8-second `Promise.race` timeout (`timeoutMs: 120_000` in Strategy Tester).
   - **Important:** `Promise.race` does **not** actually terminate a synchronous infinite loop blocking the JS thread! True termination requires running PineTS inside a dedicated **Web Worker** with `worker.terminate()` on timeout.
2. **Legacy Built-in Interpreter:**
   - `apex/src/engine/pineInterpreter.ts` (1,535 lines) — tree-walking AST evaluator used as fallback when PineTS fails (skipped when `request.security` uses a real `feed`).
3. **Legacy JS-Style Runtime (`pineRuntime.ts`):**
   - **SECURITY FINDING:** `apex/src/engine/pineRuntime.ts` uses **`new Function(...)`** at:
     - **Line 328** (inside the Worker string blob)
     - **Line 761** (main-thread fallback when Web Workers are unavailable!)
   - Because `new Function` executes arbitrary JavaScript strings with full access to globals/closures in the main-thread fallback, it violates strict script-isolation requirements.

---

## 2. Comparison of Pine Engines Across Investigated Repositories

| Feature / Dimension | ApexChart (`pinets@0.13.1` + legacy) | `OpenBar/work/pine` (MIT, Go) | `degenview/crates/pine` (GPL-3.0, Rust) | `open-source-tradingview` (AGPL-3.0) |
|---|---|---|---|---|
| License | **AGPL-3.0-only** (`pinets`) | **MIT** (permissive!) | **GPL-3.0-only** (copyleft) | **AGPL-3.0-only** |
| Code Size | `pinets` pkg + 2,980 local LOC | **13,914 LOC** (`lex`, `parse`, `compile`, `run`, `security`, `strategy`, `array`, `obj`, `udt`, `table`) | Full Rust compiler/VM + debugger + profiler | Bundles older `pinets@0.12.1` + `pine_convert.js` |
| Parser / Compiler | Delegated to `pinets` | Hand-written lexer, parser, compiler, VM | Hand-written lexer, type checker, bytecode/VM | Delegated to `pinets` |
| `request.security` | Supported via `StoredFeed` in Tester; limited on live chart | `security.go` (426 LOC, HTF bar merge + non-repainting closed-bar model) | Dedicated `check/request_rules.rs` | Delegated to `pinets` |
| UDTs / Objects / Arrays / Tables | Partial via `pinets`; adapter maps `line`, `box`, `label`, `linefill`, `polyline`, `table`, `plotcandle` | `udt.go` (390), `array.go` (566), `obj.go` (1,380), `table.go` (212) | Full type system & matrix/linalg | Delegated to `pinets` |
| Debugger / Profiler | None | Live parity tests (`live_parity_test.go`) | Full DAP-style debugger (`breakpoints`, `stepping`, `frames`, `evaluate`, `source_map`) | None |
| Isolation | `pinets` runs on **main thread** (only `Promise.race` timeout!); legacy `pineRuntime.ts` has `new Function` fallback | Native Go VM (bounded memory/steps) | Native Rust VM (`alloc_count.rs` resource cap) | Main-thread browser bundle |

---

## 3. Pine Script Compatibility Matrix (Verified From Source — No Inflation)

| Capability | Status in ApexChart Today | Evidence / Gap |
|---|---|---|
| Pine v1–v4 auto-upgrade | Partial | `pineV4.ts` handles common migrations; no exhaustive diff test suite against TradingView. |
| Pine v5 core syntax & `ta.*` | Supported (via `pinets@0.13.1`) | Verified on 6 test scripts in `poc/pine.test.mts` (synthetic bars only). |
| Pine v6 claims | **Unverified** | Do **not** advertise full v6 parity. Needs an executable v5/v6 corpus suite (methods, `enum`, `polyline`, dynamic `request.*`, strict bools). |
| Series history (`close[n]`) & `var` / `varip` | Supported via `pinets` | `varip` intrabar persistence untested on live ticks. |
| `request.security()` multi-timeframe | Tester: supported (`StoredFeed`); Live chart: **limited** | `ChartPane.tsx:366` calls `runPine` **without** passing a `feed`! Multi-timeframe live chart scripts need a shared feed bridge. |
| `plot` / `hline` / `bgcolor` / `barcolor` | Supported | Main-pane plot currently uses a single color; plot `offset` drops values past last candle (`APEXCHART_DEVELOPMENT_STATE.md:192`). |
| `plotshape` / `plotchar` / `plotarrow` | Supported | `pineTsAdapter.ts:255–281` handles dynamic per-bar arrow size/direction. |
| `line.new` / `box.new` / `label.new` | Supported | Mapped in `pineTsAdapter.ts:173–194`. |
| `linefill` / `polyline` / `table` / `plotcandle` | Mapped in adapter; rendering partial | Confirm canvas rendering coverage in `overlayRenderer.ts` (`APEXCHART_DEVELOPMENT_STATE.md:105` still flags gaps). |
| `input.*()` UI generation | Supported (`getPineInputs` + `PineInputsSheet.tsx`) | Verified via `poc/inputs-e2e.mts`. |
| `library()` / `import` | **NOT supported** | Explicitly noted in `APEXCHART_DEVELOPMENT_STATE.md:192`. |
| Alerts (`alert()`, `alertcondition()`) | Extracted in adapter (`alerts`) | Independent background alert evaluation worker not yet built. |
| Step Debugger / Profiler | **NOT supported** | Opportunity for clean-room design (referencing UX concepts from `degenview/docs/pine-debugger.md`). |
| Executable compatibility suite | Minimal (6 scripts in `poc/pine.test.mts`) | Needs 50–100+ categorized scripts covering v5/v6 syntax, `ta.*` parity, `request.security`, strategies, errors, and resource exhaustion. |

---

## 4. Recommended Remediation & Upgrade Path

1. **Immediate Security Fix (Phase 1):**
   - Remove the main-thread `new Function` path (`pineRuntime.ts:761`) completely and deprecate `new Function` in favor of the pure AST evaluator (`pineInterpreter.ts`) or isolated worker sandbox.
   - Move `pinets` execution inside a **dedicated Web Worker** (`src/engine/pineWorker.ts`) so `timeoutMs` executes hard `worker.terminate()`, freeing the UI thread and bounding memory/runaway loops.
   - Strip network/DOM/storage globals inside the worker and communicate solely via structured clone messages.
2. **Strategic Licensing Resolution (Decision Gate):**
   - Decide whether to license `pinets` commercially from LuxAlgo OR build a clean-room MIT-based TypeScript Pine compiler/VM ported from **`OpenBar/work/pine`** (13,914 LOC, MIT — includes lexer, parser, compiler, VM, `security.go`, `strategy.go`, `array.go`, `udt.go`, `table.go` with unit tests!).
3. **Live Multi-Timeframe Bridge:**
   - Pass a read-only `DataSource`-backed cache adapter to `runPine(..., { feed })` in `ChartPane.tsx` so `request.security()` resolves real higher-timeframe candles on live charts as well as in the Strategy Tester.
4. **Executable Parity Test Suite (`tests/pine-corpus/`):**
   - Build a deterministic JSON-expected test corpus covering `ta.*` math, non-repainting `request.security`, `var`/`varip`, drawing objects, error line reporting, and hard timeout termination.
