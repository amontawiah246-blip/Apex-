# ApexChart Phase 1C — Object Tree Report

**Repository:** `/app/applet/apex` (`phase1c/drawing-ui-ux`, commit `738556c`)
**Status:** Complete & Verified (Desktop Right Rail + Mobile Bottom Sheet Drawer)

---

## 1. Architecture Overview

The Object Tree (`src/components/panels/ObjectTreePanel.tsx`) has been upgraded from a flat, read-heavy indicator list into an interactive TradingView-style scene hierarchy integrated inside `RightPanel.tsx` (`tab === 'objects'`). Both Desktop (`290px` right panel) and Mobile (`<600px` `84dvh` bottom sheet drawer) share `<ObjectTreePanel />` and receive identical real-time updates from `ChartPane` and `App.tsx`.

---

## 2. Implemented Capabilities

1. **Hierarchical Grouping (`DrawingGroup` Folders):**
   - Multi-selected drawings or all drawings on a chart can be grouped into collapsible folders (`Group 1`, `Group 2`, …).
   - Group rows display the folder name + member count (`Group 1 (2)`), expand/collapse chevrons, group-wide **Lock/Unlock**, **Show/Hide**, **Ungroup**, **Inline Rename**, and **Delete Group Drawings** controls.
   - Empty groups are automatically pruned (`cleanupEmptyGroups`) when all members are deleted or moved out.
2. **Search & Instant Filtering:**
   - Top search input (`aria-label="Filter object tree"`) filters both individual drawings (by display name, custom label, annotation text, or tool type) and folders (showing matching folders and matching members inside them).
   - Non-empty queries temporarily auto-expand collapsed groups containing matches so hits are never hidden.
3. **Inline Rename (Double-Click or Action Icon):**
   - Double-clicking a drawing or folder title—or clicking its pencil button—switches the row into a focused inline `<input>` supporting `Enter` to commit, `Escape` to cancel, and blur-commit without accidentally triggering row selection.
4. **Z-Order Stack Management & Drag-and-Drop:**
   - Displays layers from highest Z to lowest Z (matching TradingView visual stacking).
   - Every row includes explicit **Move up (bring forward)** and **Move down (send backward)** controls (`bringZOrder`) plus HTML5 drag-and-drop reordering (`reorderDrawingsByZ`), drag-into-group, and drag-out-to-root (`assignDrawingsToGroup`).
5. **Bidirectional Chart Synchronization:**
   - Clicking a drawing on the chart highlights its row in the Object Tree and smoothly scrolls it into view (`scrollIntoView({ block: 'nearest' })`).
   - Clicking a row selects that drawing on the chart; `Shift+Click` performs range selection across visible tree items (`flatVisibleIds`), and `Ctrl/Cmd+Click` toggles individual drawings in multi-selection.
   - Clicking a group folder selects all member drawings simultaneously.
6. **Batch Selection Toolbar & Row Ergonomics:**
   - When `>= 1` items are selected, a compact cobalt-tinted summary bar offers **Group / Ungroup**, **Duplicate**, **Lock/Unlock**, **Show/Hide**, and **Delete**.
   - During E2E testing, an overlapping click-stealing bug caused by invisible `opacity-0` row buttons inside a `290px` rail was caught and fixed by giving row actions fixed `16x16` (`w-4 h-4`) non-shifting footprints and `min-[600px]:invisible min-[600px]:group-hover:visible` for `Rename` and `Settings`, ensuring >58% of every row's left area remains reliably clickable.
7. **Live Indicator Toggles:**
   - Active indicators remain listed above Drawings with per-indicator color dots, parameter summaries, visibility toggles, and removal actions.

---

## 3. Verified Behavior

- Multi-select in Object Tree (`ControlOrMeta+Click`) activates multi-select bounding boxes on canvas.
- Creating groups, searching by custom drawing name (`Demand`), inline renaming (`Key Support`), forward/backward Z-order swaps, locking, hiding, and batch deletion persist across timeframe changes and full browser reloads.
- Accessible from both Desktop right tab rail (`[aria-label="Object Tree"]`) and Mobile Context Sheet (`Object Tree…`).
