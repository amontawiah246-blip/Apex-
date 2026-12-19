# Round 18
- src/ui/PineInputsSheet.tsx: settings panel shows tooltips, dropdowns for numeric inputs with options=[...], a timeframe dropdown, a date/time picker for input.time, and a multi-line box for input.text_area.
- plotarrow() fix (src/engine/pineTsAdapter.ts, src/types/trading.ts, src/components/chart/lwc/overlayRenderer.ts): direction is now decided per bar (before, every arrow came out as an up-arrow below the bar), colorup/colordown are honoured, and arrow length follows minheight/maxheight.
- poc/e2e_plotarrow.py and poc/e2e_pane_drawing.py: Chromium (Playwright) tests with a mocked Binance feed. Run `npx vite --port=3000` first.
- Known, confirmed by test: drawings do not work in indicator panes (the drawing primitive is attached to the price pane only).
