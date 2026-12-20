# ApexChart Phase 1C — UI/UX Audit & Polish Report

**Repository:** `/app/applet/apex` (`phase1c/drawing-ui-ux`, commit `738556c`)
**Audit Basis:** Direct source inspection + 9 Chromium Desktop (`1440x900`, dark & light) and Mobile Touch (`390x844`) screenshots (`/apex-audit/phase1c-screenshots/01..09.png`)

---

## 1. Visual Design System Compliance

1. **Color & Surface Contrast:**
   - Verified crisp surface hierarchy across both dark mode (`01–05`, `07`) and light mode (`06`, `08`, `09`): cobalt-blue `#2962FF` active states, `#F23645` danger actions (`Remove`, `Delete`), sharp borders (`border-line`), and legible typography over candlesticks without heavy dark-tint muddying.
2. **Vector Glyphs Over Generic Fallbacks:**
   - Upgraded `DrawingToolbar.tsx` and `MobileDrawingsSheet.tsx` to render bespoke `<ToolIcon />` vector glyphs across all left-rail groups, flyout lists, floating favorites, Object Tree rows, and all 70+ tools in the mobile drawing picker.
3. **Live Active Tool & MRU Synchronization:**
   - Triggering a tool via keyboard shortcut (`Alt+T`, `Alt+F`, etc.), Quick Search, or Mobile Sheet updates `lastToolPerGroup` on the desktop rail immediately and prepends the tool to the **Recent Tools** MRU strip (`recentTools`, capped cleanly and persisted in workspace storage).
4. **Quick Tool Search & Keyboard Shortcut Discovery:**
   - Added Quick Search (`Search` button in left rail, `aria-label="Search drawing tools"`) with live filtering by tool name/ID/category, Recent Tools icon bar at the top of the popover, and right-aligned `<kbd>` shortcut badges (`Alt+T`, `Alt+H`, `Alt+V`, `Alt+F`, `Alt+R`, `Alt+L`, `Alt+S`, `Alt+B`).
5. **Touch Ergonomics (`>= 44px`):**
   - Verified mobile Context Bottom Sheet menu rows render at `46px` minimum height (`min-h-[46px]`), Object Tree drawer uses full-width touch rows (`Mobile Trend`), and Floating Favorites / Action bars fit cleanly within `390px` viewports without horizontal overflow clipping.

---

## 2. Screenshot Evidence Review

| Screenshot | Viewport / Theme | Verified Visual Checks |
| :--- | :--- | :--- |
| `01_desktop_draw_tools.png` | 1440×900 Dark | 5 placed tools (Trendline, HLine, Rectangle, Fib Retracement, Long Position), Phase 1B R:R badges preserved, crisp vector icons |
| `02_drawing_settings_border.png` | 1440×900 Dark | `Name: Demand Zone`, `Border` unchecked (swatch disabled cleanly), `Background` checked, dark modal contrast |
| `03_multiselect_overlay.png` | 1440×900 Dark | `#2962FF` dashed SVG bounds on both Fib & borderless Demand Zone; top batch toolbar (`2 selected`); synchronized cobalt selection rows in Object Tree |
| `04_object_tree_desktop.png` | 1440×900 Dark | Collapsible `Group 1 (2)` folder with indented children, inline-renamed `Key Support`, clean Z-order & toggle icons |
| `05_context_menu_desktop.png` | 1440×900 Dark | Chart right-click menu showing live price (`46,768.94`), contextual `Paste (2 drawings) Ctrl+V`, quick alert & HLine placement |
| `06_desktop_light_context.png` | 1440×900 Light | Drawing-specific context menu (`HORIZONTAL LINE`), clean light surfaces, crisp dividers & danger item contrast |
| `07_toolbar_search_recent.png` | 1440×900 Dark | Quick Search popover with Recent Tools row, star toggles, and `<kbd>` shortcut hints |
| `08_mobile_context_sheet.png` | 390×844 Light Touch | 500ms stationary long-press bottom sheet with drag handle, price header, and `46px` touch targets |
| `09_mobile_object_tree.png` | 390×844 Light Touch | Mobile Object Tree drawer showing search filter, EMA indicator, and `Mobile Trend` row |
