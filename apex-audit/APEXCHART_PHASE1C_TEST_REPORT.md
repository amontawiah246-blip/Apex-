# ApexChart Phase 1C — Test & Verification Report

**Repository:** `/app/applet/apex` (`phase1c/drawing-ui-ux`, commit `738556c`)
**Result:** **ALL CHECKS PASSED** (0 TypeScript/lint errors, 122/122 unit tests passing, 21/21 Playwright Chromium E2E workflows passing, clean Vite production build)

---

## 1. Static Type-Checking, Lint & Build

| Check | Command / Tool | Result |
| :--- | :--- | :--- |
| TypeScript (`tsc --noEmit`) | `npm --prefix apex run lint` & `lint_applet` | **PASS** (0 errors) |
| Production Bundle Build | `compile_applet` (`vite build` — 2,210 modules) | **PASS** (clean build) |

---

## 2. Unit & Integration Test Suites (122 / 122 Passed)

| Suite | File | Passed / Failed |
| :--- | :--- | :--- |
| Phase 1C Drawing System | `apex/poc/drawing-system.test.mts` | **7 / 0** |
| Phase 1A Replay & Paper Trading Isolation | `apex/poc/paper-replay.test.mts` | **14 / 0** |
| Phase 1B Visual Polish | `apex/poc/visual-polish.test.mts` | **10 / 0** |
| Watchlist Ordering | `apex/poc/watchlist-order.test.ts` | **14 / 0** |
| Drawing Controller | `apex/poc/controller.test.ts` | **59 / 0** |
| Chart Overlays & Time Mapping | `apex/poc/overlay.test.ts` | **18 / 0** |
| **Total Automated Unit Tests** | **All 6 suites** | **122 / 0 (100% Pass)** |

### Phase 1C Unit Test Coverage (`poc/drawing-system.test.mts`)
1. `isWholeDrawingTranslation` distinguishes full translation from single-anchor resize.
2. `cloneDrawing` and `cloneDrawingsBatch` deep-clone nested mutable fields (`points`, `fibLevels`, `tableData`, `style`) and increment Z-order.
3. `createDrawingGroup`, `assignDrawingsToGroup`, `ungroupDrawings`, and lock-safe `removeDrawingsWithGroupCleanup` preserve locked drawings and prune empty groups automatically.
4. `bringZOrder` and `reorderDrawingsByZ` maintain deterministic stacking order.
5. `getDrawingDisplayName` and `filterObjectTree` match custom names, annotation text, and folder names.
6. `pushRecentTool` ignores utility tools (`cursor`, `crosshair`, `eraser`, `zoom_in`, `ruler`) and enforces MRU deduplication + cap.
7. `hydrateWorkspace` backward-compatibly initializes `drawingGroups`, `recentTools`, and `drawingGroupsBySymbol`.

---

## 3. End-to-End Chromium Browser Verification (21 / 21 Passed)

Executed via Playwright Chromium (`1440x900` Desktop Dark/Light + `390x844` Mobile Touch with synthetic 500ms stationary pointer hold and mocked Binance REST endpoints):

| ID | Workflow Tested | Outcome |
| :--- | :--- | :--- |
| `T1` | Shortcut placement (`Alt+T/H/R/F/L`) for 5 tools + Recent Tools MRU tracking | **PASS** (`count=5`) |
| `T2` | `DrawingSettingsDialog` custom name (`Demand Zone`) & Border toggle (`showBorder=false`) persistence | **PASS** |
| `T3` | Multi-selection (`ControlOrMeta+Click` in Object Tree) triggers SVG bounding overlay + batch bar | **PASS** (`selCount=2`) |
| `T3b` | `Ctrl+C` / `Ctrl+V` clipboard copy & paste adds cloned drawings | **PASS** (`count=7`) |
| `T3c` | `Ctrl+D` batch duplicate | **PASS** (`count=9`) |
| `T3d` | `Delete` removes selected drawings | **PASS** (`count=7`) |
| `T3e` | `Ctrl+Z` undo restores deleted drawings | **PASS** (`count=9`) |
| `T3f` | `Ctrl+Shift+Z` redo reapplies delete | **PASS** (`count=7`) |
| `T4a` | Grouping selection creates persisted `DrawingGroup` (`Group 1`) | **PASS** (`groups=1`) |
| `T4b` | Object Tree search filter isolates matching rows cleanly | **PASS** (`filteredRows=2`) |
| `T4c` | Forward/Backward Z-order reordering updates drawing stack | **PASS** |
| `T4d` | Inline rename (`Key Support`) persists in Object Tree | **PASS** |
| `T5a` | Desktop right-click Context Menu -> `Horizontal Line at <Price>` places & persists line | **PASS** (`count=8`) |
| `T5b` | Light mode switch + drawing-specific right-click menu + capture-phase `Escape` close | **PASS** |
| `T6` | Full browser reload persistence preserves drawings & groups | **PASS** |
| `T6b` | Timeframe switch (`15m -> 1h`) retains all drawings & groups | **PASS** |
| `T7` | Quick Tool Search filters `Fib` tools & displays `Alt+F` shortcut badge | **PASS** |
| `T8` | Desktop runtime zero console/page errors | **PASS** (`console=0, page=0`) |
| `M1` | Mobile 500ms stationary touch long-press opens Context Bottom Sheet (`>=44px` hitboxes) | **PASS** (`minH=46px`) |
| `M2` | Mobile Object Tree drawer opens cleanly from Context Sheet | **PASS** |
| `M3` | Mobile runtime zero console/page errors | **PASS** (`console=0, page=0`) |
