/**
 * What the chart renderer (Lightweight Charts) can do. UI that depends on a missing capability is
 * HIDDEN rather than left as a control that does nothing. Flip a flag only when the feature works.
 */
export interface ChartCapabilities {
  /** Creating/selecting/dragging drawings (DrawingToolbar, favorites bar). */
  drawingTools: boolean;
  /** DrawingEditor floating bar (needs previewDrawing/straighten). */
  drawingEditor: boolean;
  /** Per-sub-pane legend headers (needs onSubPanesLayout). */
  subPaneLegend: boolean;
}

export const chartCapabilities: ChartCapabilities = {
  drawingTools: true,
  drawingEditor: true,
  subPaneLegend: true,
};

/** Not built yet on this renderer. Keep in sync with APEXCHART_DEVELOPMENT_STATE.md. */
export const UNSUPPORTED_FEATURES: readonly string[] = [
  'chart types: volume footprint, Renko, Kagi, Line Break, Point & Figure, Range, TPO, session volume profile (shown as candles)',
  'order-flow (aggTrades) rendering',
  'replay start hover guide line',
  'indicator band fill (e.g. between Bollinger lines)',
];
