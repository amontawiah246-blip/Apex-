# ApexChart Drawing Engine Forensic Audit

**Audit Date:** 2026-12-18  
**Protected Renderer Rule:** All drawing upgrades integrate through `lwc/drawingPrimitive.ts` (`DrawingsPrimitive` + `ISeriesPrimitive`) without replacing `LightweightChartCanvas.tsx`.

---

## 1. Current ApexChart Drawing Engine Inventory

ApexChart already possesses one of the broadest drawing type inventories of the five codebases inspected: **93 `DrawingToolType` entries** defined in `apex/src/types/trading.ts:128–226`.

| Layer | File | Lines | Current Role |
|---|---|---|---|
| Type Definitions | `apex/src/types/trading.ts` | 916 | `DrawingToolType` (93 types), `AnchorPoint { time, price }`, `DrawingStyle`, `DrawingTemplate`, `DrawingObject` |
| Capabilities Registry | `apex/src/components/chart/drawingCapabilities.ts` | 161 | `toolSpec(type)` drives floating toolbar + settings dialog dynamically |
| Defaults & Remembered Look | `apex/src/components/chart/drawingDefaults.ts` | 161 | Per-tool defaults + `localStorage` persistence (`apexchart_drawing_looks_v1`) |
| Fib / Gann Levels | `apex/src/components/chart/drawingLevels.ts` | 68 | Dedicated level sets for 14 Fib/Gann/Pitchfan tools |
| Shared Geometry | `apex/src/components/chart/drawingGeometry.ts` | 515 | Pure geometry shared by paint and hit-testing |
| Handles / Constraints | `apex/src/components/chart/drawingHandles.ts` | 198 | `ANGLE_LOCK_TOOLS`, `canStraighten`, `isPositionTool` |
| Tool Renderer & Hit Test | `apex/src/components/chart/drawingRenderer.ts` | 1,871 | Canvas 2D tool-specific drawing + hit testing |
| LWC Primitive Bridge | `apex/src/components/chart/lwc/drawingPrimitive.ts` | 253 | Maps UTC ms → fractional bar logical index so drawings survive gaps & future projection |
| Gesture Controller | `apex/src/components/chart/lwc/drawingController.ts` | 722 | Placement, selection, drag, handles, brush, paths, ruler, zoom box, magnet |
| Touch/Mouse Router | `apex/src/components/chart/lwc/pointerRouter.ts` | 359 | Arbitrates gestures between drawings, trade lines, and chart scroll/pinch |
| State & Undo/Redo | `apex/src/App.tsx:410–590` | Coupled | `undoStack`, `redoStack`, `drawingsBySymbol`, `openObjectTree` |

---

## 2. Requested Tool Matrix vs Current State

| Requested Tool | ApexChart Status (`drawingCapabilities.ts` / `trading.ts`) | `klinechart-ui-core` (Apache-2.0) | `OpenBar` (MIT) | `degenview` (GPL-3.0, spec only) |
|---|---|---|---|---|
| Trendline | Present (`trendline`) | Present | Present | Spec |
| Horizontal line | Present (`hline`, `hray`) | Present | Present | Spec |
| Vertical line | Present (`vline`) | Present | Present | Spec |
| Ray | Present (`ray`) | Present (`ray.ts`) | Present | Spec |
| Extended line | Present (`extended`) | Present | Present | Spec |
| Parallel channel | Present (`channel`, `flat_top_bottom`, `disjoint_channel`) | Present (`parallelChannel.ts`) | Present | Spec |
| Regression channel | Present (`regression_trend`) | Not standalone | Present | Spec |
| Fibonacci retracement | Present (`fib_retracement`) | Present (`fibRetracement.ts`) | Present | Spec (`fibonacci-gann-tools.md`) |
| Fibonacci extension | Present (`fib_extension`) | Present (`fibonacciExtension.ts`) | Present | Spec |
| Fibonacci fan | Present (`speed_fan`, `pitchfan`) | Present (`fibonacciSpeedResistanceFan.ts`) | — | Spec |
| Fibonacci arcs | Present (`speed_arcs`, `fib_circles`, `fib_spiral`) | Present (`fibonacciCircle.ts`, `fibonacciSpiral.ts`) | — | Spec |
| Gann tools | Present (`gann_box`, `gann_square`, `gann_square_fixed`, `gann_fan`) | Present (`gannBox.ts`, `gannFan.ts`) | — | Spec |
| Elliott wave tools | Present (`elliott_impulse`, `correction`, `triangle`, `double`, `triple`) | Present (`elliottWave.ts`, `fiveWaves.ts`, `threeWaves.ts`, `eightWaves.ts`) | — | Spec |
| Brush / freehand | Present (`brush`, `highlighter`, `polyline`, `path`) | Present (`brush.ts`) | Present | Spec |
| Text annotations | Present (`text`, `anchored_text`, `note`, `callout`, `comment`, `signpost`, `price_label`, `price_note`) | Present | Present | Spec |
| Rectangles | Present (`rect`, `rotated_rect`) | Present (`rect.ts`) | Present | Spec |
| Circles | Present (`circle`, `ellipse`, `arc`) | Present (`circle.ts`) | — | Spec |
| Price range measurement | Present (`price_range`, `price_date_range`) | Present (`measure.ts`) | `measure.go` | Spec |
| Date range measurement | Present (`date_range`) | Present (`measure.ts`) | `measure.go` | Spec |
| Long / Short position | Present (`long_position`, `short_position`, trade dialog) | Present (`longPosition.ts`, `shortPosition.ts`) | Present | Spec |
| Anchored VWAP | Present (`anchored_vwap`) | Indicator only | Present (`avwap.go`) | Spec |
| Volume profile drawings | Present (`fixed_vp`, `anchored_vp`) | Not as drawing | Profile overlay | Spec |

