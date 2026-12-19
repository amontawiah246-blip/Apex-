/**
 * The zoom (bar width) and right margin the user last set by hand. A new timeframe, symbol or replay candle
 * set starts with these, so the chart stays as the user left it until the user changes it again.
 * Kept in the browser, so it also survives closing the app.
 */
export interface SavedView { barSpacing: number; rightOffset: number }

const KEY = 'apex.chartView.v1';

const valid = (v: unknown): v is SavedView =>
  !!v && typeof (v as SavedView).barSpacing === 'number' && isFinite((v as SavedView).barSpacing) && (v as SavedView).barSpacing > 0
  && typeof (v as SavedView).rightOffset === 'number' && isFinite((v as SavedView).rightOffset);

function load(): SavedView | null {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
    const v = raw ? JSON.parse(raw) : null;
    return valid(v) ? v : null;
  } catch { return null; }
}

let current: SavedView | null = load();

export const getSavedView = (): SavedView | null => current;

export function saveView(v: SavedView) {
  if (!valid(v)) return;
  current = { barSpacing: v.barSpacing, rightOffset: v.rightOffset };
  try { localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* private mode or full: keep it in memory */ }
}

export function clearSavedView() {
  current = null;
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}

/**
 * The right margin to use for a new series: the saved one, but never off the screen to the right (scrolled back
 * in history would show old candles for a brand new symbol) and never so large that the candles sit in a corner.
 */
export function usableOffset(saved: number, barSpacing: number, paneWidth: number): number {
  const visibleBars = paneWidth > 0 ? paneWidth / barSpacing : 100;
  return Math.max(0, Math.min(saved, visibleBars * 0.5));
}
