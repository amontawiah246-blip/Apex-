/**
 * Screen geometry of the tools that are more than a line between their points. The renderer and
 * the hit test both use it, so what can be tapped is exactly what is drawn.
 */
import type { Bar, DrawingObject, FibLevelConfig } from '../../types/trading';
import { visibleLevels } from './drawingLevels';
import type { CoordMapper } from './drawingRenderer';

export type XY = { x: number; y: number };
export type Segment = [XY, XY];
export type TimedPoint = XY & { raw: { time: number; price: number } };
export interface Box { x: number; y: number; w: number; h: number }

const far = (m: CoordMapper) => Math.max(m.paneWidth, m.paneHeight) * 2;

/** `a`–`b`, stretched far past either end when asked. */
export function stretch(a: XY, b: XY, left: boolean | undefined, right: boolean | undefined, length: number): Segment {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = (dx / len) * length;
  const uy = (dy / len) * length;
  return [
    left ? { x: a.x - ux, y: a.y - uy } : a,
    right ? { x: b.x + ux, y: b.y + uy } : b,
  ];
}

/** The two rails of a channel. */
export function channelLines(d: DrawingObject, p: XY[], m: CoordMapper): { top: Segment; bottom: Segment } {
  const [p0, p1 = p0, p2 = p1] = p;
  const top: Segment = [p0, p1];
  let bottom: Segment;
  if (d.type === 'flat_top_bottom') {
    // One sloping side, one flat side.
    bottom = [{ x: p0.x, y: p2.y }, { x: p1.x, y: p2.y }];
  } else if (d.type === 'disjoint_channel') {
    // The second side mirrors the slope of the first.
    bottom = [{ x: p0.x, y: p2.y + (p1.y - p0.y) }, { x: p1.x, y: p2.y }];
  } else {
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    bottom = [{ x: p0.x + dx, y: p0.y + dy }, { x: p1.x + dx, y: p1.y + dy }];
  }
  const grow = ([a, b]: Segment) => stretch(a, b, d.extendLeft, d.extendRight, far(m));
  return { top: grow(top), bottom: grow(bottom) };
}

export function pitchforkLines(d: DrawingObject, p: XY[], m: CoordMapper) {
  const [p0, p1 = p0, p2 = p1] = p;
  const origin = {
    x: d.type === 'mod_schiff_pitchfork' ? (p0.x + p1.x) / 2 : p0.x,
    y: d.type === 'schiff_pitchfork' || d.type === 'mod_schiff_pitchfork' ? (p0.y + p1.y) / 2 : p0.y,
  };
  const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
  const len = Math.hypot(mid.x - origin.x, mid.y - origin.y) || 1;
  const ux = ((mid.x - origin.x) / len) * far(m);
  const uy = ((mid.y - origin.y) / len) * far(m);
  const from = (a: XY): Segment => [a, { x: a.x + ux, y: a.y + uy }];
  const inside = d.type === 'inside_pitchfork';
  const half = (a: XY): XY => (inside ? { x: (p0.x + a.x) / 2, y: (p0.y + a.y) / 2 } : a);
  return {
    median: from(origin),
    upper: from(half(p1)),
    lower: from(half(p2)),
    base: [p1, p2] as Segment,
    handle: [p0, p1] as Segment,
  };
}

export interface Ray { from: XY; through: XY; to: XY; level: FibLevelConfig }

/** Fib speed fan, Gann fan and pitchfan. */
export function fanRays(d: DrawingObject, p: XY[], m: CoordMapper): Ray[] {
  const [p0, p1 = p0, p2 = p1] = p;
  const dx = p1.x - p0.x || 1;
  const dy = p1.y - p0.y;
  const ray = (through: XY, level: FibLevelConfig): Ray => ({
    from: p0, through, level, to: stretch(p0, through, false, true, far(m))[1],
  });
  return visibleLevels(d).flatMap((level) => {
    const r = level.ratio;
    if (d.type === 'pitchfan') return [ray({ x: p1.x + (p2.x - p1.x) * r, y: p1.y + (p2.y - p1.y) * r }, level)];
    if (d.type === 'gann_fan') return [ray({ x: p0.x + dx, y: p0.y + dy * r }, level)];
    const price = ray({ x: p1.x, y: p0.y + dy * r }, level);
    return r < 1 ? [price, ray({ x: p0.x + dx * r, y: p1.y }, level)] : [price];
  });
}

