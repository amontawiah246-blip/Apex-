# ApexChart Phase 1C — Remaining Issues & Recommendations

**Repository:** `/app/applet/apex` (`phase1c/drawing-ui-ux`, commit `738556c`)
**Status:** Phase 1C Complete; items below are scoped cleanly outside Phase 1C boundaries.

---

## 1. Known Limitations & Non-Blocking Items

1. **Box / Marquee Drag Selection on Canvas:**
   - Multi-selection currently works via `Shift+Click` on canvas drawings, `Ctrl/Cmd+A` select-all, Object Tree `Shift+Click` range select, and Object Tree `Ctrl/Cmd+Click` toggle.
   - Rectangular canvas marquee drag selection was intentionally left out of the protected `lwc/pointerRouter.ts` layer because unmodified left-drag is reserved for chart panning and `Shift+Drag` is bound to the TradingView-style Ruler measurement tool.
2. **Chart-Level Sub-Pane Context Menu Actions:**
   - Right-click context menus operate across main-pane coordinates (`rawPoint`) and drawing hit-tests cleanly; sub-pane indicator-specific right-click actions (such as "Remove RSI" directly on the oscillator sub-pane background) currently open via the per-subpane legend action bar rather than the canvas context menu.
3. **Sync-Drawings Replay Interaction Scope:**
   - Cross-slot drawing sync (`workspace.sync.drawings`) synchronizes drawings across live slots; Phase 1A replay isolation prevents cross-slot contamination during Bar Replay sessions.
4. **Future Scope (Deferred Beyond Phase 1C):**
   - **Pine Script v5/v6 Execution Parity & Strategy Backtester Enhancements** (Phase 1D/subsequent phases): advanced Pine builtins (`request.security`, array/matrix extensions, strategy order fill realism) remain queued outside Phase 1C.
   - **Workspace Cloud Sync / Account Backend** (optional user-requested phase): currently storage is browser-local (`localStorage` + `IndexedDB` with 700ms debounced flush).
