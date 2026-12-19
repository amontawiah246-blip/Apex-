# Round 19 — drawings inside indicator panes

- Every indicator / Pine sub-pane now has its own drawing layer (`DrawingsPrimitive` attached to that pane's first series), so drawings use the pane's own price scale (e.g. RSI 0–100).
- The pointer router detects the pane under the pointer (`paneAt`), converts y to pane-local, and the controller works in that pane (create, select, drag, handles, double-tap settings, text tool). A half-placed drawing stays in its pane.
- New drawings get `paneId` = the indicator's id (price pane stays `'main'`). Drawings are saved with the chart as before; if the indicator is removed they are hidden and return when it is added again.
- Magnet snapping is off in indicator panes (it snaps to candle OHLC).
- Test: `poc/e2e_pane_layer.py` (11 checks: create, paneId, RSI-scale anchors, painted only in the pane, select, drag, price pane unaffected, pane removal). Browser regression suite unchanged (84/98, same 14 known failures as round18).
- Still open: replay start hover line, indicator band fill, Pine linefill/polyline/table/plotcandle/plotbar/plotarrow styling, auto `input.*()` panel, optimisation/walk-forward/Monte Carlo, future plot offset, multi-colour overlay plots, Pine libraries.