export function fibChannelLines(d: DrawingObject, p: XY[], m: CoordMapper) {
  const [p0, p1 = p0, p2 = p1] = p;
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  return visibleLevels(d).map((level) => ({
    level,
    line: stretch(
      { x: p0.x + dx * level.ratio, y: p0.y + dy * level.ratio },
      { x: p1.x + dx * level.ratio, y: p1.y + dy * level.ratio },
      d.extendLeft, d.extendRight, far(m)
    ),
  }));
}

/** Vertical lines of the time tools that fall inside the chart. */
export function timeLines(d: DrawingObject, p: TimedPoint[], m: CoordMapper): { x: number; level?: FibLevelConfig }[] {
  const [p0, p1 = p0, p2 = p1] = p;
  if (d.type === 'cyclic_lines') {
    const step = Math.max(8, Math.abs(p1.x - p0.x));
    let x = Math.min(p0.x, p1.x);
    if (x < 0) x += Math.ceil(-x / step) * step; // Skip what has scrolled away.
    const out: { x: number }[] = [];
    for (; x <= m.paneWidth; x += step) out.push({ x });
    return out;
  }
  const trend = d.type === 'trend_fib_time';
  const span = trend ? p1.raw.time - p0.raw.time : Math.max(1000, Math.abs(p1.raw.time - p0.raw.time));
  const origin = trend ? p2.raw.time : p0.raw.time;
  return visibleLevels(d)
    .map((level) => ({ x: m.timeToX(origin + span * level.ratio), level }))
    .filter((l) => l.x >= 0 && l.x <= m.paneWidth);
}

/** Half circles that repeat to the right. */
export function cycleArcs(p: XY[], m: CoordMapper): { cx: number; cy: number; r: number }[] {
  const [p0, p1 = p0] = p;
  const step = Math.max(12, Math.abs(p1.x - p0.x));
  let x = Math.min(p0.x, p1.x);
  if (x < -step) x += Math.floor(-x / step) * step;
  const out: { cx: number; cy: number; r: number }[] = [];
  for (; x <= m.paneWidth; x += step) out.push({ cx: x + step / 2, cy: p0.y, r: step / 2 });
  return out;
}

export function sinePoints(p: XY[], m: CoordMapper): XY[] {
  const [p0, p1 = p0] = p;
  const amplitude = (p1.y - p0.y) / 2;
  const half = Math.max(10, Math.abs(p1.x - p0.x));
  const mid = (p0.y + p1.y) / 2;
  const out: XY[] = [];
  const start = Math.max(p0.x, -4);
  for (let x = start; x <= m.paneWidth + 4; x += 4) {
    out.push({ x, y: mid - Math.cos(((x - p0.x) / half) * Math.PI) * amplitude });
  }
  return out;
}

/** Control point of the arc and curve tools. */
export function bulge(p0: XY, p1: XY): XY {
  return { x: (p0.x + p1.x) / 2, y: Math.min(p0.y, p1.y) - Math.max(25, Math.abs(p1.x - p0.x) * 0.35) };
}

export function curvePoints(d: DrawingObject, p: XY[]): XY[] {
  const [p0, p1 = p0, p2 = p1] = p;
  const double = d.type === 'double_curve' && p.length >= 3;
  const c = bulge(p0, p1);
  return Array.from({ length: 25 }, (_, i) => {
    const t = i / 24;
    const u = 1 - t;
    if (!double) {
      return { x: u * u * p0.x + 2 * u * t * c.x + t * t * p1.x, y: u * u * p0.y + 2 * u * t * c.y + t * t * p1.y };
    }
    return {
      x: u ** 3 * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p1.x + t ** 3 * p2.x,
      y: u ** 3 * p0.y + 3 * u * u * t * p0.y + 3 * u * t * t * p2.y + t ** 3 * p2.y,
    };
  });
}

/** Volume-weighted average price from the anchor bar onwards. */
export function vwapPoints(bars: Bar[], from: number, m: CoordMapper): XY[] {
  let total = 0;
  let volume = 0;
  const out: XY[] = [];
  for (const b of bars) {
    if (b.time < from) continue;
    const v = Math.max(0.0001, b.volume);
    total += ((b.high + b.low + b.close) / 3) * v;
    volume += v;
    out.push({ x: m.timeToX(b.time), y: m.priceToY(total / volume) });
  }
  return out;
}

