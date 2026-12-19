# ApexChart License & Code Reuse Compliance Report

**Audit Date:** 2026-12-18  
**Scope:** Legal compliance audit of ApexChart's existing dependencies and all four investigated repositories.  
*(Note: This is an engineering compliance assessment, not formal legal advice. Obtain legal counsel review before commercial distribution.)*

---

## 1. Existing ApexChart License Exposure (Immediate Action Required)

| Dependency / Component | Version | License | Location in `/apex/` | Risk Level | Compliance Issue & Required Action |
|---|---|---|---|---|---|
| **`pinets`** (LuxAlgo PineTS) | `0.13.1` | **GNU AGPL-3.0-only** (or paid commercial dual license) | `apex/package.json:47`, `apex/src/engine/pineTsAdapter.ts` | **CRITICAL** | If ApexChart is distributed or hosted as a network service (SaaS / AI Studio Shared App / public URL), **AGPL-3.0 Section 13 triggers full source-code disclosure of the entire application** — unless you purchase a commercial license from LuxAlgo or replace `pinets` with a permissive clean-room engine (e.g., ported from MIT `OpenBar/work/pine`). |
| **`lightweight-charts`** (TradingView) | `5.2.1` | **Apache-2.0** + `NOTICE` attribution requirement | `apex/package.json:42`, `LightweightChartCanvas.tsx:274`, `lwc/chartOptions.ts:51` | **HIGH** | `attributionLogo: false` currently disables TradingView's built-in link logo. Per `THIRD_PARTY_NOTICES.md`, `npm run notices:sync` has not been run and no user-reachable Licences/About page displays the `NOTICE` text and `https://www.tradingview.com/`. **Action:** Run `npm run notices:sync`, add an About/Licences page linking `/third-party/lightweight-charts/NOTICE.txt` and `https://www.tradingview.com/`, and resolve the 2 failing static checks in `poc/unit.test.ts:194–195` (either re-enable `attributionLogo: true` OR update the policy after verifying Apache-2.0 NOTICE compliance). |
| **`dukascopy-node`** | `^1.52.0` | **MIT** (subject to Dukascopy data Terms of Service!) | `apex/package.json:36`, `apex/server/dukascopy.ts` | **MEDIUM** | Code is permissive, but check Dukascopy historical data redistribution terms before offering multi-user/public data downloads. |
| **`ffmpeg-static`** | `^5.2.0` | Package wrapper MIT; bundled FFmpeg binary may be **GPL/LGPL** depending on build flags | `apex/package.json:39` | **LOW–MEDIUM** | Verify static binary license flags (`ffmpeg -L`) before redistributing server images or desktop binaries. |
| **Provider Market Data** | — | Proprietary API ToS (Binance, Bybit, Deriv, Capital.com, cTrader, FXCM, Pepperstone, IC Markets) | `apex/src/services/*`, `apex/server/*` | **HIGH** | Respect rate limits, non-redistribution clauses, and exchange display requirements (e.g., delayed vs real-time TradFi quotes). |

---

## 2. Investigated Reference Repositories

| Repository | License | Copyleft? | Can Copy Code? | Obligations / Restrictions |
|---|---|---|---|---|
| **`aztharion/klinechart-ui-core`** (`189261ed`) | **Apache-2.0** | No (permissive) | **YES — with conditions** | Retain copyright headers, include Apache-2.0 license text, preserve any `NOTICE` file, state modifications made to adapted files. Note: do **not** install its `klinecharts@10.1.0` renderer dependency. |
| **`margbug01/OpenBar`** (`b68946d5`) | **MIT** | No (permissive) | **YES — with conditions** | Retain `Copyright (c) 2026 margbug01` and MIT permission notice for any ported algorithms/files (Go → TypeScript ports). Audit `work/go.mod` indirect deps if porting specific helpers; core Go algorithms (`pine/`, `replay*.go`, `strategy*.go`, `drawing*.go`) are first-party MIT. |
| **`degenview/degenview`** (`2189f434`) | **GPL-3.0-only** | **YES — Strong Copyleft** | **NO** | Do **not** copy, translate, or transplant Rust source code, Pine test fixtures, or UI assets. Only independent clean-room design inspired by documented concepts/specs is allowed. (Embedded fonts in DegenView are OFL-1.1, separate from GPL, not needed by ApexChart.) |
| **`saifullahshafin/open-source-tradingview`** (`f8532c31`) | **AGPL-3.0-only** | **YES — Network Copyleft** | **NO** | Do **not** copy `hub/pine_convert.js`, `hub/orderflow_*.js`, `hub/layouts.js`, or Python hub code. However, inspect its bundled third-party dependencies individually (below). |

---

## 3. Permissive Sub-Components Discovered Inside Restricted Repos

| Component | Upstream Repo | License | Assessment |
|---|---|---|---|
| `lightweight-charts-drawing@0.6.2` | `deepentropy/lightweight-charts-drawing` (referenced in `open-source-tradingview/THIRD_PARTY_NOTICES.md`) | **MIT** | Permissive and built specifically for `lightweight-charts@5.2.1`. Safe to evaluate independently from npm/upstream — **not** needed as a replacement since ApexChart already implements 93 drawing tool types natively. |
| `@luxalgo/vela@0.9.3` | `luxalgo/vela` | **Apache-2.0 + NOTICE** | Not recommended (would replace ApexChart's protected renderer and require visible Vela logo). |
| `@luxalgo/vela-pinets@0.2.18` | `LuxAlgo/Vela-pinets` | **AGPL-3.0-only** | **Avoid** (same AGPL obligation as `pinets`). |
| `KLineChart@9.8.12` / `@klinecharts/pro@0.1.1` | `klinecharts/KLineChart` | **Apache-2.0** | **Do not adopt** — violates renderer protection mandate. |

---

## 4. Recommended Licensing Policy for ApexChart Upgrades

1. **Green List (Approved for direct adaptation with attribution):**
   - `OpenBar` (`MIT`) — algorithmic blueprint & TypeScript port for Pine engine, replay buffering, strategy execution safety, paper trading journal, and market-data integrity.
   - `klinechart-ui-core` (`Apache-2.0`) — headless React state hook patterns (`undoRedoStore`, `useLayoutManager`, `useHotkeys`, `useDataExport`) and TV-parity indicator math cross-checks.
2. **Red List (Strictly Prohibited without explicit written legal approval & full GPL/AGPL compliance):**
   - Zero code copied or translated from `degenview` (`GPL-3.0-only`).
   - Zero code copied or translated from `open-source-tradingview` (`AGPL-3.0-only`).
3. **Owner Decision Gate Required Before Public Launch:**
   - **Decision A (PineTS AGPL-3.0):** Either *(1)* purchase a LuxAlgo commercial license for `pinets`, *(2)* open-source ApexChart under AGPL-3.0, or *(3)* schedule a clean-room TypeScript Pine engine port informed by MIT `OpenBar/work/pine`.
   - **Decision B (Lightweight Charts Attribution):** Restore `attributionLogo: true` OR build the user-reachable **Settings → About / Licences** page with `NOTICE.txt` + `https://www.tradingview.com/` link and execute `npm run notices:sync`.
4. **Update `apex/THIRD_PARTY_NOTICES.md`:** Add entries for any adapted MIT (`OpenBar`) or Apache-2.0 (`klinechart-ui-core`) modules before merging implementation PRs.
