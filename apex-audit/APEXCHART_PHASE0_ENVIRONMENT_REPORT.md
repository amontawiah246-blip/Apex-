# ApexChart — Phase 0 Environment Report

**Date:** 2026-12-19  
**Phase:** Phase 0 (Safe Environment Preparation & Complete Baseline — read-only with respect to ApexChart source code)  
**Project Root:** `/app/applet/apex` (`/apex/` inside file tools)  
**Production Code Modified:** None (0 bytes changed across all 208 original files; all 14 protected renderer SHA-256 checksums match)

---

## 1. Recoverable Backup & Integrity Verification

Before installing dependencies or initializing Git, a full recoverable backup archive (excluding `node_modules`) was created outside `/apex/` so it does not pollute the repository:

- **Archive path:** `/app/applet/backups/apex-phase0-original-backup-20261219.tar.gz`
- **Archive size:** `4.7M` (`233` tar entries, `208` regular files)
- **Archive SHA-256:** `d1037edab3577bfd8e6779f908586415923335c57142233f0de2a66b8b48df58`
- **Original `.env*` files present:** Only `apex/.env.example` (no live `.env` secrets on disk)
- **Pre-existing `apex/node_modules`:** Contained only Vite cache dirs (`.vite`, `.vite-temp`) left from prior read-only build check — zero packages installed prior to Phase 0.

### Restore Command (if ever needed)
```bash
tar -xzf /app/applet/backups/apex-phase0-original-backup-20261219.tar.gz -C /tmp/apex-restore
```

---

## 2. Git Version Control & Baseline Commit

No `.git` directory existed anywhere in `/app/applet` or `/app/applet/apex`. Git `2.34.1` is available and was initialized cleanly inside `/app/applet/apex`:

- **Branch:** `main`
- **Baseline commit SHA:** `888011847c01125f5def71d392eeeea1be3790bc`
- **Annotated tag:** `phase0-baseline`
- **Commit message:** `chore(phase0): initial unmodified ApexChart baseline (208 files)`
- **Commit stats:** `208 files changed, 58716 insertions(+)`
- **Local Git identity:** `ApexChart Phase 0 Baseline <baseline@apexchart.local>`
- **Post-install `git status --short`:** Empty (clean working tree)