/** Least-squares line through the closes between two times, with rails two deviations away. */
export function regressionLines(d: DrawingObject, p: TimedPoint[], m: CoordMapper): { upper: Segment; middle: Segment; lower: Segment } | null {
  const [p0, p1 = p0] = p;
  const from = Math.min(p0.raw.time, p1.raw.time);
  const to = Math.max(p0.raw.time, p1.raw.time);
  const subset = (m.bars ?? []).filter((b) => b.time >= from && b.time <= to);
  const n = subset.length;
  if (n < 2) return null;
  let sumX = 0, sumY = 0, sumXY = 0, sumXX = 0;
  subset.forEach((b, i) => {
    sumX += i;
    sumY += b.close;
    sumXY += i * b.close;
    sumXX += i * i;
  });
  const slope = (n * sumXY - sumX * sumY) / (n * sumXX - sumX * sumX || 1);
  const intercept = (sumY - slope * sumX) / n;
  const deviation = Math.sqrt(subset.reduce((total, b, i) => total + (b.close - intercept - slope * i) ** 2, 0) / n) * 2;
  const rail = (offset: number): Segment =>
    stretch(
      { x: m.timeToX(subset[0].time), y: m.priceToY(intercept + offset) },
      { x: m.timeToX(subset[n - 1].time), y: m.priceToY(intercept + slope * (n - 1) + offset) },
      d.extendLeft, d.extendRight, far(m)
    );
  return { upper: rail(deviation), middle: rail(0), lower: rail(-deviation) };
}

export function spiralPoints(p: XY[]): XY[] {
  const [p0, p1 = p0] = p;
  const base = Math.max(8, Math.hypot(p1.x - p0.x, p1.y - p0.y) * 0.15);
  const start = Math.atan2(p1.y - p0.y, p1.x - p0.x);
  const out: XY[] = [];
  for (let a = 0; a <= Math.PI * 6; a += 0.12) {
    const r = base * Math.pow(1.6180339, a / (Math.PI / 2));
    out.push({ x: p0.x + Math.cos(start + a) * r, y: p0.y + Math.sin(start + a) * r });
  }
  return out;
}

/** Start angle and signed sweep of the Fib wedge. */
export function wedgeAngles(p: XY[]) {
  const [p0, p1 = p0, p2 = p1] = p;
  const start = Math.atan2(p1.y - p0.y, p1.x - p0.x);
  const end = Math.atan2(p2.y - p0.y, p2.x - p0.x);
  // The short way round from the first side to the second.
  return {
    start,
    sweep: Math.atan2(Math.sin(end - start), Math.cos(end - start)),
    length: Math.max(40, Math.hypot(p1.x - p0.x, p1.y - p0.y)),
  };
}

export function gannRect(d: DrawingObject, p: XY[]): Box {
  const [p0, p1 = p0] = p;
  const w = Math.max(20, Math.abs(p1.x - p0.x));
  const h = d.type === 'gann_square_fixed' ? w : Math.max(20, Math.abs(p1.y - p0.y));
  return { x: Math.min(p0.x, p1.x), y: Math.min(p0.y, p1.y), w, h };
}

/** Control point of the forecast curve. */
export const forecastControl = (p0: XY, p1: XY): XY => ({ x: (p0.x + p1.x) / 2, y: p0.y });

/* ------------------------------------------------------------------ notes */

export const noteLines = (text: string) => text.split('\n').slice(0, 8);

export function noteText(d: DrawingObject, price: string): string {
  if (d.type === 'price_label') return d.text ? `${d.text} ${price}` : price;
  if (d.type === 'price_note') return d.text ? `${price}\n${d.text}` : price;
  return d.text || (d.type === 'callout' ? 'Callout' : d.type === 'comment' ? 'Comment' : d.type === 'signpost' ? 'Signpost' : 'Note');
}

