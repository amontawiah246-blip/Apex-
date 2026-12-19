/**
 * Canvas overlay painted by the series primitive on the main pane. Two layers:
 *   background  - script background colours, watermark, session breaks, volume profile
 *   foreground  - compare lines, script plots/markers, trading lines, drawings, the drawing being
 *                 placed, the measure tool and the zoom box
 */
import type { DrawingObject, PaperOrder, PaperPosition, PineDrawings, PineTable, PriceAlert } from '../../../types/trading';
import { computeVPVR } from '../../../engine/indicators';
import { formatPrice } from '../../../utils/format';
import { renderDrawing, renderRulerOverlay, renderTradingLines, type CoordMapper } from '../drawingRenderer';
import type { BoxState, RulerState } from './drawingController';

export interface PineOverlay {
  plots: { name?: string; values: (number | null)[]; color: string; lineWidth?: number; style?: 'line' | 'histogram' | 'circles' }[];
  markers: { time: number; price: number; side: 'buy' | 'sell'; color?: string; arrow?: boolean; height?: number }[];
  bgColors: (string | null)[];
  drawings?: PineDrawings;
}
export interface TradingOverlay {
  positions: PaperPosition[]; orders: PaperOrder[]; alerts: PriceAlert[]; lastClose: number | null;
  options: { showPositions?: boolean; showOrders?: boolean; showAlertLines?: boolean; onlyActiveAlerts?: boolean; alertLineColor?: string };
}
export interface OverlayScene {
  drawings: DrawingObject[];
  hideDrawings: boolean;
  selectedId: string | null;
  draft: DrawingObject | null;
  preview: DrawingObject | null;
  ruler: RulerState | null;
  zoomBox: BoxState | null;
  compares: { color: string; values: (number | null)[] }[];
  pine: PineOverlay[];
  trading: TradingOverlay | null;
  bull: string; bear: string;
  watermark: { text: string; color: string; opacity: number } | null;
  sessionBreaks: boolean;
  volumeProfile: boolean;
  highLow: boolean;
}
export const emptyScene = (): OverlayScene => ({
  drawings: [], hideDrawings: false, selectedId: null, draft: null, preview: null, ruler: null, zoomBox: null,
  compares: [], pine: [], trading: null, bull: '#089981', bear: '#F23645',
  watermark: null, sessionBreaks: false, volumeProfile: false, highLow: false,
});

export interface OverlayEnv {
  mapper: CoordMapper;
  indexToX: (i: number) => number | null;
  /** Fractional bar index of a time. */
  timeToIndex: (time: number) => number;
  from: number; to: number;       // visible bar indices (inclusive)
  barSpacing: number;
}

