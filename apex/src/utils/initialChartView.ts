/**
 * Responsive initial chart view & Reset View helper (OUTSIDE the protected renderer).
 *
 * The protected `savedView.ts` reads `localStorage['apex.chartView.v1']` once at module load.
 * Importing this file first in `main.tsx` seeds readable initial candle spacing ONLY when no
 * user-saved view exists yet. Manual user pan/zoom and saved layouts are never overwritten.
 */
import type { ChartCanvasHandle } from '../components/chart/chartTypes';

export const SAVED_VIEW_KEY = 'apex.chartView.v1';
const PRICE_SCALE_ESTIMATE_PX = 68;

export interface ResponsiveChartView {
  barSpacing: number;
  rightOffset: number;
  targetVisibleBars: number;
  estimatedPlotWidth: number;
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/**
 * Estimates the initial unobstructed candle plot width (CSS px) before the chart mounts,
 * matching the docked TradingView workspace layout breakpoints:
 * - Mobile (< 600px): full width minus right price scale (~68px)
 * - Tablet portrait (600–1023px): LeftRail (44px) + RightRail (44px) + price scale (68px)
 * - Compact desktop (1024–1279px): LeftRail (48px) + RightRail (44px) + price scale (68px)
 * - Wide desktop (>= 1280px): LeftRail (48px) + RightPanel (320px) + RightRail (44px) + price scale (68px)
 */
export function estimatePlotWidthFromViewport(viewportWidth: number): number {
  if (viewportWidth < 600) {
    return Math.max(200, viewportWidth - PRICE_SCALE_ESTIMATE_PX);
  }
  if (viewportWidth < 1024) {
    return Math.max(300, viewportWidth - 44 - 44 - PRICE_SCALE_ESTIMATE_PX);
  }
  if (viewportWidth < 1280) {
    return Math.max(400, viewportWidth - 48 - 44 - PRICE_SCALE_ESTIMATE_PX);
  }
  return Math.max(500, viewportWidth - 48 - 320 - 44 - PRICE_SCALE_ESTIMATE_PX);
}

/**
 * Reconciled bar-spacing formula driven by actual available plot width:
 * - plotW < 450px (mobile): 48 candles + 6 right offset = 54 slots -> barSpacing = clamp(plotW / 54, 4.5, 8.5)
 *   - 360px (plotW 292): 5.41 px/bar (~4px body + ~1.4px gap)
 *   - 390px (plotW 322): 5.96 px/bar (~4.5px body + ~1.5px gap)
 *   - 430px (plotW 362): 6.70 px/bar (~5px body + ~1.7px gap)
 * - 450px <= plotW < 850px (tablet / split pane): 72 candles + 8 offset = 80 slots -> clamp(plotW / 80, 6.5, 11)
 *   - 768px (plotW 612): 7.65 px/bar
 *   - 1280px (plotW 800): 10.00 px/bar
 * - plotW >= 850px (desktop): 100 candles + 8 offset = 108 slots -> clamp(plotW / 108, 7.5, 13.5)
 *   - 1024px (plotW 864): 8.00 px/bar
 *   - 1440px (plotW 960): 8.89 px/bar
 *   - 1920px (plotW 1440): 13.33 px/bar
 */
export function computeResponsiveView(plotWidth: number): ResponsiveChartView {
  const safePlotW = Math.max(200, Number.isFinite(plotWidth) ? plotWidth : 960);
  if (safePlotW < 450) {
    const rightOffset = 6;
    const targetVisibleBars = 48;
    const barSpacing = Number(clamp(safePlotW / (targetVisibleBars + rightOffset), 4.5, 8.5).toFixed(2));
    return { barSpacing, rightOffset, targetVisibleBars, estimatedPlotWidth: safePlotW };
  }
  if (safePlotW < 850) {
    const rightOffset = 8;
    const targetVisibleBars = 72;
    const barSpacing = Number(clamp(safePlotW / (targetVisibleBars + rightOffset), 6.5, 11).toFixed(2));
    return { barSpacing, rightOffset, targetVisibleBars, estimatedPlotWidth: safePlotW };
  }
  const rightOffset = 8;
  const targetVisibleBars = 100;
  const barSpacing = Number(clamp(safePlotW / (targetVisibleBars + rightOffset), 7.5, 13.5).toFixed(2));
  return { barSpacing, rightOffset, targetVisibleBars, estimatedPlotWidth: safePlotW };
}

/**
 * Seeds `apex.chartView.v1` only when no valid user zoom/offset is stored yet.
 * Must run before `savedView.ts` is evaluated (imported first in `main.tsx`).
 */
export function seedInitialChartViewIfUnset(): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(SAVED_VIEW_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { barSpacing?: unknown; rightOffset?: unknown } | null;
      if (
        parsed &&
        typeof parsed.barSpacing === 'number' &&
        Number.isFinite(parsed.barSpacing) &&
        parsed.barSpacing > 0 &&
        typeof parsed.rightOffset === 'number' &&
        Number.isFinite(parsed.rightOffset)
      ) {
        return; // Preserve user's saved zoom/offset
      }
    }
    const plotW = estimatePlotWidthFromViewport(window.innerWidth);
    const { barSpacing, rightOffset } = computeResponsiveView(plotW);
    localStorage.setItem(SAVED_VIEW_KEY, JSON.stringify({ barSpacing, rightOffset }));
  } catch {
    // Private browsing or blocked storage — fall through to renderer defaults
  }
}

/**
 * Resets a chart pane to the responsive default calculated from its actual DOM width
 * (works independently for each pane in multi-chart grids).
 */
export function resetPaneToResponsiveView(
  handle: ChartCanvasHandle | null | undefined,
  paneWidthPx?: number
): void {
  if (!handle) return;
  const plotW =
    paneWidthPx && paneWidthPx > 120
      ? Math.max(200, paneWidthPx - PRICE_SCALE_ESTIMATE_PX)
      : estimatePlotWidthFromViewport(typeof window !== 'undefined' ? window.innerWidth : 1440);
  const { barSpacing, rightOffset } = computeResponsiveView(plotW);
  handle.resetPriceScale();
  handle.syncTimeWindow(barSpacing, rightOffset);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SAVED_VIEW_KEY, JSON.stringify({ barSpacing, rightOffset }));
    }
  } catch {
    // Ignore storage quota/privacy mode errors
  }
}

// Run immediately when imported first in main.tsx (before App.tsx imports savedView.ts)
seedInitialChartViewIfUnset();