/** Where the words of a note tool sit, given the width of its widest line. */
export function noteBox(d: DrawingObject, p: XY[], textWidth: number): Box {
  const [p0, p1] = p;
  const size = d.style.fontSize ?? 12;
  const lines = noteLines(noteText(d, '00000.00')).length;
  const w = textWidth + 16;
  const h = lines * size * 1.3 + 9;
  switch (d.type) {
    case 'text':
      return { x: p0.x, y: p0.y - h / 2, w: textWidth, h };
    case 'anchored_text':
      return { x: p0.x + 9, y: p0.y - h / 2, w: textWidth, h };
    case 'comment':
      return { x: p0.x - 12, y: p0.y - h - 10, w, h };
    case 'signpost':
      return { x: p0.x - w / 2, y: p0.y - h - 30, w, h };
    case 'price_label':
      return { x: p0.x + 9, y: p0.y - h / 2, w, h };
    case 'price_note':
      return { x: p0.x + 34, y: p0.y - h - 24, w, h };
    case 'anchored_note':
      return { x: p0.x + 14, y: p0.y - h / 2, w, h };
    case 'callout':
      return p1
        ? { x: p1.x, y: p1.y - h / 2, w, h }
        : { x: p0.x + 28, y: p0.y - 36, w, h };
    default: // note: a sheet hanging from its corner
      return { x: p0.x, y: p0.y, w: Math.max(w, 64), h: Math.max(h, 34) };
  }
}

export const TABLE_CELL = { w: 76, h: 20 };

export function tableRows(d: DrawingObject, price: string, time: string): string[][] {
  return d.tableData?.length
    ? d.tableData
    : [['Setup', d.text || 'Key level'], ['Price', price], ['Time', time]];
}

export const emojiSize = (d: DrawingObject) => Math.max(18, (d.style.fontSize ?? 16) * 1.4);

/* --------------------------------------------------------------- hit test */

export function distanceToSegment(px: number, py: number, a: XY, b: XY): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - a.x, py - a.y);
  const t = Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / lenSq));
  return Math.hypot(px - (a.x + t * dx), py - (a.y + t * dy));
}

