# ApexChart — Phase 0 Change Log

**Date:** 2026-12-19  
**Policy:** Strict Phase 0 stop condition honored — zero feature implementations, zero visual redesigns, zero renderer changes, zero Pine/licensing edits.

---

## 1. Changes Made Inside `/app/applet/apex`

| Action | Details | Source Files Modified |
|---|---|---|
| Initialized local Git repository | `git -C apex init -b main`, committed all 208 unmodified files (`888011847c01125f5def71d392eeeea1be3790bc`), tagged `phase0-baseline` | **None** (`.git/` only) |
| Installed dependencies | `npm --prefix apex ci --no-audit --no-fund` (`367 packages`, exit `0`) using untouched `package-lock.json` and `.npmrc` (`legacy-peer-deps=true`) | **None** (`node_modules/` is gitignored) |
| Lockfiles | `package-lock.json` and `bun.lock` **untouched** (neither deleted nor regenerated) | **None** |
| Protected renderer (`LightweightChartCanvas.tsx`, `lwc/*`) | Verified unchanged via SHA-256 before and after every step (14/14 exact matches) | **None** |
| Pine engine & licensing (`pinets`, `THIRD_PARTY_NOTICES.md`, `poc/unit.test.ts`) | Verified unchanged; 2 pre-existing `attributionLogo` failures documented without suppression | **None** |

---

## 2. Artifacts Created Outside `/app/applet/apex`

| Path | Purpose |
|---|---|
| `/app/applet/backups/apex-phase0-original-backup-20261219.tar.gz` | Complete recoverable backup (`4.7M`, SHA-256 `d1037edab3577bfd8e6779f908586415923335c57142233f0de2a66b8b48df58`) |
| `/app/applet/apex-audit/APEXCHART_PHASE0_ENVIRONMENT_REPORT.md` | Backup, Git, checksums, lockfiles, installed dependency versions, toolchain |
| `/app/applet/apex-audit/APEXCHART_PHASE0_BASELINE_TEST_REPORT.md` | Exact baseline results across `tsc`, Vite/esbuild build, all 24 TS/MTS suites, and `attributionLogo` investigation |
| `/app/applet/apex-audit/APEXCHART_PHASE0_BROWSER_VERIFICATION_REPORT.md` | Native Python Playwright status, Node Playwright LWC harness results, live screenshot inventory, supplied reference analysis |
| `/app/applet/apex-audit/APEXCHART_PHASE0_CHANGE_LOG.md` | This file |
| `/app/applet/apex-audit/phase0-screenshots/*.png` (12 PNG files, `2.0M` total) | Real headless Chromium baseline screenshots across harness, desktop/mobile, dark/light, Pine SMC overlays, and Long/Short R:R drawings |
| `/tmp/pw` & `/tmp/pw-browsers` | Ephemeral Node Playwright `1.66.1` + Chromium `161.0.8219.4` (isolated outside `/apex/`) |

Temporary build outputs (`/tmp/apex-phase0-dist` and `/tmp/apex-phase0-server.js`) were deleted after verification.

---

## 3. Exact Stop Condition Check

- `git -C apex status --short`: **empty (clean working tree at `phase0-baseline`)**
- Production code modifications in `/apex/`: **0**
- Ready for user review and approval of **Phase 1**.
