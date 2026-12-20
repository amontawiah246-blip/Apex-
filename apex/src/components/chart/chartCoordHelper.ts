import type { AnchorPoint, Bar, DrawingObject, PriceScaleMode, Timeframe } from '../../types/trading';
import { timeframeToMs } from '../../utils/format';
import { lwcDebugRegistry } from './LightweightChartCanvas';
import { hitTestDrawing, type CoordMapper } from './drawingRenderer';
import { logicalIndexToTime, timeToLogicalIndex } from './lwc/timeMapping';

export interface ResolvedChartCoords {
  paneEl: HTMLElement;
  paneRect: { left: number; top: number; width: number; height: number };
  mapper: CoordMapper;
  pixelToRaw: (px: number, py: number) => AnchorPoint | null;
}

function findMainPaneCanvas(container: HTMLElement): HTMLCanvasElement | null {
  const row0 =
    container.querySelector('[data-testid="lwc-root"] table tr:first-child') ??
    container.querySelector('table tr:first-child');
  const scope = row0 ?? container;
  const canvases = Array.from(scope.querySelectorAll('canvas'));
  if (canvases.length === 0) return null;
  // With scaleSide='left', the first canvas is the price scale and the widest canvas in row 0 is the chart pane.
  let best = canvases[0];
  let bestW = best.getBoundingClientRect().width;
  for (let i = 1; i < canvases.length; i++) {
    const w = canvases[i].getBoundingClientRect().width;
    if (w > bestW) {
      best = canvases[i];
      bestW = w;
    }
  }
  return best;
}

export function resolveChartCoords(options: {
  slotId: string;
  container: HTMLElement | null;
  bars: Bar[];
  timeframe: Timeframe;
  precision: number;
  isDark: boolean;
  priceScaleMode: PriceScaleMode;
}): ResolvedChartCoords | null {
  const { slotId, container, bars, timeframe, precision, isDark, priceScaleMode } = options;
  if (!container || bars.length === 0) return null;
  const debug = lwcDebugRegistry.get(slotId);
  if (!debug) return null;

  const paneCanvas = findMainPaneCanvas(container);
  if (!paneCanvas) return null;
  const rect = paneCanvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;

  const timesMs = bars.map((b) => b.time);
  const stepMs = Math.max(1000, timeframeToMs(timeframe) || 60_000);
  const refIdx = bars.length - 1;
  const refBar = bars[refIdx];
  const refCoord = debug.coordOf(refBar.time, refBar.close);
  if (refCoord.x === null || refCoord.y === null) return null;

  let dxPerBar = debug.barSpacing();
  if (bars.length >= 2) {
    const prevCoord = debug.coordOf(bars[refIdx - 1].time, bars[refIdx - 1].close);
    if (prevCoord.x !== null && Math.abs(refCoord.x - prevCoord.x) > 0.01) {
      dxPerBar = refCoord.x - prevCoord.x;
    }
  }
  if (!Number.isFinite(dxPerBar) || Math.abs(dxPerBar) < 0.01) return null;

  // Pick two distinct positive reference prices to calibrate linear / log price mapping exactly.
  const isLog = priceScaleMode === 'log';
  const pA = isLog ? Math.max(1e-6, Math.abs(refBar.close) || 1) : refBar.close;
  const deltaP = Math.max(1e-6, Math.abs(pA) * 0.05);
  const pB = pA + deltaP;
  const yA = debug.coordOf(refBar.time, pA).y;
  const yB = debug.coordOf(refBar.time, pB).y;
  if (yA === null || yB === null || Math.abs(yB - yA) < 1e-6) return null;

  const logA = isLog ? Math.log(pA) : pA;
  const logB = isLog ? Math.log(pB) : pB;
  const dyPerUnit = (yB - yA) / (logB - logA);

  const timeToX = (t: number) =>
    refCoord.x! + (timeToLogicalIndex(timesMs, t, stepMs) - refIdx) * dxPerBar;

  const xToTime = (px: number) =>
    logicalIndexToTime(timesMs, refIdx + (px - refCoord.x!) / dxPerBar, stepMs);

  const priceToY = (price: number) => {
    if (isLog) {
      const safe = Math.max(1e-9, price);
      return yA + (Math.log(safe) - logA) * dyPerUnit;
    }
    return yA + (price - pA) * dyPerUnit;
  };

  const yToPrice = (py: number) => {
    const u = logA + (py - yA) / dyPerUnit;
    return isLog ? Math.exp(u) : u;
  };

  const pixelToRaw = (px: number, py: number): AnchorPoint | null => {
    const time = xToTime(px);
    const price = yToPrice(py);
    if (!Number.isFinite(time) || !Number.isFinite(price)) return null;
    return { time, price };
  };

  const mapper: CoordMapper = {
    timeToX,
    priceToY,
    paneWidth: rect.width,
    paneHeight: rect.height,
    precision,
    isDark,
    bars,
    paneTop: 0,
  };

  return {
    paneEl: paneCanvas,
    paneRect: {
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
    },
    mapper,
    pixelToRaw,
  };
}

export function hitTestTopDrawing(
  drawings: DrawingObject[],
  px: number,
  py: number,
  mapper: CoordMapper
): DrawingObject | null {
  const ordered = [...drawings]
    .filter((d) => d.visible !== false && (d.paneId ?? 'main') === 'main')
    .sort((a, b) => (a.z ?? 0) - (b.z ?? 0));
  for (let i = ordered.length - 1; i >= 0; i--) {
    const d = ordered[i];
    if (hitTestDrawing(d, px, py, mapper).hit) return d;
  }
  return null;
}

export function drawingScreenBounds(
  d: DrawingObject,
  mapper: CoordMapper
): { x: number; y: number; w: number; h: number } | null {
  if (d.visible === false || (d.paneId ?? 'main') !== 'main' || d.points.length === 0) return null;
  if (d.type === 'hline') {
    const y = mapper.priceToY(d.points[0].price);
    if (!Number.isFinite(y)) return null;
    return { x: 2, y: Math.max(2, y - 6), w: Math.max(10, mapper.paneWidth - 4), h: 12 };
  }
  if (d.type === 'vline') {
    const x = mapper.timeToX(d.points[0].time);
    if (!Number.isFinite(x)) return null;
    return { x: x - 6, y: 2, w: 12, h: Math.max(10, mapper.paneHeight - 4) };
  }
  const pts = d.points.map((p) => ({
    x: mapper.timeToX(p.time),
    y: mapper.priceToY(p.price),
  }));
  const xs = pts.map((p) => p.x).filter(Number.isFinite);
  const ys = pts.map((p) => p.y).filter(Number.isFinite);
  if (xs.length === 0 || ys.length === 0) return null;
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  return {
    x: minX - 6,
    y: minY - 6,
    w: Math.max(16, maxX - minX + 12),
    h: Math.max(16, maxY - minY + 12),
  };
}