function insidePolygon(px: number, py: number, poly: XY[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > py !== b.y > py && px < ((b.x - a.x) * (py - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

const nearPath = (px: number, py: number, path: XY[]) =>
  path.some((p, i) => i > 0 && distanceToSegment(px, py, path[i - 1], p) <= 8);

/** Whether the point touches one of these tools; null when the tool is not handled here. */
export function hitSpecial(d: DrawingObject, p: TimedPoint[], px: number, py: number, m: CoordMapper): boolean | null {
  const [p0, p1 = p0] = p;
  const filled = d.style.showFill !== false;
  const inBox = (b: Box, pad = 6) =>
    px >= b.x - pad && px <= b.x + b.w + pad && py >= b.y - pad && py <= b.y + b.h + pad;
  switch (d.type) {
    case 'channel':
    case 'flat_top_bottom':
    case 'disjoint_channel': {
      const { top, bottom } = channelLines(d, p, m);
      return nearPath(px, py, top) || nearPath(px, py, bottom) ||
        (filled && insidePolygon(px, py, [top[0], top[1], bottom[1], bottom[0]]));
    }
    case 'pitchfork':
    case 'schiff_pitchfork':
    case 'mod_schiff_pitchfork':
    case 'inside_pitchfork': {
      const l = pitchforkLines(d, p, m);
      return [l.median, l.upper, l.lower, l.base, l.handle].some((s) => nearPath(px, py, s));
    }
    case 'speed_fan':
    case 'gann_fan':
    case 'pitchfan':
      return fanRays(d, p, m).some((r) => nearPath(px, py, [r.from, r.to]));
    case 'fib_channel':
      return fibChannelLines(d, p, m).some((l) => nearPath(px, py, l.line));
    case 'fib_time_zone':
    case 'trend_fib_time':
    case 'cyclic_lines':
      return timeLines(d, p, m).some((l) => Math.abs(px - l.x) <= 8) || (p.length > 1 && nearPath(px, py, p));
    case 'time_cycles':
      return cycleArcs(p, m).some((a) => py <= a.cy + 8 && Math.abs(Math.hypot(px - a.cx, py - a.cy) - a.r) <= 9);
    case 'sine_line':
      return nearPath(px, py, sinePoints(p, m));
    case 'arc':
    case 'curve':
    case 'double_curve': {
      const path = curvePoints(d, p);
      return nearPath(px, py, path) || (d.type === 'arc' && filled && insidePolygon(px, py, path));
    }
    case 'polyline':
      return nearPath(px, py, [...p, p0]) || (filled && insidePolygon(px, py, p));
    case 'anchored_vwap':
      return nearPath(px, py, vwapPoints(m.bars ?? [], p0.raw.time, m));
    case 'regression_trend': {
      const lines = regressionLines(d, p, m);
      if (!lines) return nearPath(px, py, p);
      const { upper, middle, lower } = lines;
      return nearPath(px, py, upper) || nearPath(px, py, middle) || nearPath(px, py, lower) ||
        (filled && insidePolygon(px, py, [upper[0], upper[1], lower[1], lower[0]]));
    }
    case 'speed_arcs':
    case 'fib_circles': {
      const radius = Math.max(12, Math.hypot(p1.x - p0.x, p1.y - p0.y));
      const ratios = visibleLevels(d).map((l) => l.ratio);
      const away = Math.hypot(px - p0.x, py - p0.y);
      if (d.type === 'speed_arcs' && (p1.y < p0.y ? py > p0.y + 8 : py < p0.y - 8)) return false;
      return ratios.some((r) => Math.abs(away - radius * r) <= 9) || nearPath(px, py, [p0, p1]);
    }
    case 'fib_spiral':
      return nearPath(px, py, spiralPoints(p)) || nearPath(px, py, [p0, p1]);
    case 'fib_wedge': {
      const { start, sweep, length } = wedgeAngles(p);
      const outer = Math.max(1, ...visibleLevels(d).map((l) => l.ratio)) * length;
      const turn = Math.atan2(Math.sin(Math.atan2(py - p0.y, px - p0.x) - start), Math.cos(Math.atan2(py - p0.y, px - p0.x) - start));
      const between = sweep >= 0 ? turn >= -0.05 && turn <= sweep + 0.05 : turn <= 0.05 && turn >= sweep - 0.05;
      return between && Math.hypot(px - p0.x, py - p0.y) <= outer + 9;
    }
    case 'gann_box':
    case 'gann_square':
    case 'gann_square_fixed':
      return inBox(gannRect(d, p), 8);
    case 'xabcd':
    case 'cypher':
    case 'abcd':
    case 'triangle_pattern':
    case 'three_drives':
    case 'head_shoulders': {
      if (nearPath(px, py, p)) return true;
      const skips = p.slice(2).map((q, i) => [p[i], q] as Segment);
      if (d.type !== 'head_shoulders' && skips.some((s) => nearPath(px, py, s))) return true;
      if (d.type === 'xabcd' || d.type === 'cypher') {
        return filled && (insidePolygon(px, py, p.slice(0, 3)) || insidePolygon(px, py, p.slice(2, 5)));
      }
      if (d.type === 'head_shoulders') {
        return filled && [0, 2, 4].some((i) => insidePolygon(px, py, p.slice(i, i + 3)));
      }
      return d.type === 'triangle_pattern' && filled && insidePolygon(px, py, [p[0], p[2] ?? p1, p[3] ?? p1, p1]);
    }
    case 'forecast': {
      const c = forecastControl(p0, p1);
      const path = Array.from({ length: 25 }, (_, i) => {
        const t = i / 24;
        const u = 1 - t;
        return { x: u * u * p0.x + 2 * u * t * c.x + t * t * p1.x, y: u * u * p0.y + 2 * u * t * c.y + t * t * p1.y };
      });
      const tagY = p1.y + (p1.y <= p0.y ? -18 : 18);
      return nearPath(px, py, path) || inBox({ x: p1.x - 80, y: tagY - 9, w: 160, h: 18 }, 3) ||
        inBox({ x: p0.x - 30, y: p0.y + 9, w: 60, h: 18 }, 3);
    }
    case 'sector': {
      const r = Math.max(15, Math.hypot(p1.x - p0.x, p1.y - p0.y));
      const angle = Math.atan2(p1.y - p0.y, p1.x - p0.x);
      const turn = Math.atan2(py - p0.y, px - p0.x) - angle;
      return Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) <= 0.45 && Math.hypot(px - p0.x, py - p0.y) <= r + 8;
    }
    case 'bars_pattern': {
      if (!d.barsPatternData?.length) return null;
      const anchor = p1.raw;
      const base = d.barsPatternData[0].close || 1;
      const flip = d.barsPatternFlip ? -1 : 1;
      const mirror = d.barsPatternMirror ? -1 : 1;
      return d.barsPatternData.some((b) => {
        const x = m.timeToX(anchor.time + b.dt * mirror);
        const a = m.priceToY(anchor.price + (b.high - base) * flip);
        const z = m.priceToY(anchor.price + (b.low - base) * flip);
        return Math.abs(px - x) <= 8 && py >= Math.min(a, z) - 8 && py <= Math.max(a, z) + 8;
      });
    }
    case 'price_range':
    case 'date_range':
    case 'price_date_range': {
      const box = { x: Math.min(p0.x, p1.x), y: Math.min(p0.y, p1.y), w: Math.abs(p1.x - p0.x), h: Math.abs(p1.y - p0.y) };
      const lines = d.type === 'price_date_range' ? 2 : 1;
      const labelY = p1.y <= p0.y ? box.y - 3 - lines * 20 : box.y + box.h + 3;
      return inBox(box, 8) || inBox({ x: box.x + box.w / 2 - 70, y: labelY, w: 140, h: lines * 20 }, 2);
    }
    case 'info_line':
    case 'trend_angle': {
      // The label written beside the middle of the line can be tapped too.
      const mx = (p0.x + p1.x) / 2;
      const my = (p0.y + p1.y) / 2 - 11;
      const half = d.type === 'info_line' ? 80 : 24;
      return inBox({ x: mx - half, y: my - 8, w: half * 2, h: 16 }, 2) ? true : null;
    }
    case 'anchored_vp':
      return px >= p0.x - 8 && px <= p0.x + 140 && vwapRange(m, p0.raw.time, py);
    case 'highlighter':
      return p.some((q, i) => i > 0 && distanceToSegment(px, py, p[i - 1], q) <= Math.max(9, d.style.lineWidth / 2));
    case 'text':
    case 'anchored_text':
    case 'note':
    case 'anchored_note':
    case 'comment':
    case 'signpost':
    case 'price_label':
    case 'price_note':
    case 'callout': {
      const size = d.style.fontSize ?? 12;
      const widest = Math.max(...noteLines(noteText(d, '00000.00')).map((s) => s.length));
      if (inBox(noteBox(d, p, widest * size * 0.56))) return true;
      if (d.type === 'signpost') return nearPath(px, py, [p0, { x: p0.x, y: p0.y - 30 }]);
      if (d.type === 'callout' || d.type === 'price_note') {
        const b = noteBox(d, p, widest * size * 0.56);
        return nearPath(px, py, [p0, { x: b.x + 10, y: b.y + b.h / 2 }]);
      }
      return false;
    }
    case 'table': {
      const rows = tableRows(d, '', '');
      const columns = Math.max(...rows.map((r) => r.length));
      return inBox({ x: p0.x, y: p0.y, w: columns * TABLE_CELL.w, h: rows.length * TABLE_CELL.h });
    }
    case 'emoji': {
      const size = emojiSize(d);
      return inBox({ x: p0.x - size / 2, y: p0.y - size / 2, w: size, h: size });
    }
    case 'pin':
      return inBox({ x: p0.x - 8, y: p0.y - 24, w: 16 + (d.text ? d.text.length * 7 : 0), h: 24 });
    case 'flag':
      return inBox({ x: p0.x, y: p0.y - 24, w: 18, h: 24 }) ||
        (!!d.text && inBox({ x: p0.x + 18, y: p0.y - 8, w: d.text.length * 7, h: 16 }, 2));
    case 'arrow_up':
      return inBox({ x: p0.x - 10, y: p0.y, w: 20, h: 22 });
    case 'arrow_down':
      return inBox({ x: p0.x - 10, y: p0.y - 22, w: 20, h: 22 });
    case 'arrow_marker':
      return inBox({ x: p0.x - 24, y: p0.y - 20, w: 28, h: 24 });
    default:
      return null;
  }
}

/** True when `y` is between the lowest and highest price traded since `from`. */
function vwapRange(m: CoordMapper, from: number, y: number): boolean {
  let low = Infinity;
  let high = -Infinity;
  for (const b of m.bars ?? []) {
    if (b.time < from) continue;
    low = Math.min(low, b.low);
    high = Math.max(high, b.high);
  }
  return low <= high && y >= m.priceToY(high) - 8 && y <= m.priceToY(low) + 8;
}