export function drawBackground(ctx: CanvasRenderingContext2D, scene: OverlayScene, env: OverlayEnv): void {
  const m = env.mapper;
  const bars = m.bars ?? [];

  for (const res of scene.pine) {
    const lo = Math.max(0, env.from), hi = Math.min(res.bgColors.length - 1, env.to);
    for (let i = lo; i <= hi; i++) {
      const c = res.bgColors[i]; const x = env.indexToX(i);
      if (c && x != null) { ctx.fillStyle = c; ctx.fillRect(x - env.barSpacing / 2, 0, env.barSpacing, m.paneHeight); }
    }
  }

  if (scene.watermark) {
    ctx.save();
    ctx.globalAlpha = scene.watermark.opacity;
    ctx.fillStyle = scene.watermark.color;
    ctx.font = `700 ${Math.max(18, Math.min(34, m.paneWidth / 12))}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(scene.watermark.text, m.paneWidth / 2, m.paneHeight / 2 + 10);
    ctx.restore();
  }

  if (scene.sessionBreaks) {
    ctx.save();
    ctx.strokeStyle = m.isDark ? 'rgba(148,163,184,0.18)' : 'rgba(100,116,139,0.2)';
    ctx.setLineDash([4, 4]);
    for (let i = Math.max(1, env.from); i <= env.to && i < bars.length; i++) {
      if (Math.floor(bars[i].time / 86400000) === Math.floor(bars[i - 1].time / 86400000)) continue;
      const x = env.indexToX(i);
      if (x == null) continue;
      ctx.beginPath(); ctx.moveTo(Math.round(x) + 0.5, 0); ctx.lineTo(Math.round(x) + 0.5, m.paneHeight); ctx.stroke();
    }
    ctx.restore();
  }

  if (scene.volumeProfile) {
    const profile = computeVPVR(bars.slice(Math.max(0, env.from), Math.min(bars.length, env.to + 1)), 30);
    if (profile.maxVol > 0) {
      const reach = Math.min(140, m.paneWidth * 0.22);
      for (const bucket of profile.buckets) {
        const a = m.priceToY(bucket.priceHigh), b = m.priceToY(bucket.priceLow);
        const top = Math.min(a, b), height = Math.max(2, Math.abs(b - a) - 1);
        const buy = (bucket.buyVol / profile.maxVol) * reach, sell = (bucket.sellVol / profile.maxVol) * reach;
        ctx.fillStyle = 'rgba(8,153,129,0.28)'; ctx.fillRect(m.paneWidth - buy - sell, top, buy, height);
        ctx.fillStyle = 'rgba(242,54,69,0.28)'; ctx.fillRect(m.paneWidth - sell, top, sell, height);
      }
      const poc = m.priceToY(profile.pocPrice);
      ctx.save();
      ctx.strokeStyle = '#F59E0B'; ctx.setLineDash([4, 3]);
      ctx.beginPath(); ctx.moveTo(0, poc); ctx.lineTo(m.paneWidth, poc); ctx.stroke();
      ctx.restore();
    }
  }
}

function strokeSeries(
  ctx: CanvasRenderingContext2D, env: OverlayEnv, values: (number | null)[], color: string, width: number, dots = false
) {
  ctx.save();
  ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = width; ctx.setLineDash([]); ctx.beginPath();
  let started = false;
  const lo = Math.max(0, env.from - 1), hi = Math.min(values.length - 1, env.to + 1);
  for (let i = lo; i <= hi; i++) {
    const v = values[i];
    const x = env.indexToX(i);
    const y = v == null ? NaN : env.mapper.priceToY(v);
    if (v == null || x == null || !Number.isFinite(y)) { started = false; continue; }
    if (dots) { ctx.moveTo(x + width, y); ctx.arc(x, y, width, 0, Math.PI * 2); continue; }
    if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
  }
  if (dots) ctx.fill(); else ctx.stroke();
  ctx.restore();
}

export function drawOverlay(ctx: CanvasRenderingContext2D, scene: OverlayScene, env: OverlayEnv): void {
  const m = env.mapper;

  for (const cmp of scene.compares) strokeSeries(ctx, env, cmp.values, cmp.color, 1.75);
  for (const res of scene.pine) {
    if (res.drawings) {
      for (const f of res.drawings.fills ?? []) {
        const a = res.plots.find((p) => p.name === f.plot1)?.values, b = res.plots.find((p) => p.name === f.plot2)?.values;
        if (a && b) fillBetween(ctx, env, a, b, f.color);
      }
      drawPineCandles(ctx, res.drawings, env);
      drawPineDrawings(ctx, res.drawings, env);
      drawPineShapes(ctx, res.drawings, env);
    }
    for (const p of res.plots) strokeSeries(ctx, env, p.values, p.color, p.lineWidth || 1.8, p.style === 'circles');
    for (const mk of res.markers) {
      const x = m.timeToX(mk.time), y = m.priceToY(mk.price);
      if (!Number.isFinite(x) || !Number.isFinite(y) || x < -20 || x > m.paneWidth + 20) continue;
      const buy = mk.side === 'buy';
      ctx.fillStyle = mk.color || (buy ? scene.bull : scene.bear);
      ctx.beginPath();
      if (mk.arrow) {
        // plotarrow(): shaft + head, length scaled from minheight..maxheight (Pine units, 5..100) to 10..40 px.
        const len = 10 + Math.max(0, Math.min(1, ((mk.height ?? 50) - 5) / 95)) * 30, dir = buy ? 1 : -1;
        const tip = y + dir * 6, headBase = tip + dir * 9, tail = tip + dir * len;
        ctx.moveTo(x, tip); ctx.lineTo(x - 5.5, headBase); ctx.lineTo(x - 2, headBase);
        ctx.lineTo(x - 2, tail); ctx.lineTo(x + 2, tail); ctx.lineTo(x + 2, headBase); ctx.lineTo(x + 5.5, headBase);
      } else if (buy) { ctx.moveTo(x, y + 10); ctx.lineTo(x - 5, y + 19); ctx.lineTo(x + 5, y + 19); }
      else { ctx.moveTo(x, y - 10); ctx.lineTo(x - 5, y - 19); ctx.lineTo(x + 5, y - 19); }
      ctx.closePath(); ctx.fill();
    }
  }

  const bars = m.bars ?? [];
  if (scene.highLow && bars.length > 0) {
    let hi = -1, lo = -1;
    for (let i = Math.max(0, env.from); i <= env.to && i < bars.length; i++) {
      if (hi < 0 || bars[i].high > bars[hi].high) hi = i;
      if (lo < 0 || bars[i].low < bars[lo].low) lo = i;
    }
    const label = (i: number, price: number, text: string, color: string, dy: number) => {
      const x = env.indexToX(i);
      if (x == null) return;
      ctx.fillStyle = color;
      ctx.fillText(text, Math.max(2, x - 20), Math.max(12, Math.min(m.paneHeight - 4, m.priceToY(price) + dy)));
    };
    ctx.save();
    ctx.font = '600 10px "JetBrains Mono", monospace';
    if (hi >= 0) label(hi, bars[hi].high, `H ${formatPrice(bars[hi].high, m.precision)}`, scene.bull, -6);
    if (lo >= 0) label(lo, bars[lo].low, `L ${formatPrice(bars[lo].low, m.precision)}`, scene.bear, 13);
    ctx.restore();
  }

  if (scene.trading && scene.trading.lastClose != null) {
    const t = scene.trading;
    renderTradingLines(ctx, m, t.positions, t.orders, t.alerts, t.lastClose as number, t.options);
  }

  if (!scene.hideDrawings) {
    for (const d of scene.drawings) {
      const shown = scene.preview && scene.preview.id === d.id ? scene.preview : d;
      renderDrawing(ctx, shown, m, d.id === scene.selectedId);
    }
  }

  const draft = scene.draft;
  if (draft) {
    renderDrawing(ctx, draft, m, false);
    if (draft.type !== 'brush' && draft.type !== 'highlighter') {
      ctx.save();
      ctx.fillStyle = '#2962FF';
      for (const p of draft.points.slice(0, -1)) {
        ctx.beginPath(); ctx.arc(m.timeToX(p.time), m.priceToY(p.price), 4, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }
  }

  if (scene.ruler) {
    const { start, end } = scene.ruler;
    renderRulerOverlay(ctx, start, end, Math.round(env.timeToIndex(start.time)), Math.round(env.timeToIndex(end.time)), m);
  }

  const box = scene.zoomBox;
  if (box) {
    ctx.save();
    ctx.fillStyle = 'rgba(41,98,255,0.12)';
    ctx.strokeStyle = '#2962FF';
    ctx.lineWidth = 1;
    ctx.setLineDash([]);
    const x = Math.min(box.x0, box.x1), y = Math.min(box.y0, box.y1);
    ctx.fillRect(x, y, Math.abs(box.x1 - box.x0), Math.abs(box.y1 - box.y0));
    ctx.strokeRect(x, y, Math.abs(box.x1 - box.x0), Math.abs(box.y1 - box.y0));
    ctx.restore();
  }
}


function pineColor(c: string | undefined, fallback: string): string {
  return c && c.length > 0 ? c : fallback;
}

/** line.new / box.new / label.new output from the Pine engine. */
function drawPineDrawings(ctx: CanvasRenderingContext2D, d: PineDrawings, env: OverlayEnv): void {
  const m = env.mapper;
  const X = (v: number, loc: 'bar' | 'time') => (loc === 'time' ? m.timeToX(v) : env.indexToX(Math.round(v)));
  const Y = (v: number) => m.priceToY(v);
  ctx.save();
  for (const b of d.boxes) {
    let x1 = X(b.left, b.xloc), x2 = X(b.right, b.xloc);
    const y1 = Y(b.top), y2 = Y(b.bottom);
    if (x1 == null || x2 == null || !Number.isFinite(y1) || !Number.isFinite(y2)) continue;
    if (b.extend === 'right' || b.extend === 'both') x2 = m.paneWidth;
    if (b.extend === 'left' || b.extend === 'both') x1 = 0;
    const w = x2 - x1, h = y2 - y1;
    if (b.bgColor) { ctx.fillStyle = b.bgColor; ctx.fillRect(x1, y1, w, h); }
    if ((b.borderWidth ?? 1) > 0) {
      ctx.strokeStyle = pineColor(b.borderColor, '#2962FF'); ctx.lineWidth = b.borderWidth ?? 1;
      ctx.strokeRect(x1, y1, w, h);
    }
    if (b.text) {
      ctx.fillStyle = pineColor(b.textColor, '#D1D4DC'); ctx.font = '11px sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(b.text, x1 + w / 2, y1 + h / 2);
    }
  }
  for (const l of d.lines) {
    let x1 = X(l.x1, l.xloc), x2 = X(l.x2, l.xloc);
    let y1 = Y(l.y1), y2 = Y(l.y2);
    if (x1 == null || x2 == null || !Number.isFinite(y1) || !Number.isFinite(y2)) continue;
    if (l.extend && l.extend !== 'none' && x2 !== x1) {
      const slope = (y2 - y1) / (x2 - x1);
      if (l.extend === 'right' || l.extend === 'both') { const nx = m.paneWidth; y2 += slope * (nx - x2); x2 = nx; }
      if (l.extend === 'left' || l.extend === 'both') { y1 += slope * (0 - x1); x1 = 0; }
    }
    ctx.strokeStyle = pineColor(l.color, '#2962FF'); ctx.lineWidth = l.width ?? 1;
    ctx.setLineDash(l.style === 'style_dashed' ? [6, 4] : l.style === 'style_dotted' ? [2, 3] : []);
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.font = '11px sans-serif'; ctx.textAlign = 'center';
  for (const t of d.labels) {
    const x = X(t.x, t.xloc), y = Y(t.y);
    if (x == null || !Number.isFinite(y)) continue;
    const up = t.style?.includes('label_up');
    const w = ctx.measureText(t.text).width + 10;
    if (t.style !== 'style_none' && t.color !== undefined) {
      ctx.fillStyle = pineColor(t.color, '#2962FF');
      ctx.fillRect(x - w / 2, up ? y + 4 : y - 22, w, 18);
    }
    ctx.fillStyle = pineColor(t.textColor, '#D1D4DC'); ctx.textBaseline = 'middle';
    ctx.fillText(t.text, x, up ? y + 13 : y - 13);
  }
  ctx.restore();
}


/** Shaded band between two plotted series; gaps (null) break the band. */
function fillBetween(ctx: CanvasRenderingContext2D, env: OverlayEnv, a: (number | null)[], b: (number | null)[], color: string): void {
  const m = env.mapper;
  const lo = Math.max(0, env.from - 1), hi = Math.min(a.length - 1, b.length - 1, env.to + 1);
  ctx.save(); ctx.fillStyle = color;
  let run: { x: number; ya: number; yb: number }[] = [];
  const flush = () => {
    if (run.length > 1) {
      ctx.beginPath();
      run.forEach((q, i) => (i ? ctx.lineTo(q.x, q.ya) : ctx.moveTo(q.x, q.ya)));
      for (let i = run.length - 1; i >= 0; i--) ctx.lineTo(run[i].x, run[i].yb);
      ctx.closePath(); ctx.fill();
    }
    run = [];
  };
  for (let i = lo; i <= hi; i++) {
    const x = env.indexToX(i), va = a[i], vb = b[i];
    if (x == null || va == null || vb == null) { flush(); continue; }
    run.push({ x, ya: m.priceToY(va), yb: m.priceToY(vb) });
  }
  flush(); ctx.restore();
}


/** plotcandle / plotbar. */
function drawPineCandles(ctx: CanvasRenderingContext2D, d: PineDrawings, env: OverlayEnv): void {
  if (!d.candles?.length) return;
  const m = env.mapper;
  const w = Math.max(1, Math.min(env.barSpacing * 0.7, 24));
  ctx.save();
  for (const k of d.candles) {
    if (k.i < env.from - 1 || k.i > env.to + 1) continue;
    const x = env.indexToX(k.i);
    if (x == null) continue;
    const yo = m.priceToY(k.o), yh = m.priceToY(k.h), yl = m.priceToY(k.l), yc = m.priceToY(k.c);
    const col = pineColor(k.color, k.c >= k.o ? '#089981' : '#F23645');
    ctx.strokeStyle = pineColor(k.wick, col); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x, yh); ctx.lineTo(x, yl); ctx.stroke();
    if (k.bar) {
      ctx.beginPath(); ctx.moveTo(x - w / 2, yo); ctx.lineTo(x, yo); ctx.moveTo(x, yc); ctx.lineTo(x + w / 2, yc); ctx.stroke();
    } else {
      ctx.fillStyle = col; ctx.fillRect(x - w / 2, Math.min(yo, yc), w, Math.max(1, Math.abs(yc - yo)));
      ctx.strokeStyle = pineColor(k.border, col); ctx.strokeRect(x - w / 2, Math.min(yo, yc), w, Math.max(1, Math.abs(yc - yo)));
    }
  }
  ctx.restore();
}

/** linefill, polyline and table. Tables sit on the screen, not on the price scale. */
function drawPineShapes(ctx: CanvasRenderingContext2D, d: PineDrawings, env: OverlayEnv): void {
  const m = env.mapper;
  const X = (v: number, loc: 'bar' | 'time') => (loc === 'time' ? m.timeToX(v) : env.indexToX(Math.round(v)));
  ctx.save();
  for (const f of d.linefills ?? []) {
    const a1 = X(f.l1.x1, f.xloc), a2 = X(f.l1.x2, f.xloc), b1 = X(f.l2.x1, f.xloc), b2 = X(f.l2.x2, f.xloc);
    if (a1 == null || a2 == null || b1 == null || b2 == null) continue;
    ctx.fillStyle = pineColor(f.color, '#2962FF33');
    ctx.beginPath();
    ctx.moveTo(a1, m.priceToY(f.l1.y1)); ctx.lineTo(a2, m.priceToY(f.l1.y2));
    ctx.lineTo(b2, m.priceToY(f.l2.y2)); ctx.lineTo(b1, m.priceToY(f.l2.y1));
    ctx.closePath(); ctx.fill();
  }
  for (const pl of d.polylines ?? []) {
    const pts = pl.points.map((q) => ({ x: X(q.x, pl.xloc), y: m.priceToY(q.y) })).filter((q) => q.x != null && Number.isFinite(q.y)) as { x: number; y: number }[];
    if (pts.length < 2) continue;
    ctx.beginPath(); pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
    if (pl.closed) ctx.closePath();
    if (pl.fillColor) { ctx.fillStyle = pl.fillColor; ctx.fill(); }
    ctx.strokeStyle = pineColor(pl.lineColor, '#2962FF'); ctx.lineWidth = pl.width ?? 1;
    ctx.setLineDash(pl.style === 'style_dashed' ? [6, 4] : pl.style === 'style_dotted' ? [2, 3] : []);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  for (const t of d.tables ?? []) drawPineTable(ctx, t, m.paneWidth, m.paneHeight);
  ctx.restore();
}

function drawPineTable(ctx: CanvasRenderingContext2D, t: PineTable, W: number, H: number): void {
  const fs = (s?: string) => (s === 'tiny' ? 8 : s === 'small' ? 10 : s === 'large' ? 14 : s === 'huge' ? 18 : 12);
  const pad = 5;
  const colW: number[] = new Array(t.columns).fill(0), rowH: number[] = new Array(t.rows).fill(0);
  for (let r = 0; r < t.rows; r++) for (let c = 0; c < t.columns; c++) {
    const cell = t.cells[r]?.[c]; if (!cell) continue;
    ctx.font = `${fs(cell.size)}px sans-serif`;
    colW[c] = Math.max(colW[c], ctx.measureText(cell.text ?? '').width + pad * 2);
    rowH[r] = Math.max(rowH[r], fs(cell.size) + pad * 2);
  }
  const tw = colW.reduce((a, b) => a + b, 0), th = rowH.reduce((a, b) => a + b, 0);
  if (tw === 0 || th === 0) return;
  const pos = t.position ?? 'top_right', margin = 8;
  const x0 = pos.includes('left') ? margin : pos.includes('right') ? W - tw - margin : (W - tw) / 2;
  const y0 = pos.startsWith('top') ? margin : pos.startsWith('bottom') ? H - th - margin : (H - th) / 2;
  if (t.bgColor) { ctx.fillStyle = t.bgColor; ctx.fillRect(x0, y0, tw, th); }
  let y = y0;
  for (let r = 0; r < t.rows; r++) {
    let x = x0;
    for (let c = 0; c < t.columns; c++) {
      const cell = t.cells[r]?.[c];
      if (cell) {
        if (cell.bgColor) { ctx.fillStyle = cell.bgColor; ctx.fillRect(x, y, colW[c], rowH[r]); }
        ctx.fillStyle = pineColor(cell.textColor, '#D1D4DC'); ctx.font = `${fs(cell.size)}px sans-serif`; ctx.textBaseline = 'middle';
        ctx.textAlign = cell.halign === 'left' ? 'left' : cell.halign === 'right' ? 'right' : 'center';
        const tx = cell.halign === 'left' ? x + pad : cell.halign === 'right' ? x + colW[c] - pad : x + colW[c] / 2;
        ctx.fillText(cell.text ?? '', tx, y + rowH[r] / 2);
      }
      if ((t.borderWidth ?? 0) > 0) { ctx.strokeStyle = pineColor(t.borderColor, '#787B86'); ctx.lineWidth = t.borderWidth!; ctx.strokeRect(x, y, colW[c], rowH[r]); }
      x += colW[c];
    }
    y += rowH[r];
  }
  if ((t.frameWidth ?? 0) > 0) { ctx.strokeStyle = pineColor(t.frameColor, '#787B86'); ctx.lineWidth = t.frameWidth!; ctx.strokeRect(x0, y0, tw, th); }
}