*Important Caveat:* Presence of a tool identifier in `DrawingToolType` and `drawingCapabilities.ts` does **not** verify pixel accuracy or edge-case math on the real Lightweight Charts canvas. Several tools still require automated geometry and coordinate-persistence tests across timeframe switches and zoom levels (per `APEXCHART_DEVELOPMENT_STATE.md`).

---

## 3. Interaction & Workflow Feature Audit

| Capability | Current ApexChart Status | Gap & Upgrade Recommendation |
|---|---|---|
| Accurate mouse + touch interaction | Strong (`pointerRouter.ts` + `drawingController.ts`, mobile crosshair placement) | Real-device iPhone/Safari pinch vs drawing drag verification needed. |
| Single selection, dragging, resizing, editing | Present (`DrawingEditor.tsx`, `DrawingSettingsDialog.tsx`) | Extract selection logic out of `App.tsx` into a dedicated `drawingStore`. |
| **Multi-selection** | **MISSING** (grep found no `selectedIds` / `multiSelect` handling) | Add `selectedIds: string[]`, Shift+click toggle, marquee box selection, and group drag/delete/lock. |
| **Copy & Paste / Duplicate** | **MISSING** (no `copyDrawing` / `pasteDrawing` clipboard command) | Add internal JSON clipboard + Ctrl/Cmd+C / V / D with smart time/price offset and cross-slot paste. |
| Lock / unlock & Hide / show | Supported per object in types/editor | Add bulk actions (Lock all / Hide all / Unlock selected) and keyboard shortcuts. |
| Undo / Redo | Present in `App.tsx:410–429` (`undoStack`/`redoStack` scoped to `{ slotId, drawings }`) | Refactor into command-based history store (adapted from Apache-2.0 `klinechart-ui-core/src/core/headless/provider/undoRedoStore.ts`) with depth limit and coalesced drag frames. |
| Drawing templates | Present (`drawingTemplates` + `TemplateNameDialog.tsx`) | Add per-tool named preset import/export and default-reset verification. |
| Object tree | Present (`openObjectTree` in `App.tsx:559` + `AnalysisHubSheet.tsx`) | Upgrade into dockable desktop sidebar / drawer with z-order drag reordering, folders/groups, visibility/lock toggles, and search. |
| Timeframe / symbol / zoom / replay persistence | Anchors use `{ time, price }` UTC ms via `timeToLogicalIndex`; saved per `provider:symbol` in `drawingsBySymbol` | Add dedicated unit tests verifying coordinate invariance across timeframe changes, session gaps, replay cutoffs, and resize events (plus non-bar-anchored tools like `fib_time_zone` which require bar-count arithmetic rather than raw calendar ms). |

---

## 4. Recommended Architecture Without Touching Protected Renderer

1. Create `src/engine/drawing/drawingStore.ts`: headless reducer/store owning `drawingsBySymbol`, `selectedIds`, clipboard, z-order, groups, lock/hide, and bounded undo/redo command stack.
2. Create `src/engine/drawing/shortcuts.ts`: keyboard bindings (Delete, Ctrl/Cmd+Z/Y/C/V/D, Shift-drag angle snap, Esc cancel) adapted from `klinechart-ui-core`'s `useHotkeys.ts` (Apache-2.0).
3. Keep `lwc/drawingPrimitive.ts` strictly as a passive paint adapter receiving `{ drawings, selectedIds, draft }` — **zero changes to `LightweightChartCanvas.tsx` rendering logic**.
4. Benchmark `fixed_vp` / `anchored_vp` and `anchored_vwap` math against MIT `OpenBar/work/avwap.go` and verify Fib/Gann anchor behavior against the documented TradingView specs summarized in `degenview/docs/fibonacci-gann-tools.md` (clean-room check only).
