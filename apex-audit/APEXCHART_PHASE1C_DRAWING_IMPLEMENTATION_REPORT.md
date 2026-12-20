# ApexChart Phase 1C — Drawing System Implementation Report

**Repository:** `/app/applet/apex` (`phase1c/drawing-ui-ux`, commit `738556c`)
**Predecessor Baseline:** `623c738` (Phase 1B), `7a07599` (Phase 1A), `8880118` (`phase0-baseline`)
**Status:** Complete & Verified (TypeScript clean, 122 unit tests passing, 21/21 Playwright Chromium E2E checks passing)

---

## 1. Executive Summary

Phase 1C upgrades ApexChart's drawing lifecycle from a single-object interaction model into a complete TradingView-class drawing architecture without touching any protected renderer files (`src/components/chart/LightweightChartCanvas.tsx` and `src/components/chart/lwc/*`).

Key capabilities delivered:
1. **Multi-Selection & Group Dragging (`Shift+Click`, `Ctrl/Cmd+A`, Object Tree `Shift`/`Ctrl+Click`):**
   - Selecting multiple drawings displays an SVG dashed `#2962FF` bounding overlay (`[data-testid="multiselect-overlay"]`) and a floating batch action bar (`[data-testid="multiselect-toolbar"]`) supporting Group, Ungroup, Copy, Duplicate, Lock/Unlock, Hide, and Delete.
   - Moving any selected drawing on the canvas translates every unlocked drawing in the active multi-selection synchronously by the same `(dt, dp)` delta (`isWholeDrawingTranslation` + `translateDrawing`).
2. **Clipboard & Cloning (`Ctrl/Cmd+C`, `Ctrl/Cmd+V`, `Ctrl/Cmd+D`):**
   - Deep-clones mutable point coordinates, `fibLevels`, `tableData`, and `style` into an explicit multi-drawing clipboard buffer (`cloneDrawingsBatch`) with non-colliding IDs (`nextDrawingId`) and incremented Z-order.
   - Supports cursor-targeted Paste from the context menu (`targetPoint`) and offset duplication on keyboard/toolbar duplicate.
3. **Unified Undo / Redo Across Drawings & Groups (`Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z`, `Ctrl/Cmd+Y`):**
   - Both `slot.drawings` and `slot.drawingGroups` are snapshotted atomically on every add, edit, move, clone, reorder, group, ungroup, and delete via `commitDrawingsWithUndo`.
4. **Border Visibility Control & Custom Drawing Names:**
   - Added `DrawingStyle.showBorder?: boolean`, `DrawingObject.name?: string`, and `DrawingObject.groupId?: string` (`src/types/trading.ts`).
   - Added live Border checkbox toggling (`showBorder`) and custom **Name** input inside `DrawingSettingsDialog.tsx` with accessible `role="dialog"` semantics so global shortcuts stay suspended while editing properties.
   - Updated `drawingRenderer.ts` so rectangular/shape borders respect `d.style.showBorder !== false` during canvas painting while preserving background fills and resize handles.
5. **Quick Duplicate & Lock Controls in `DrawingEditor.tsx`:**
   - Single-drawing floating toolbar now surfaces one-click **Duplicate (`Ctrl+D`)**, **Lock/Unlock**, **Settings**, and **Remove (`Del`)** buttons, plus deep-tab support (`settingsRequest.tab`) for context menu **"Add Text… / Edit Text…"** actions.
6. **Persistent Backward-Compatible Schema (`src/utils/storage.ts`):**
   - Workspace hydration normalizes `drawingGroups`, `recentTools`, and `drawingGroupsBySymbol` with safe defaults so pre-Phase-1C workspaces load and persist losslessly.
   - Symbol switching preserves per-symbol `drawingGroupsBySymbol` alongside `drawingsBySymbol`.

---

## 2. Modified & Created Files (Drawing System)

| File | Role | Key Additions |
| :--- | :--- | :--- |
| `src/types/trading.ts` | Core type definitions | `DrawingStyle.showBorder`, `DrawingObject.name`, `DrawingObject.groupId`, `DrawingGroup`, `ChartSlotConfig.drawingGroups`, `WorkspaceState.recentTools`, `WorkspaceState.drawingGroupsBySymbol` |
| `src/utils/drawingOps.ts` | Pure drawing & group operations | `nextDrawingId`, `getDrawingDisplayName`, `isWholeDrawingTranslation`, `translateDrawing`, `cloneDrawing`, `cloneDrawingsBatch`, `createDrawingGroup`, `ungroupDrawings`, `assignDrawingsToGroup`, `removeDrawingsWithGroupCleanup`, `cleanupEmptyGroups`, `bringZOrder`, `reorderDrawingsByZ`, `drawingGroupState`, `filterObjectTree`, `pushRecentTool` |
| `src/utils/storage.ts` | Persistence & hydration | Hydrates `drawingGroups`, `recentTools`, and `drawingGroupsBySymbol` cleanly in `createDefaultWorkspace` & `hydrateWorkspace` |
| `src/components/chart/drawingRenderer.ts` | Canvas drawing painting | Respects `d.style.showBorder !== false` on box/shape stroke rendering |
| `src/components/chart/DrawingSettingsDialog.tsx` | Drawing properties modal | Added `Name` text input (`aria-label="Drawing name"`), `Border` visibility toggle (`showBorder`), `role="dialog"` accessibility |
| `src/components/chart/DrawingEditor.tsx` | Floating toolbar for 1 drawing | Quick `Duplicate (Ctrl+D)`, `Lock`/`Unlock`, `Settings`, `Remove (Del)`, and `tab` routing via `settingsRequest` |
| `src/components/chart/chartCoordHelper.ts` | Coordinate projection utility | Maps between DOM client pixels and chart `(time, price)` points + hit-testing outside the protected canvas bundle |
| `src/components/chart/ChartPane.tsx` | Pane interaction coordinator | Multi-selection state integration, `Shift+Click` selection toggle, multi-select SVG highlight boxes, batch action bar, multi-drawing drag translation |
| `src/App.tsx` | Global controller | Unified undo/redo stack for drawings + groups, clipboard copy/paste/duplicate, global keyboard shortcuts (`Ctrl/Cmd+K/Z/Y/C/V/D/A`, `Delete/Backspace`, `Escape`, `M`, `Alt+T/H/V/F/R/L/S/B`), MRU `recentTools` tracking |
