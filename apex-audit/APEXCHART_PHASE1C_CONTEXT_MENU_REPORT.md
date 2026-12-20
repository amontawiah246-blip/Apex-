# ApexChart Phase 1C — Context Menu & Touch Long-Press Report

**Repository:** `/app/applet/apex` (`phase1c/drawing-ui-ux`, commit `738556c`)
**Status:** Complete & Verified (Desktop Right-Click + Mobile 500ms Stationary Long-Press)

---

## 1. Architecture & Input Handling

Chart and drawing context actions live in `src/components/chart/ChartContextMenu.tsx` and are coordinated by `src/components/chart/ChartPane.tsx` and `src/components/chart/chartCoordHelper.ts` without altering any file inside the protected `lwc/` renderer directory.

### Coordinate & Target Resolution (`resolveMenuAtPoint`)
1. `resolveChartCoords(...)` queries the active `LightweightChartCanvas` time-scale, price mapping, and pane bounding box (`paneRect`) via DOM geometry and `mapTimesToPixels`.
2. Converts `(clientX, clientY)` to pane-local coordinates `(px, py)` and extracts the exact chart `(time, price)` coordinate (`rawPoint`).
3. Calls `hitTestTopDrawing(...)` (respecting topmost Z-order and `drawingsHidden`) to determine `hitDrawingId`.
4. If the right-clicked / long-pressed drawing is not already part of a multi-selection, it is selected immediately; if it is part of a multi-selection, all selected IDs become the contextual target batch.

### Desktop vs. Mobile Presentation
- **Desktop (`>=600px`, `isTouch === false`):**
  - Renders a compact, viewport-clamped (`264px` wide) portal popover (`[data-testid="chart-context-menu"]`) positioned at the pointer cursor.
  - Supports full keyboard navigation (`ArrowDown`, `ArrowUp`, `Home`, `End`, `Enter`, and capture-phase `Escape`).
  - Pressing `Escape` uses capture-phase propagation control (`onCloseRef` + `e.stopPropagation()`) so closing the context menu never clears the selected drawing underneath.
- **Mobile Touch (`<600px` or `isTouch === true`):**
  - `ChartPane.tsx` tracks `onPointerDownCapture` (`pointerType !== 'mouse'`), cancels if movement exceeds `7px` or multi-touch occurs, and triggers at **500ms** (`longPressTimerRef`) to open the bottom sheet (`[data-testid="chart-context-menu-mobile"]`).
  - All mobile menu buttons enforce `min-h-[46px]` touch targets (verified `minH = 46px >= 44px` in Chromium mobile emulation).

---

## 2. Context Actions Matrix

| Target Context | Available Actions |
| :--- | :--- |
| **Single Drawing Hit** | `Settings…`, `Add Text… / Edit Text…` (for shapes/notes), `Copy (Ctrl+C)`, `Duplicate (Ctrl+D)`, `Group…` / `Remove from Group`, `Lock` / `Unlock`, `Hide`, `Bring to Front`, `Send to Back`, `Add Alert on <Tool>…`, `Remove (Del)` (disabled if locked) |
| **Multi-Selection Hit** | `Copy Selected (N)`, `Duplicate Selected (N)`, `Group Selection` / `Ungroup Selection`, `Lock Selected` / `Unlock Selected`, `Hide Selected`, `Bring to Front`, `Send to Back`, `Remove Selected (unlocked count)` |
| **Chart Canvas Section (Always Present)** | `Paste (N drawings) Ctrl+V` (when clipboard populated), `Add Alert at <Price>…`, `Horizontal Line at <Price>`, `Copy Price (<Price>)`, `Reset Chart View`, `Hide All Drawings` / `Show All Drawings`, `Lock All Drawings` / `Unlock All Drawings`, `Object Tree…`, `Chart Settings…` |

---

## 3. Verified Real-Bug Fixes During E2E

1. **Modal Keyboard Isolation:** Fixed `ChartContextMenu`'s `Escape` handler to listen in capture phase with `onCloseRef` so `Escape` closes the menu without leaving its `z-[95]` backdrop in the DOM or clearing selection underneath.
2. **Unambiguous Modal Attributes:** Split mobile (`data-testid="chart-context-menu-mobile"`) and desktop (`data-testid="chart-context-menu"`) test identifiers while keeping `role="menu"` / `role="menuitem"` ARIA compliance on both.