### GitHub Integration & Checkpoint Strategy
- AI Studio provides workspace GitHub synchronization (not auto-connected inside this container's local `/apex/.git` repository).
- **Recommended workflow for Phase 1+:**
  1. Connect the outer project or push `/app/applet/apex` to a dedicated private GitHub repository (`git remote add origin <repo-url> && git push -u origin main --tags`).
  2. Never amend or force-push the `phase0-baseline` tag — it permanently marks the unmodified pre-upgrade state.
  3. Create a branch per implementation phase (e.g., `phase1/chrome-and-visual-polish`, `phase2/replay-and-security`).
  4. Verify `sha256sum` against the table below before every checkpoint commit so protected renderer files cannot drift silently.
  5. Tag each approved milestone (`phase1-done`, `phase2-done`, etc.) for instant rollback.

---

## 3. Protected Chart Renderer Checksums (Unchanged)

Every protected file was hashed before Phase 0 started and re-verified after all checks completed. All 14 match byte for byte:

| File | SHA-256 |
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

---

## 4. Runtime Toolchain & Disk

| Tool | Version / Status |
|---|---|
| Node.js | `v22.24.0` |
| npm | `10.9.9` |
| bun | `1.4.5` |
| git | `2.34.1` |
| tsx (global + local) | `/usr/local/bin/tsx` and `apex/node_modules/.bin/tsx` (`4.23.15`) |
| Python | `3.11.2` (`pip` / `ensurepip` / `playwright` / `PIL` absent) |
| Node Playwright (isolated `/tmp/pw`) | `1.66.1` |
| Chromium Headless Shell (`/tmp/pw-browsers`) | `161.0.8219.4` (rev `1260`) — launches cleanly; system shared libs present (`libnss3`, `libnspr4`, `libgbm`, `libdrm`, `libatk`, `libatk-bridge`, `libasound`, `libpango`, `libxkbcommon`) |
| Disk available | `378G` free on `/` and `/tmp` |

---

## 5. Lockfile Inspection & Dependency Installation

Neither lockfile was deleted or regenerated.

| File | Lockfile Version | Alignment with `package.json` |
|---|---|---|
| `apex/package-lock.json` | `3` | **Current & exact match** (includes `lightweight-charts: 5.2.1`, `pinets`, `dukascopy-node`, `ffmpeg-static`, `firebase`, `jose`, `fflate`, `mysql2`, `pg`, `ws`, `fake-indexeddb`, etc.) |
| `apex/bun.lock` | `2` | **Stale** — reflects the original base template only (contains `jszip: ^3.10.2`, missing `lightweight-charts`, `pinets`, `dukascopy-node`, `firebase`, etc.) |
| `apex/.npmrc` | — | Contains `legacy-peer-deps=true` (confirmed loaded via `npm --prefix apex config list`) |

### Installation Command & Output
```bash
npm --prefix apex ci --no-audit --no-fund
```
- **Exit code:** `0` (`added 367 packages in 16s`)
- **Warnings (non-fatal):**
  - 13 `EBADENGINE` warnings from `@firebase/*` (`@firebase/ai@3.1.0`, `@firebase/app@0.16.7`, `@firebase/auth@1.13.11`, `@firebase/firestore@4.20.0`, etc.) declaring `node >=24.12.0` while running on `node v22.24.0`.
  - 1 deprecation warning: `node-domexception@1.0.0`.
- **Git impact:** None (`git -C apex status --short` remained empty).

### Installed Top-Level Dependencies (`npm --prefix apex ls --depth=0`)

| Package | Installed Version | Group |
|---|---|---|
| `@google/genai` | `2.32.0` | dependencies |
| `@tailwindcss/vite` | `4.3.5` | dependencies |
| `@vitejs/plugin-react` | `6.3.1` | dependencies |
| `dotenv` | `17.4.2` | dependencies |
| `dukascopy-node` | `1.52.0` | dependencies |
| `express` | `4.22.3` | dependencies |
| `fflate` | `0.8.3` | dependencies |
| `ffmpeg-static` | `5.3.0` | dependencies |
| `firebase` | `13.4.0` | dependencies |
| `jose` | `6.3.0` | dependencies |
| `lightweight-charts` | `5.2.1` | dependencies (pinned exact) |
| `lucide-react` | `0.546.0` | dependencies |
| `motion` | `12.43.0` | dependencies |
| `mysql2` | `3.26.1` | dependencies |
| `pg` | `8.23.1` | dependencies |
| `pinets` | `0.13.1` | dependencies (**AGPL-3.0-only — unchanged**) |
| `react` | `19.3.1` | dependencies |
| `react-dom` | `19.3.1` | dependencies |
| `vite` | `8.4.1` | dependencies |
| `ws` | `8.23.1` | dependencies |
| `@types/express` | `4.17.25` | devDependencies |
| `@types/node` | `22.20.7` | devDependencies |
| `@types/pg` | `8.23.1` | devDependencies |
| `@types/react` | `19.3.3` | devDependencies |
| `@types/react-dom` | `19.3.0` | devDependencies |
| `@types/ws` | `8.18.2` | devDependencies |
| `autoprefixer` | `10.7.1` | devDependencies |
| `esbuild` | `0.25.12` | devDependencies |
| `fake-indexeddb` | `6.2.9` | devDependencies |
| `tailwindcss` | `4.3.5` | devDependencies |
| `tsx` | `4.23.15` | devDependencies |
| `typescript` | `7.0.2` | devDependencies |

---

## 6. Environment Limitations & Notes

1. **Python Playwright / Pillow absent:** System Python `3.11.2` ships without `pip`, `ensurepip`, `playwright`, or `PIL`, so the 8 existing `.py` test scripts in `poc/` cannot be executed directly via `python3`. Node Playwright `1.66.1` + Chromium `161.0.8219.4` work cleanly in `/tmp/pw` and `/tmp/pw-browsers` (outside `/apex/`).
2. **Ephemeral `/tmp/pw`:** `/tmp/pw` and `/tmp/pw-browsers` live outside the repo; if the container is recycled, rerun `npm --prefix /tmp/pw install --no-save playwright && PLAYWRIGHT_BROWSERS_PATH=/tmp/pw-browsers /tmp/pw/node_modules/.bin/playwright install chromium`.
3. **Node version vs Firebase:** `@firebase/*` packages warn about `node >=24.12.0` on Node `22.24.0`, though `npm ci`, `tsc`, Vite build, and all Node tests ran cleanly.
4. **Live Binance connectivity:** The real ApexChart app reached Binance endpoints directly during browser screenshot verification (live BTC price `~47,035–47,058`, matching the user-supplied screenshot price `47,020.88`).
