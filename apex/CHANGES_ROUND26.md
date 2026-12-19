# Round 26 – chart keeps your zoom, replay bar replaces the tab bar

## Zoom / position stays
- New `src/components/chart/lwc/savedView.ts`: stores your bar width + right margin (localStorage `apex.chartView.v1`).
- `LightweightChartCanvas.tsx`: saved on every manual zoom/pan/pinch/wheel; applied whenever a new series starts
  (timeframe change, symbol change, replay start / cut / jump). Only the reset-view button clears it.
- Scrolling back into history is not carried to a new symbol/timeframe (times differ): zoom is kept, view starts at the latest candle.

## Replay layout (phone)
- Tapping replay hides the bottom tab bar; the replay controls take its place. The symbol/timeframe panel is untouched.
- Closing replay removes the bar and the tab bar returns. Desktop keeps the floating bar.

## Tests
- `npm run test:view`; browser test `poc/e2e_zoom_persist_mobile.py` (app on :3000): zoom survives timeframe change, replay start, cut, exit.
