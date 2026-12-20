import type {
  AnchorPoint,
  Bar,
  DrawingObject,
  DrawingToolType,
  PaperOrder,
  PaperPosition,
  PriceAlert,
} from '../../types/trading';
import { computeVPVR } from '../../engine/indicators';
import { formatFullTimestamp, formatPrice } from '../../utils/format';
import { getDrawingHandles, paintHandles } from './drawingHandles';
import { DEFAULT_FIB_LEVELS, gannAngleName, visibleLevels } from './drawingLevels';
import { DOWN_COLOR, POSITION_PROFIT_COLOR, POSITION_STOP_COLOR, UP_COLOR } from './drawingDefaults';
import {
  TABLE_CELL, bulge, channelLines, curvePoints, cycleArcs, emojiSize, fanRays, fibChannelLines,
  forecastControl, gannRect, hitSpecial, noteBox, noteLines, noteText, pitchforkLines,
  regressionLines, sinePoints, spiralPoints, stretch, tableRows, timeLines, vwapPoints,
  wedgeAngles, type XY,
} from './drawingGeometry';

export interface CoordMapper {
  timeToX: (time: number) => number;
  priceToY: (price: number) => number;
  paneWidth: number;
  paneHeight: number;
  paneTop?: number;
  precision: number;
  isDark: boolean;
  bars?: Bar[];
  /** Radius of selection handles; larger on touch screens. */
  handleRadius?: number;
  /** Chart background, used to break a line behind a label written on it. */
  bgColor?: string;
}

export { DEFAULT_FIB_LEVELS };

export function getRequiredPointsForTool(tool: DrawingToolType): number {
  switch (tool) {
    case 'hline':
    case 'hray':
    case 'vline':
    case 'cross_line':
    case 'anchored_vwap':
    case 'anchored_vp':
    case 'text':
    case 'anchored_text':
    case 'note':
    case 'anchored_note':
    case 'pin':
    case 'comment':
    case 'signpost':
    case 'price_label':
    case 'price_note':
    case 'arrow_marker':
    case 'arrow_up':
    case 'arrow_down':
    case 'flag':
    case 'table':
    case 'emoji':
      return 1;
    case 'channel':
    case 'flat_top_bottom':
    case 'disjoint_channel':
    case 'pitchfork':
    case 'schiff_pitchfork':
    case 'mod_schiff_pitchfork':
    case 'inside_pitchfork':
    case 'fib_extension':
    case 'fib_channel':
    case 'trend_fib_time':
    case 'fib_wedge':
    case 'pitchfan':
    case 'triangle':
    case 'rotated_rect':
    case 'double_curve':
      return 3;
    case 'abcd':
    case 'triangle_pattern':
    case 'three_drives':
    case 'elliott_correction':
    case 'elliott_double':
      return 4;
    case 'xabcd':
    case 'cypher':
    case 'elliott_impulse':
      return 5;
    case 'head_shoulders':
    case 'elliott_triple':
    case 'elliott_triangle':
      return 6;
    case 'brush':
    case 'highlighter':
      return -1; // Freehand stroke
    case 'path':
    case 'polyline':
    case 'ghost_feed':
      return 0; // Multi-click until double-click / Finish
    default:
      return 2;
  }
}

function setDash(ctx: CanvasRenderingContext2D, style: 'solid' | 'dashed' | 'dotted') {
  if (style === 'dashed') ctx.setLineDash([6, 4]);
  else if (style === 'dotted') ctx.setLineDash([2, 3]);
  else ctx.setLineDash([]);
}

function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function drawArrowHead(
  ctx: CanvasRenderingContext2D,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  size = 9
) {
  const angle = Math.atan2(toY - fromY, toX - fromX);
  ctx.beginPath();
  ctx.moveTo(toX, toY);
  ctx.lineTo(toX - size * Math.cos(angle - Math.PI / 6), toY - size * Math.sin(angle - Math.PI / 6));
  ctx.moveTo(toX, toY);
  ctx.lineTo(toX - size * Math.cos(angle + Math.PI / 6), toY - size * Math.sin(angle + Math.PI / 6));
  ctx.stroke();
}

export function hitTestDrawing(
  d: DrawingObject,
  px: number,
  py: number,
  mapper: CoordMapper
): { hit: boolean; handleIndex: number } {
  if (d.visible === false || d.points.length === 0) return { hit: false, handleIndex: -1 };
  const pts = d.points.map((p) => ({
    x: mapper.timeToX(p.time),
    y: mapper.priceToY(p.price),
  }));

  for (let i = 0; i < pts.length; i++) {
    if (Math.hypot(px - pts[i].x, py - pts[i].y) <= 10) {
      return { hit: true, handleIndex: i };
    }
  }

  const p0 = pts[0];
  const p1 = pts[1] || p0;

  const special = hitSpecial(d, d.points.map((raw, i) => ({ ...pts[i], raw })), px, py, mapper);
  if (special !== null) return { hit: special, handleIndex: -1 };

  switch (d.type) {
    case 'hline':
      return { hit: Math.abs(py - p0.y) <= 8, handleIndex: -1 };
    case 'hray':
      return { hit: px >= p0.x - 6 && Math.abs(py - p0.y) <= 8, handleIndex: -1 };
    case 'vline':
      return { hit: Math.abs(px - p0.x) <= 8, handleIndex: -1 };
    case 'cross_line':
      return { hit: Math.abs(px - p0.x) <= 8 || Math.abs(py - p0.y) <= 8, handleIndex: -1 };
    case 'trendline':
    case 'arrow':
    case 'info_line':
    case 'trend_angle': {
      if (d.extendLeft || d.extendRight) {
        const dx = p1.x - p0.x;
        const dy = p1.y - p0.y;
        const len = Math.hypot(dx, dy) || 1;
        const scale = mapper.paneWidth * 2;
        const sx = d.extendLeft ? p0.x - (dx / len) * scale : p0.x;
        const sy = d.extendLeft ? p0.y - (dy / len) * scale : p0.y;
        const ex = d.extendRight ? p1.x + (dx / len) * scale : p1.x;
        const ey = d.extendRight ? p1.y + (dy / len) * scale : p1.y;
        return { hit: distToSegment(px, py, sx, sy, ex, ey) <= 8, handleIndex: -1 };
      }
      return { hit: distToSegment(px, py, p0.x, p0.y, p1.x, p1.y) <= 8, handleIndex: -1 };
    }
    case 'ray': {
      const dx = p1.x - p0.x;
      const dy = p1.y - p0.y;
      const len = Math.hypot(dx, dy) || 1;
      const ex = p0.x + (dx / len) * mapper.paneWidth * 2;
      const ey = p0.y + (dy / len) * mapper.paneWidth * 2;
      return { hit: distToSegment(px, py, p0.x, p0.y, ex, ey) <= 8, handleIndex: -1 };
    }
    case 'extended': {
      const dx = p1.x - p0.x;
      const dy = p1.y - p0.y;
      const len = Math.hypot(dx, dy) || 1;
      const sx = p0.x - (dx / len) * mapper.paneWidth * 2;
      const sy = p0.y - (dy / len) * mapper.paneWidth * 2;
      const ex = p0.x + (dx / len) * mapper.paneWidth * 2;
      const ey = p0.y + (dy / len) * mapper.paneWidth * 2;
      return { hit: distToSegment(px, py, sx, sy, ex, ey) <= 8, handleIndex: -1 };
    }
    case 'rect': {
      const { left, right } = rectSpan(d, p0.x, p1.x, mapper);
      const top = Math.min(p0.y, p1.y);
      const bottom = Math.max(p0.y, p1.y);
      const hit = px >= left - 8 && px <= right + 8 && py >= top - 8 && py <= bottom + 8;
      return { hit, handleIndex: -1 };
    }
    case 'rotated_rect':
    case 'fib_retracement':
    case 'fib_extension':
    case 'gann_box':
    case 'gann_square':
    case 'gann_square_fixed':
    case 'price_range':
    case 'date_range':
    case 'price_date_range':
    case 'fixed_vp':
    case 'bars_pattern':
    case 'regression_trend':
    case 'forecast':
    case 'projection': {
      const xs = pts.map((pt) => pt.x);
      const ys = pts.map((pt) => pt.y);
      const minX = Math.min(...xs) - 8;
      const maxX = Math.max(...xs) + 8;
      const minY = Math.min(...ys) - 8;
      const maxY = Math.max(...ys) + 8;
      return { hit: px >= minX && px <= maxX && py >= minY && py <= maxY, handleIndex: -1 };
    }
    case 'long_position':
    case 'short_position': {
      const p2 = pts[2] || p1;
      const minX = Math.min(p0.x, p1.x) - 6;
      const maxX = Math.max(p0.x, p1.x) + 6;
      const minY = Math.min(p0.y, p1.y, p2.y) - 6;
      const maxY = Math.max(p0.y, p1.y, p2.y) + 6;
      return { hit: px >= minX && px <= maxX && py >= minY && py <= maxY, handleIndex: -1 };
    }
    case 'ellipse':
    case 'circle':
    case 'fib_circles':
    case 'speed_arcs': {
      const r = Math.max(12, Math.hypot(p1.x - p0.x, p1.y - p0.y));
      if (d.type === 'circle' || d.type === 'fib_circles') {
        return { hit: Math.abs(Math.hypot(px - p0.x, py - p0.y) - r) <= 12 || Math.hypot(px - p0.x, py - p0.y) <= r, handleIndex: -1 };
      }
      const cx = (p0.x + p1.x) / 2;
      const cy = (p0.y + p1.y) / 2;
      const rx = Math.max(8, Math.abs(p1.x - p0.x) / 2);
      const ry = Math.max(8, Math.abs(p1.y - p0.y) / 2);
      const norm = ((px - cx) ** 2) / (rx ** 2) + ((py - cy) ** 2) / (ry ** 2);
      return { hit: norm <= 1.25, handleIndex: -1 };
    }
    default: {
      for (let i = 1; i < pts.length; i++) {
        if (distToSegment(px, py, pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y) <= 9) {
          return { hit: true, handleIndex: -1 };
        }
      }
      return { hit: Math.hypot(px - p0.x, py - p0.y) <= 12, handleIndex: -1 };
    }
  }
}

export function renderDrawing(
  ctx: CanvasRenderingContext2D,
  d: DrawingObject,
  mapper: CoordMapper,
  selected: boolean
) {
  if (d.visible === false || d.points.length === 0) return;
  const pts = d.points.map((p) => ({
    x: mapper.timeToX(p.time),
    y: mapper.priceToY(p.price),
    raw: p,
  }));

  ctx.save();
  ctx.strokeStyle = d.style.color;
  ctx.fillStyle = d.style.color;
  ctx.lineWidth = d.style.lineWidth || 1.5;
  setDash(ctx, d.style.lineStyle);

  const p0 = pts[0];
  const p1 = pts[1] || p0;
  const p2 = pts[2] || p1;

  // A label set to "Middle" sits ON the line: cut the line away behind the words (as TradingView
  // does) so text and line do not run into each other.
  const labelGap = lineLabelGap(ctx, d, pts, mapper);
  if (labelGap) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(-1e5, -1e5, 2e5, 2e5);
    const c = Math.cos(labelGap.angle), sn = Math.sin(labelGap.angle);
    const corner = (dx: number, dy: number): [number, number] => [labelGap.x + dx * c - dy * sn, labelGap.y + dx * sn + dy * c];
    const [l, r, t, b] = [labelGap.left, labelGap.right, -labelGap.halfH, labelGap.halfH];
    const quad = [corner(l, t), corner(r, t), corner(r, b), corner(l, b)];
    ctx.moveTo(quad[0][0], quad[0][1]);
    for (let i = 1; i < 4; i++) ctx.lineTo(quad[i][0], quad[i][1]);
    ctx.closePath();
    ctx.clip('evenodd');
  }

  switch (d.type) {
    case 'trendline':
    case 'arrow':
    case 'info_line':
    case 'trend_angle': {
      const dx = p1.x - p0.x;
      const dy = p1.y - p0.y;
      const len = Math.hypot(dx, dy) || 1;
      const scale = Math.max(mapper.paneWidth, mapper.paneHeight) * 2;
      const sx = d.extendLeft ? p0.x - (dx / len) * scale : p0.x;
      const sy = d.extendLeft ? p0.y - (dy / len) * scale : p0.y;
      const ex = d.extendRight ? p1.x + (dx / len) * scale : p1.x;
      const ey = d.extendRight ? p1.y + (dy / len) * scale : p1.y;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(ex, ey);
      ctx.stroke();

      if (d.type === 'arrow') {
        drawArrowHead(ctx, p0.x, p0.y, p1.x, p1.y, 10);
      }
      if (d.type === 'info_line' || d.type === 'trend_angle') {
        const dp = p1.raw.price - p0.raw.price;
        const pct = p0.raw.price !== 0 ? (dp / p0.raw.price) * 100 : 0;
        const angle = (-Math.atan2(dy, dx) * 180) / Math.PI;
        const label =
          d.type === 'trend_angle'
            ? `${angle.toFixed(1)}°`
            : `${dp >= 0 ? '+' : ''}${formatPrice(dp, mapper.precision)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%) · ${angle.toFixed(1)}°`;
        ctx.font = '600 10px "JetBrains Mono", monospace';
        const mx = (p0.x + p1.x) / 2;
        const my = (p0.y + p1.y) / 2 - 8;
        const tw = ctx.measureText(label).width + 10;
        ctx.fillStyle = mapper.isDark ? 'rgba(19, 23, 34, 0.9)' : 'rgba(255,255,255,0.92)';
        ctx.fillRect(mx - tw / 2, my - 11, tw, 16);
        ctx.fillStyle = d.style.color;
        ctx.fillText(label, mx - tw / 2 + 5, my);
      }
      if (d.type === 'trend_angle') {
        ctx.save();
        ctx.setLineDash([3, 3]);
        ctx.globalAlpha = 0.5;
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p0.x + 48, p0.y);
        ctx.stroke();
        ctx.restore();
      }
      break;
    }

    case 'ray': {
      const dx = p1.x - p0.x;
      const dy = p1.y - p0.y;
      const len = Math.hypot(dx, dy) || 1;
      const scale = Math.max(mapper.paneWidth, mapper.paneHeight) * 2;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p0.x + (dx / len) * scale, p0.y + (dy / len) * scale);
      ctx.stroke();
      break;
    }

    case 'extended': {
      const dx = p1.x - p0.x;
      const dy = p1.y - p0.y;
      const len = Math.hypot(dx, dy) || 1;
      const scale = Math.max(mapper.paneWidth, mapper.paneHeight) * 2;
      ctx.beginPath();
      ctx.moveTo(p0.x - (dx / len) * scale, p0.y - (dy / len) * scale);
      ctx.lineTo(p0.x + (dx / len) * scale, p0.y + (dy / len) * scale);
      ctx.stroke();
      break;
    }

    case 'hline': {
      ctx.beginPath();
      ctx.moveTo(0, p0.y);
      ctx.lineTo(mapper.paneWidth, p0.y);
      ctx.stroke();
      ctx.font = '500 10px "JetBrains Mono", monospace';
      ctx.fillStyle = d.style.color;
      ctx.fillText(formatPrice(p0.raw.price, mapper.precision), 8, p0.y - 4);
      break;
    }

    case 'hray': {
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(mapper.paneWidth, p0.y);
      ctx.stroke();
      ctx.font = '500 10px "JetBrains Mono", monospace';
      ctx.fillText(formatPrice(p0.raw.price, mapper.precision), p0.x + 6, p0.y - 4);
      break;
    }

    case 'vline': {
      ctx.beginPath();
      ctx.moveTo(p0.x, 0);
      ctx.lineTo(p0.x, mapper.paneHeight);
      ctx.stroke();
      break;
    }

    case 'cross_line': {
      ctx.beginPath();
      ctx.moveTo(0, p0.y);
      ctx.lineTo(mapper.paneWidth, p0.y);
      ctx.moveTo(p0.x, 0);
      ctx.lineTo(p0.x, mapper.paneHeight);
      ctx.stroke();
      break;
    }

    case 'channel':
    case 'flat_top_bottom':
    case 'disjoint_channel': {
      const { top, bottom } = channelLines(d, pts, mapper);
      fillPath(ctx, d, [top[0], top[1], bottom[1], bottom[0]]);
      strokePath(ctx, top);
      strokePath(ctx, bottom);
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.globalAlpha = 0.6;
      strokePath(ctx, [middle(top[0], bottom[0]), middle(top[1], bottom[1])]);
      ctx.restore();
      break;
    }

    case 'regression_trend': {
      const lines = regressionLines(d, pts, mapper);
      if (!lines) break;
      const { upper, lower } = lines;
      fillPath(ctx, d, [upper[0], upper[1], lower[1], lower[0]]);
      strokePath(ctx, upper);
      strokePath(ctx, lower);
      ctx.save();
      ctx.setLineDash([4, 3]);
      strokePath(ctx, lines.middle);
      ctx.restore();
      break;
    }

    case 'pitchfork':
    case 'schiff_pitchfork':
    case 'mod_schiff_pitchfork':
    case 'inside_pitchfork': {
      const fork = pitchforkLines(d, pts, mapper);
      fillPath(ctx, d, [fork.upper[0], fork.upper[1], fork.lower[1], fork.lower[0]]);
      strokePath(ctx, fork.base);
      strokePath(ctx, fork.upper);
      strokePath(ctx, fork.lower);
      ctx.save();
      ctx.setLineDash([4, 4]);
      strokePath(ctx, fork.handle);
      ctx.restore();
      ctx.save();
      ctx.strokeStyle = '#2962FF';
      if (d.style.color.toUpperCase() === '#2962FF') ctx.strokeStyle = '#F23645';
      strokePath(ctx, fork.median);
      ctx.restore();
      break;
    }

    case 'fib_retracement':
    case 'fib_extension': {
      // Retracement: level = B - (B - A) * ratio. Extension: level = C + (B - A) * ratio.
      const extension = d.type === 'fib_extension';
      const used = extension ? [p0, p1, p2] : [p0, p1];
      const leftX = d.extendLeft ? 0 : Math.min(...used.map((p) => p.x));
      const rightX = d.extendRight ? mapper.paneWidth : Math.max(...used.map((p) => p.x), leftX + 120);
      const move = p1.raw.price - p0.raw.price;
      const priceOf = (ratio: number) =>
        extension ? p2.raw.price + move * ratio : p1.raw.price - move * ratio;

      ctx.save();
      ctx.setLineDash([4, 4]);
      strokePath(ctx, used);
      ctx.restore();

      ctx.font = '500 10px "JetBrains Mono", monospace';
      let previous: number | null = null;
      for (const level of visibleLevels(d)) {
        const price = priceOf(level.ratio);
        const y = mapper.priceToY(price);
        if (previous !== null) {
          band(ctx, d, level.color, leftX, Math.min(y, previous), rightX - leftX, Math.abs(y - previous));
        }
        previous = y;
        ctx.strokeStyle = level.color;
        strokePath(ctx, [{ x: leftX, y }, { x: rightX, y }]);
        ctx.fillStyle = level.color;
        ctx.fillText(
          `${ratioName(level.ratio)} (${formatPrice(price, mapper.precision)})`,
          Math.max(4, leftX + 4),
          y - 3
        );
      }
      break;
    }

    case 'fib_channel': {
      const lines = fibChannelLines(d, pts, mapper);
      ctx.font = '500 10px "JetBrains Mono", monospace';
      lines.forEach(({ level, line }, i) => {
        if (i > 0) {
          const before = lines[i - 1].line;
          tint(ctx, d, level.color, [before[0], before[1], line[1], line[0]]);
        }
        ctx.strokeStyle = level.color;
        strokePath(ctx, line);
        ctx.fillStyle = level.color;
        ctx.fillText(ratioName(level.ratio), p1.x + (p2.x - p1.x) * level.ratio + 4, p1.y + (p2.y - p1.y) * level.ratio - 3);
      });
      break;
    }

    case 'fib_time_zone':
    case 'trend_fib_time': {
      const lines = timeLines(d, pts, mapper);
      if (d.type === 'trend_fib_time') {
        ctx.save();
        ctx.setLineDash([4, 4]);
        strokePath(ctx, pts);
        ctx.restore();
      }
      ctx.font = '600 10px "JetBrains Mono", monospace';
      lines.forEach(({ x, level }, i) => {
        const color = level!.color;
        if (i > 0) band(ctx, d, color, lines[i - 1].x, 0, x - lines[i - 1].x, mapper.paneHeight);
        ctx.strokeStyle = color;
        strokePath(ctx, [{ x, y: 0 }, { x, y: mapper.paneHeight }]);
        ctx.fillStyle = color;
        ctx.fillText(String(level!.ratio), x + 3, mapper.paneHeight - 6);
      });
      break;
    }

    case 'speed_fan':
    case 'gann_fan':
    case 'pitchfan': {
      const rays = fanRays(d, pts, mapper);
      if (d.type !== 'gann_fan') {
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.globalAlpha = 0.6;
        if (d.type === 'speed_fan') {
          ctx.strokeRect(Math.min(p0.x, p1.x), Math.min(p0.y, p1.y), Math.abs(p1.x - p0.x), Math.abs(p1.y - p0.y));
        } else {
          strokePath(ctx, [p1, p2]);
        }
        ctx.restore();
      }
      ctx.font = '600 9.5px "JetBrains Mono", monospace';
      rays.forEach((ray, i) => {
        if (i > 0 && d.type !== 'speed_fan') tint(ctx, d, ray.level.color, [p0, rays[i - 1].to, ray.to]);
        ctx.strokeStyle = ray.level.color;
        strokePath(ctx, [ray.from, ray.to]);
        ctx.fillStyle = ray.level.color;
        const name = d.type === 'gann_fan' ? gannAngleName(ray.level.ratio) : ratioName(ray.level.ratio);
        ctx.fillText(name, ray.through.x + 4, ray.through.y + 3);
      });
      break;
    }

    case 'speed_arcs':
    case 'fib_circles': {
      const radius = Math.max(12, Math.hypot(p1.x - p0.x, p1.y - p0.y));
      // The speed arcs open towards the side the second point is on.
      const half = d.type === 'speed_arcs';
      const from = half ? (p1.y < p0.y ? Math.PI : 0) : 0;
      const to = half ? from + Math.PI : Math.PI * 2;
      ctx.save();
      ctx.setLineDash([4, 4]);
      strokePath(ctx, [p0, p1]);
      ctx.restore();
      ctx.font = '600 9.5px "JetBrains Mono", monospace';
      let inner = 0;
      for (const level of visibleLevels(d)) {
        const r = radius * level.ratio;
        if (d.style.showFill !== false) {
          ctx.save();
          ctx.fillStyle = level.color;
          ctx.globalAlpha = d.style.fillOpacity ?? 0.05;
          ctx.beginPath();
          ctx.arc(p0.x, p0.y, r, from, to);
          ctx.arc(p0.x, p0.y, inner, to, from, true);
          ctx.fill();
          ctx.restore();
        }
        inner = r;
        ctx.strokeStyle = level.color;
        ctx.beginPath();
        ctx.arc(p0.x, p0.y, r, from, to);
        ctx.stroke();
        ctx.fillStyle = level.color;
        ctx.fillText(ratioName(level.ratio), p0.x + 3, half && p1.y >= p0.y ? p0.y + r - 3 : p0.y - r - 3);
      }
      break;
    }

    case 'fib_spiral': {
      strokePath(ctx, spiralPoints(pts));
      ctx.save();
      ctx.setLineDash([4, 4]);
      strokePath(ctx, [p0, p1]);
      ctx.restore();
      break;
    }

    case 'fib_wedge': {
      const { start: a1, sweep, length: len } = wedgeAngles(pts);
      const back = sweep < 0;
      const edge = (a: number): XY => ({ x: p0.x + Math.cos(a) * len, y: p0.y + Math.sin(a) * len });
      strokePath(ctx, [edge(a1), p0, edge(a1 + sweep)]);
      ctx.font = '600 9.5px "JetBrains Mono", monospace';
      let inner = 0;
      for (const level of visibleLevels(d)) {
        const r = len * level.ratio;
        if (d.style.showFill !== false) {
          ctx.save();
          ctx.fillStyle = level.color;
          ctx.globalAlpha = d.style.fillOpacity ?? 0.06;
          ctx.beginPath();
          ctx.arc(p0.x, p0.y, r, a1, a1 + sweep, back);
          ctx.arc(p0.x, p0.y, inner, a1 + sweep, a1, !back);
          ctx.fill();
          ctx.restore();
        }
        inner = r;
        ctx.strokeStyle = level.color;
        ctx.beginPath();
        ctx.arc(p0.x, p0.y, r, a1, a1 + sweep, back);
        ctx.stroke();
        ctx.fillStyle = level.color;
        ctx.fillText(ratioName(level.ratio), p0.x + Math.cos(a1) * r + 3, p0.y + Math.sin(a1) * r - 3);
      }
      break;
    }

    case 'gann_box':
    case 'gann_square':
    case 'gann_square_fixed': {
      const { x, y, w: width, h: height } = gannRect(d, pts);
      const levels = visibleLevels(d).filter((l) => l.ratio >= 0 && l.ratio <= 1);
      ctx.font = '600 9px "JetBrains Mono", monospace';
      levels.forEach((level, i) => {
        const before = i > 0 ? levels[i - 1].ratio : null;
        if (before !== null) {
          band(ctx, d, level.color, x, y + height * before, width, height * (level.ratio - before));
        }
        ctx.strokeStyle = level.color;
        strokePath(ctx, [{ x, y: y + height * level.ratio }, { x: x + width, y: y + height * level.ratio }]);
        strokePath(ctx, [{ x: x + width * level.ratio, y }, { x: x + width * level.ratio, y: y + height }]);
        ctx.fillStyle = level.color;
        ctx.fillText(ratioName(level.ratio), x - 24, y + height * level.ratio + 3);
        ctx.fillText(ratioName(level.ratio), x + width * level.ratio - 6, y + height + 11);
      });
      ctx.strokeRect(x, y, width, height);
      if (d.type === 'gann_box') {
        strokePath(ctx, [{ x, y: y + height }, { x: x + width, y }]);
      } else {
        // A Gann square adds angle lines and quarter arcs from its lower corner.
        const corner = { x, y: y + height };
        for (const level of levels.filter((l) => l.ratio > 0)) {
          ctx.strokeStyle = level.color;
          ctx.beginPath();
          ctx.ellipse(corner.x, corner.y, width * level.ratio, height * level.ratio, 0, -Math.PI / 2, 0);
          ctx.stroke();
        }
        ctx.strokeStyle = d.style.color;
        strokePath(ctx, [corner, { x: x + width, y }]);
        strokePath(ctx, [corner, { x: x + width / 2, y }]);
        strokePath(ctx, [corner, { x: x + width, y: y + height / 2 }]);
      }
      break;
    }

    case 'xabcd':
    case 'cypher':
    case 'abcd':
    case 'triangle_pattern':
    case 'three_drives':
    case 'head_shoulders':
    case 'elliott_impulse':
    case 'elliott_correction':
    case 'elliott_triangle':
    case 'elliott_double':
    case 'elliott_triple': {
      paintPattern(ctx, d, pts, mapper);
      break;
    }

    case 'cyclic_lines': {
      for (const { x } of timeLines(d, pts, mapper)) {
        strokePath(ctx, [{ x, y: 0 }, { x, y: mapper.paneHeight }]);
      }
      break;
    }

    case 'time_cycles': {
      for (const arc of cycleArcs(pts, mapper)) {
        ctx.beginPath();
        ctx.arc(arc.cx, arc.cy, arc.r, Math.PI, 0);
        if (d.style.showFill !== false) {
          ctx.save();
          ctx.fillStyle = d.style.fillColor || d.style.color;
          ctx.globalAlpha = d.style.fillOpacity ?? 0.1;
          ctx.fill();
          ctx.restore();
        }
        ctx.stroke();
      }
      break;
    }

    case 'sine_line': {
      strokePath(ctx, sinePoints(pts, mapper));
      break;
    }

    case 'long_position':
    case 'short_position': {
      paintPosition(ctx, d, pts, mapper, selected);
      break;
    }

    case 'forecast': {
      // A dashed curve from today's price to the expected one, with a tag at each end.
      const control = forecastControl(p0, p1);
      ctx.save();
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.quadraticCurveTo(control.x, control.y, p1.x, p1.y);
      ctx.stroke();
      ctx.restore();
      drawArrowHead(ctx, control.x, control.y, p1.x, p1.y, 10);
      for (const p of [p0, p1]) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
        ctx.fill();
      }
      const change = percent(p0.raw.price, p1.raw.price);
      tag(ctx, d, formatPrice(p0.raw.price, mapper.precision), p0.x, p0.y + 18, d.style.color);
      tag(
        ctx, d,
        `${formatPrice(p1.raw.price, mapper.precision)}  ${signed(change)}%  in ${duration(p1.raw.time - p0.raw.time)}`,
        p1.x, p1.y + (p1.y <= p0.y ? -18 : 18),
        change >= 0 ? UP_COLOR : DOWN_COLOR
      );
      break;
    }

    case 'projection': {
      const base = { x: p1.x, y: p0.y };
      fillPath(ctx, d, [p0, p1, base]);
      strokePath(ctx, [p0, p1]);
      ctx.save();
      ctx.setLineDash([4, 4]);
      strokePath(ctx, [p0, base, p1]);
      ctx.restore();
      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.fillStyle = d.style.textColor || d.style.color;
      ctx.fillText(`Proj ${signed(percent(p0.raw.price, p1.raw.price))}%`, p1.x + 6, (p0.y + p1.y) / 2);
      break;
    }

    case 'sector': {
      const r = Math.max(15, Math.hypot(p1.x - p0.x, p1.y - p0.y));
      const angle = Math.atan2(p1.y - p0.y, p1.x - p0.x);
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.arc(p0.x, p0.y, r, angle - 0.4, angle + 0.4);
      ctx.closePath();
      if (d.style.showFill !== false) {
        ctx.save();
        ctx.fillStyle = d.style.fillColor || d.style.color;
        ctx.globalAlpha = d.style.fillOpacity ?? 0.18;
        ctx.fill();
        ctx.restore();
      }
      ctx.stroke();
      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.fillStyle = d.style.textColor || d.style.color;
      ctx.fillText(`${signed(percent(p0.raw.price, p1.raw.price))}%`, p1.x + 6, p1.y);
      break;
    }

    case 'bars_pattern': {
      if (d.barsPatternData && d.barsPatternData.length > 0) {
        const anchorPrice = p1.raw.price || p0.raw.price;
        const anchorTime = p1.raw.time || p0.raw.time;
        const baseClose = d.barsPatternData[0].close || 1;
        const flipMul = d.barsPatternFlip ? -1 : 1;
        const mirrorMul = d.barsPatternMirror ? -1 : 1;
        ctx.globalAlpha = 0.72;
        for (const item of d.barsPatternData) {
          const x = mapper.timeToX(anchorTime + item.dt * mirrorMul);
          const mapP = (val: number) => anchorPrice + (val - baseClose) * flipMul;
          const hy = mapper.priceToY(mapP(item.high));
          const ly = mapper.priceToY(mapP(item.low));
          const oy = mapper.priceToY(mapP(item.open));
          const cy = mapper.priceToY(mapP(item.close));
          ctx.strokeStyle = cy <= oy ? d.style.upColor || UP_COLOR : d.style.downColor || DOWN_COLOR;
          ctx.beginPath();
          ctx.moveTo(x, hy);
          ctx.lineTo(x, ly);
          ctx.stroke();
          ctx.fillStyle = ctx.strokeStyle;
          ctx.fillRect(x - 2.5, Math.min(oy, cy), 5, Math.max(1.5, Math.abs(cy - oy)));
        }
      } else {
        ctx.strokeRect(Math.min(p0.x, p1.x), Math.min(p0.y, p1.y), Math.abs(p1.x - p0.x), Math.abs(p1.y - p0.y));
        ctx.font = '600 10px "DM Sans", sans-serif';
        ctx.fillText('Bars Pattern', Math.min(p0.x, p1.x) + 6, Math.min(p0.y, p1.y) + 14);
      }
      break;
    }

    case 'ghost_feed': {
      ctx.save();
      ctx.globalAlpha = 0.52;
      for (let s = 1; s < pts.length; s++) {
        const a = pts[s - 1];
        const b = pts[s];
        const steps = Math.max(4, Math.min(18, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / 14)));
        for (let k = 0; k < steps; k++) {
          const t0 = k / steps;
          const t1 = (k + 1) / steps;
          const cx = a.x + (b.x - a.x) * ((t0 + t1) / 2);
          const openY = a.y + (b.y - a.y) * t0 + Math.sin(k * 1.9 + s) * 6;
          const closeY = a.y + (b.y - a.y) * t1 + Math.cos(k * 2.3 + s) * 6;
          const highY = Math.min(openY, closeY) - 4 - ((k * 3) % 5);
          const lowY = Math.max(openY, closeY) + 4 + ((k * 2) % 5);
          const bull = closeY <= openY;
          ctx.strokeStyle = bull ? d.style.upColor || UP_COLOR : d.style.downColor || DOWN_COLOR;
          ctx.fillStyle = ctx.strokeStyle;
          ctx.beginPath();
          ctx.moveTo(cx, highY);
          ctx.lineTo(cx, lowY);
          ctx.stroke();
          ctx.fillRect(cx - 2.5, Math.min(openY, closeY), 5, Math.max(2, Math.abs(closeY - openY)));
        }
      }
      ctx.restore();
      break;
    }

    case 'price_range':
    case 'date_range':
    case 'price_date_range': {
      paintRange(ctx, d, pts, mapper);
      break;
    }

    case 'anchored_vwap': {
      const line = vwapPoints(mapper.bars ?? [], p0.raw.time, mapper);
      if (line.length > 0) {
        strokePath(ctx, line);
        ctx.beginPath();
        ctx.arc(line[0].x, line[0].y, 3.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = '600 10px "DM Sans", sans-serif';
        ctx.fillText('AVWAP', line[0].x + 6, line[0].y - 6);
      }
      break;
    }

    case 'fixed_vp':
    case 'anchored_vp': {
      const bars = mapper.bars || [];
      const t0 = Math.min(p0.raw.time, p1.raw.time);
      const t1 = d.type === 'anchored_vp' ? (bars[bars.length - 1]?.time ?? p0.raw.time) : Math.max(p0.raw.time, p1.raw.time);
      const slice = bars.filter((b) => b.time >= t0 && b.time <= t1);
      const startX = mapper.timeToX(t0);
      const endX = Math.max(startX + 40, mapper.timeToX(t1));
      if (slice.length > 0) {
        const vp = computeVPVR(slice, 24);
        const maxBarW = Math.min(130, (endX - startX) * 0.85);
        for (const bk of vp.buckets) {
          const yTop = mapper.priceToY(bk.priceHigh);
          const yBot = mapper.priceToY(bk.priceLow);
          const h = Math.max(2, yBot - yTop - 1);
          const midP = (bk.priceHigh + bk.priceLow) / 2;
          const inVA = midP >= vp.valPrice && midP <= vp.vahPrice;
          const wB = vp.maxVol > 0 ? (bk.buyVol / vp.maxVol) * maxBarW : 0;
          const wS = vp.maxVol > 0 ? (bk.sellVol / vp.maxVol) * maxBarW : 0;
          ctx.globalAlpha = inVA ? 0.5 : 0.22;
          ctx.fillStyle = d.style.upColor || UP_COLOR;
          ctx.fillRect(startX, yTop, wB, h);
          ctx.fillStyle = d.style.downColor || DOWN_COLOR;
          ctx.fillRect(startX + wB, yTop, wS, h);
        }
        ctx.globalAlpha = 1;
        const pocY = mapper.priceToY(vp.pocPrice);
        const vahY = mapper.priceToY(vp.vahPrice);
        const valY = mapper.priceToY(vp.valPrice);

        ctx.save();
        ctx.strokeStyle = 'rgba(41, 98, 255, 0.55)';
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(startX, vahY);
        ctx.lineTo(endX, vahY);
        ctx.moveTo(startX, valY);
        ctx.lineTo(endX, valY);
        ctx.stroke();

        ctx.setLineDash([]);
        ctx.strokeStyle = d.style.color;
        ctx.lineWidth = d.style.lineWidth || 1.5;
        ctx.beginPath();
        ctx.moveTo(startX, pocY);
        ctx.lineTo(endX, pocY);
        ctx.stroke();
        ctx.font = '600 9.5px "JetBrains Mono", monospace';
        ctx.fillStyle = d.style.color;
        ctx.fillText(`POC ${formatPrice(vp.pocPrice, mapper.precision)}`, startX + 4, pocY - 4);
        ctx.restore();
      }
      break;
    }

    case 'rect': {
      const { left: x, right } = rectSpan(d, p0.x, p1.x, mapper);
      const y = Math.min(p0.y, p1.y);
      const w = right - x;
      const h = Math.abs(p1.y - p0.y);
      if (d.style.showFill !== false) {
        ctx.fillStyle = d.style.fillColor || d.style.color;
        ctx.globalAlpha = d.style.fillOpacity ?? 0.14;
        ctx.fillRect(x, y, w, h);
        ctx.globalAlpha = 1;
      }
      if (d.style.showBorder !== false) ctx.strokeRect(x, y, w, h);
      break;
    }

    case 'rotated_rect': {
      const angle = Math.atan2(p1.y - p0.y, p1.x - p0.x);
      const len = Math.hypot(p1.x - p0.x, p1.y - p0.y);
      const h = Math.max(16, Math.hypot(p2.x - p1.x, p2.y - p1.y));
      ctx.save();
      ctx.translate(p0.x, p0.y);
      ctx.rotate(angle);
      fillPath(ctx, d, [{ x: 0, y: -h / 2 }, { x: len, y: -h / 2 }, { x: len, y: h / 2 }, { x: 0, y: h / 2 }]);
      if (d.style.showBorder !== false) ctx.strokeRect(0, -h / 2, len, h);
      ctx.restore();
      break;
    }

    case 'circle':
    case 'ellipse': {
      ctx.beginPath();
      if (d.type === 'circle') {
        ctx.arc(p0.x, p0.y, Math.max(4, Math.hypot(p1.x - p0.x, p1.y - p0.y)), 0, Math.PI * 2);
      } else {
        ctx.ellipse(
          (p0.x + p1.x) / 2, (p0.y + p1.y) / 2,
          Math.max(2, Math.abs(p1.x - p0.x) / 2), Math.max(2, Math.abs(p1.y - p0.y) / 2),
          0, 0, Math.PI * 2
        );
      }
      if (d.style.showFill !== false) {
        ctx.save();
        ctx.fillStyle = d.style.fillColor || d.style.color;
        ctx.globalAlpha = d.style.fillOpacity ?? 0.2;
        ctx.fill();
        ctx.restore();
      }
      if (d.style.showBorder !== false) ctx.stroke();
      break;
    }

    case 'triangle': {
      fillPath(ctx, d, [p0, p1, p2]);
      if (d.style.showBorder !== false) strokePath(ctx, [p0, p1, p2, p0]);
      break;
    }

    case 'arc': {
      // The filled bow between the two points.
      const path = curvePoints(d, pts);
      fillPath(ctx, d, path);
      if (d.style.showBorder !== false) strokePath(ctx, [...path, p0]);
      break;
    }

    case 'curve':
    case 'double_curve': {
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      if (d.type === 'double_curve' && pts.length >= 3) {
        ctx.bezierCurveTo(p1.x, p0.y, p1.x, p2.y, p2.x, p2.y);
      } else {
        const c = bulge(p0, p1);
        ctx.quadraticCurveTo(c.x, c.y, p1.x, p1.y);
      }
      ctx.stroke();
      break;
    }

    case 'brush':
    case 'highlighter':
    case 'path':
    case 'polyline': {
      if (pts.length > 1) {
        if (d.type === 'highlighter') {
          const width = d.style.lineWidth || 2;
          ctx.lineWidth = width >= 8 ? width : Math.max(10, width * 5);
          ctx.setLineDash([]);
          ctx.globalAlpha = 0.28;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
        }
        if (d.type === 'polyline' && pts.length > 2) fillPath(ctx, d, pts);
        if (d.type === 'brush') {
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
        }
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
        if (d.type === 'polyline' && pts.length > 2) ctx.closePath();
        if (d.type !== 'polyline' || pts.length <= 2 || d.style.showBorder !== false) {
          ctx.stroke();
        }
        if (d.type === 'path') {
          const prev = pts[pts.length - 2];
          const last = pts[pts.length - 1];
          drawArrowHead(ctx, prev.x, prev.y, last.x, last.y, 9);
        }
      }
      break;
    }

    case 'arrow_marker':
    case 'arrow_up':
    case 'arrow_down':
    case 'flag': {
      ctx.strokeStyle = d.style.color;
      ctx.beginPath();
      if (d.type === 'arrow_up') {
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p0.x - 8, p0.y + 14);
        ctx.lineTo(p0.x + 8, p0.y + 14);
        ctx.closePath();
        ctx.fill();
      } else if (d.type === 'arrow_down') {
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p0.x - 8, p0.y - 14);
        ctx.lineTo(p0.x + 8, p0.y - 14);
        ctx.closePath();
        ctx.fill();
      } else if (d.type === 'flag') {
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p0.x, p0.y - 22);
        ctx.lineTo(p0.x + 16, p0.y - 16);
        ctx.lineTo(p0.x, p0.y - 10);
        ctx.fill();
        ctx.stroke();
      } else {
        drawArrowHead(ctx, p0.x - 18, p0.y - 14, p0.x, p0.y, 10);
        ctx.beginPath();
        ctx.moveTo(p0.x - 18, p0.y - 14);
        ctx.lineTo(p0.x, p0.y);
        ctx.stroke();
      }
      if (d.text) {
        ctx.font = `600 ${d.style.fontSize || 12}px "DM Sans", sans-serif`;
        ctx.fillStyle = d.style.textColor || d.style.color;
        const below = d.type === 'arrow_up' ? 34 : d.type === 'arrow_down' ? -24 : 4;
        const centred = d.type === 'arrow_up' || d.type === 'arrow_down';
        ctx.textAlign = centred ? 'center' : 'left';
        ctx.fillText(d.text, centred ? p0.x : p0.x + 20, p0.y + below);
        ctx.textAlign = 'left';
      }
      break;
    }

    case 'emoji': {
      ctx.font = `${emojiSize(d)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(d.emoji || d.text || '🎯', p0.x, p0.y);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      break;
    }

    case 'table': {
      const rows = tableRows(d, formatPrice(p0.raw.price, mapper.precision), formatFullTimestamp(p0.raw.time));
      const columns = Math.max(...rows.map((r) => r.length));
      const { w, h } = TABLE_CELL;
      ctx.font = `500 ${d.style.fontSize || 11}px "JetBrains Mono", monospace`;
      ctx.fillStyle = mapper.isDark ? '#131722' : '#FFFFFF';
      ctx.fillRect(p0.x, p0.y, columns * w, rows.length * h);
      if (d.style.showFill !== false) {
        // The heading row is tinted.
        ctx.save();
        ctx.fillStyle = d.style.fillColor || d.style.color;
        ctx.globalAlpha = d.style.fillOpacity ?? 0.1;
        ctx.fillRect(p0.x, p0.y, columns * w, h);
        ctx.restore();
      }
      ctx.fillStyle = d.style.textColor || (mapper.isDark ? '#E2E8F0' : '#0F172A');
      rows.forEach((row, ri) => {
        for (let c = 0; c < columns; c++) {
          if (d.style.showBorder !== false) {
            ctx.strokeRect(p0.x + c * w, p0.y + ri * h, w, h);
          }
          ctx.fillText(String(row[c] ?? ''), p0.x + c * w + 5, p0.y + ri * h + 14, w - 8);
        }
      });
      break;
    }

    case 'pin': {
      ctx.beginPath();
      ctx.arc(p0.x, p0.y - 15, 7, Math.PI * 0.8, Math.PI * 2.2);
      ctx.lineTo(p0.x, p0.y);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(p0.x, p0.y - 15, 2.5, 0, Math.PI * 2);
      ctx.fill();
      if (d.text) {
        ctx.font = `600 ${d.style.fontSize || 12}px "DM Sans", sans-serif`;
        ctx.fillStyle = d.style.textColor || d.style.color;
        ctx.fillText(d.text, p0.x + 11, p0.y - 11);
      }
      break;
    }

    case 'text':
    case 'anchored_text':
    case 'note':
    case 'anchored_note':
    case 'comment':
    case 'signpost':
    case 'price_label':
    case 'price_note':
    case 'callout': {
      paintNote(ctx, d, pts, mapper);
      break;
    }
  }

  if (labelGap) ctx.restore(); // end of the gap behind the label
  paintShapeText(ctx, d, pts, mapper);

  if (selected) {
    paintHandles(ctx, getDrawingHandles(d, mapper), mapper.handleRadius ?? 5.5, mapper.isDark);
  }

  ctx.restore();
}

type ScreenPoint = { x: number; y: number; raw: AnchorPoint };

const middle = (a: XY, b: XY): XY => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const ratioName = (ratio: number) => String(Number(ratio.toFixed(3)));
const percent = (from: number, to: number) => (from ? ((to - from) / from) * 100 : 0);
const signed = (value: number) => `${value >= 0 ? '+' : ''}${value.toFixed(2)}`;

function duration(ms: number): string {
  const seconds = Math.round(Math.abs(ms) / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  if (days > 0) return `${days}d ${hours % 24}h`;
  if (hours > 0) return `${hours}h ${minutes % 60}m`;
  return minutes > 0 ? `${minutes}m` : `${seconds}s`;
}

function strokePath(ctx: CanvasRenderingContext2D, path: XY[]) {
  if (path.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(path[0].x, path[0].y);
  for (let i = 1; i < path.length; i++) ctx.lineTo(path[i].x, path[i].y);
  ctx.stroke();
}

function polygon(ctx: CanvasRenderingContext2D, path: XY[], color: string, alpha: number) {
  if (path.length < 3) return;
  ctx.save();
  ctx.fillStyle = color;
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.moveTo(path[0].x, path[0].y);
  for (let i = 1; i < path.length; i++) ctx.lineTo(path[i].x, path[i].y);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/** The drawing's own background, unless it is switched off. */
function fillPath(ctx: CanvasRenderingContext2D, d: DrawingObject, path: XY[]) {
  if (d.style.showFill === false) return;
  polygon(ctx, path, d.style.fillColor || d.style.color, d.style.fillOpacity ?? 0.14);
}

/** The background between two Fibonacci or Gann levels, in the level's colour. */
function tint(ctx: CanvasRenderingContext2D, d: DrawingObject, color: string, path: XY[]) {
  if (d.style.showFill === false) return;
  polygon(ctx, path, color, d.style.fillOpacity ?? 0.08);
}

function band(ctx: CanvasRenderingContext2D, d: DrawingObject, color: string, x: number, y: number, w: number, h: number) {
  tint(ctx, d, color, [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }]);
}

/** A small filled label centred on `x`. */
function tag(ctx: CanvasRenderingContext2D, d: DrawingObject, text: string, x: number, y: number, color: string) {
  ctx.save();
  ctx.setLineDash([]);
  ctx.font = '600 10px "JetBrains Mono", monospace';
  const w = ctx.measureText(text).width + 12;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - 9, w, 18, 4);
  ctx.fill();
  ctx.fillStyle = d.style.textColor || '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y);
  ctx.restore();
}

/** Price range: up-down arrow. Date range: left-right arrow. Both: the two together. */
function paintRange(ctx: CanvasRenderingContext2D, d: DrawingObject, pts: ScreenPoint[], mapper: CoordMapper) {
  const [a, b = a] = pts;
  const left = Math.min(a.x, b.x);
  const right = Math.max(a.x, b.x, left + 4);
  const top = Math.min(a.y, b.y);
  const bottom = Math.max(a.y, b.y, top + 4);
  const price = d.type !== 'date_range';
  const date = d.type !== 'price_range';
  fillPath(ctx, d, [{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }]);
  if (price) {
    strokePath(ctx, [{ x: left, y: a.y }, { x: right, y: a.y }]);
    strokePath(ctx, [{ x: left, y: b.y }, { x: right, y: b.y }]);
    const x = (left + right) / 2;
    strokePath(ctx, [{ x, y: a.y }, { x, y: b.y }]);
    drawArrowHead(ctx, x, a.y, x, b.y, 8);
  }
  if (date) {
    strokePath(ctx, [{ x: a.x, y: top }, { x: a.x, y: bottom }]);
    strokePath(ctx, [{ x: b.x, y: top }, { x: b.x, y: bottom }]);
    const y = (top + bottom) / 2;
    strokePath(ctx, [{ x: a.x, y }, { x: b.x, y }]);
    drawArrowHead(ctx, a.x, y, b.x, y, 8);
  }
  const lines: string[] = [];
  if (price) {
    const change = b.raw.price - a.raw.price;
    lines.push(`${change >= 0 ? '+' : ''}${formatPrice(change, mapper.precision)} (${signed(percent(a.raw.price, b.raw.price))}%)`);
  }
  if (date) {
    const from = Math.min(a.raw.time, b.raw.time);
    const to = Math.max(a.raw.time, b.raw.time);
    const bars = (mapper.bars ?? []).filter((bar) => bar.time > from && bar.time <= to).length;
    lines.push(`${bars} bars, ${duration(to - from)}`);
  }
  const rising = b.y <= a.y;
  lines.forEach((line, i) =>
    tag(ctx, d, line, (left + right) / 2, rising ? top - 13 - (lines.length - 1 - i) * 20 : bottom + 13 + i * 20, d.style.color)
  );
}

const PATTERN_LABELS: Partial<Record<DrawingObject['type'], string[]>> = {
  xabcd: ['X', 'A', 'B', 'C', 'D'],
  cypher: ['X', 'A', 'B', 'C', 'D'],
  abcd: ['A', 'B', 'C', 'D'],
  triangle_pattern: ['A', 'B', 'C', 'D'],
  three_drives: ['0', '1', '2', '3'],
  head_shoulders: ['', 'LS', '', 'H', '', 'RS'],
  elliott_impulse: ['(0)', '(1)', '(2)', '(3)', '(4)', '(5)'],
  elliott_correction: ['(0)', '(A)', '(B)', '(C)'],
  elliott_triangle: ['(0)', '(A)', '(B)', '(C)', '(D)', '(E)'],
  elliott_double: ['(0)', '(W)', '(X)', '(Y)'],
  elliott_triple: ['(0)', '(W)', '(X)', '(Y)', '(X)', '(Z)'],
};

function paintPattern(ctx: CanvasRenderingContext2D, d: DrawingObject, pts: ScreenPoint[], mapper: CoordMapper) {
  const harmonic = d.type === 'xabcd' || d.type === 'cypher';
  if (harmonic && pts.length >= 3) {
    fillPath(ctx, d, pts.slice(0, 3));
    if (pts.length >= 5) fillPath(ctx, d, pts.slice(2, 5));
  }
  if (d.type === 'head_shoulders') {
    // Shoulders and head, each down to the neckline.
    for (let i = 0; i + 2 < pts.length; i += 2) fillPath(ctx, d, pts.slice(i, i + 3));
  }
  if (d.type === 'triangle_pattern' && pts.length >= 4) {
    const [a, b, c, e] = pts;
    const apex = crossing(a, c, b, e);
    const ahead = apex && apex.x > Math.max(c.x, e.x) && apex.x < mapper.paneWidth * 3;
    const upperEnd = ahead ? apex : c;
    const lowerEnd = ahead ? apex : e;
    fillPath(ctx, d, [a, upperEnd, lowerEnd, b]);
    strokePath(ctx, [a, upperEnd]);
    strokePath(ctx, [b, lowerEnd]);
  }
  strokePath(ctx, pts);

  ctx.save();
  ctx.setLineDash([3, 3]);
  if (harmonic) {
    if (pts.length >= 3) strokePath(ctx, [pts[0], pts[2]]);
    if (pts.length >= 4) strokePath(ctx, [pts[1], pts[3]]);
    if (pts.length >= 5) strokePath(ctx, [pts[2], pts[4]]);
  }
  if (d.type === 'abcd' || d.type === 'three_drives') {
    // The legs that are measured against each other.
    if (pts.length >= 3) strokePath(ctx, [pts[0], pts[2]]);
    if (pts.length >= 4) strokePath(ctx, [pts[1], pts[3]]);
  }
  if (d.type === 'head_shoulders' && pts.length >= 5) {
    strokePath(ctx, stretch(pts[2], pts[4], true, true, Math.hypot(pts[4].x - pts[2].x, pts[4].y - pts[2].y) * 0.8));
  }
  ctx.restore();

  const color = d.style.textColor || d.style.color;
  ctx.font = '600 10px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  if (harmonic || d.type === 'abcd') {
    const leg = (i: number, j: number) => Math.abs(pts[j].raw.price - pts[i].raw.price);
    const ratio = (top: [number, number], base: [number, number], from: number, to: number) => {
      if (pts.length <= Math.max(...top, ...base, from, to)) return;
      const divisor = leg(...base);
      if (!divisor) return;
      const m = middle(pts[from], pts[to]);
      tag(ctx, { ...d, style: { ...d.style, textColor: '#FFFFFF' } }, (leg(...top) / divisor).toFixed(3), m.x, m.y, d.style.color);
    };
    if (harmonic) {
      ratio([1, 2], [0, 1], 0, 2);
      ratio([2, 3], [1, 2], 1, 3);
      ratio([1, 4], [0, 1], 2, 4);
    } else {
      ratio([1, 2], [0, 1], 0, 2);
      ratio([2, 3], [1, 2], 1, 3);
    }
  }
  const names = PATTERN_LABELS[d.type] ?? [];
  ctx.fillStyle = color;
  pts.forEach((pt, i) => {
    // Above a high, below a low.
    const other = pts[i === 0 ? 1 : i - 1] ?? pt;
    ctx.fillText(names[i] ?? '', pt.x, pt.y <= other.y ? pt.y - 9 : pt.y + 17);
  });
  ctx.textAlign = 'left';
}

/** Where the lines a-b and c-e meet, if they are not parallel. */
function crossing(a: XY, b: XY, c: XY, e: XY): XY | null {
  const den = (a.x - b.x) * (c.y - e.y) - (a.y - b.y) * (c.x - e.x);
  if (Math.abs(den) < 1e-6) return null;
  const t = ((a.x - c.x) * (c.y - e.y) - (a.y - c.y) * (c.x - e.x)) / den;
  return { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
}

/** Every note tool has its own shape: plain words, sticky sheet, speech bubble, signpost, tag... */
function paintNote(ctx: CanvasRenderingContext2D, d: DrawingObject, pts: ScreenPoint[], mapper: CoordMapper) {
  const p0 = pts[0];
  const size = d.style.fontSize ?? 12;
  const lines = noteLines(noteText(d, formatPrice(p0.raw.price, mapper.precision)));
  ctx.setLineDash([]);
  ctx.font = `500 ${size}px "DM Sans", sans-serif`;
  const box = noteBox(d, pts, Math.max(...lines.map((l) => ctx.measureText(l).width)));
  const accent = d.style.color;
  const paper = mapper.isDark ? '#191F2D' : '#FFFFFF';
  const plain = d.type === 'text' || d.type === 'anchored_text';
  const outlined = d.type === 'callout' || d.type === 'price_note';
  const ink = plain ? accent : d.style.textColor || (outlined ? accent : '#FFFFFF');
  const panel = (radius: number) => {
    ctx.beginPath();
    ctx.roundRect(box.x, box.y, box.w, box.h, radius);
    ctx.fillStyle = outlined ? paper : accent;
    ctx.fill();
    if (outlined && d.style.showBorder !== false) {
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  };
  ctx.strokeStyle = accent;
  ctx.fillStyle = accent;

  switch (d.type) {
    case 'anchored_text':
      ctx.beginPath();
      ctx.arc(p0.x, p0.y, 3.5, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'note': {
      // A sheet with a folded corner.
      const fold = 10;
      ctx.beginPath();
      ctx.moveTo(box.x, box.y);
      ctx.lineTo(box.x + box.w - fold, box.y);
      ctx.lineTo(box.x + box.w, box.y + fold);
      ctx.lineTo(box.x + box.w, box.y + box.h);
      ctx.lineTo(box.x, box.y + box.h);
      ctx.closePath();
      ctx.fill();
      polygon(ctx, [
        { x: box.x + box.w - fold, y: box.y },
        { x: box.x + box.w, y: box.y + fold },
        { x: box.x + box.w - fold, y: box.y + fold },
      ], '#000000', 0.25);
      break;
    }
    case 'anchored_note':
      ctx.fillRect(p0.x - 7, p0.y - 7, 14, 14);
      strokePath(ctx, [p0, { x: box.x, y: p0.y }]);
      panel(4);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(p0.x - 3, p0.y - 3, 6, 1.5);
      ctx.fillRect(p0.x - 3, p0.y + 1, 6, 1.5);
      break;
    case 'comment':
      panel(10);
      polygon(ctx, [p0, { x: p0.x - 2, y: box.y + box.h - 1 }, { x: p0.x + 12, y: box.y + box.h - 1 }], accent, 1);
      break;
    case 'signpost':
      ctx.lineWidth = 2;
      strokePath(ctx, [p0, { x: p0.x, y: box.y + box.h }]);
      ctx.beginPath();
      ctx.arc(p0.x, p0.y, 3, 0, Math.PI * 2);
      ctx.fill();
      panel(4);
      break;
    case 'price_label':
      polygon(ctx, [p0, { x: box.x + 1, y: box.y + 3 }, { x: box.x + 1, y: box.y + box.h - 3 }], accent, 1);
      panel(4);
      break;
    case 'price_note':
    case 'callout':
      ctx.lineWidth = 1.5;
      strokePath(ctx, [p0, { x: box.x + 10, y: box.y + box.h / 2 }]);
      ctx.beginPath();
      ctx.arc(p0.x, p0.y, 3, 0, Math.PI * 2);
      ctx.fill();
      panel(d.type === 'callout' ? 8 : 3);
      break;
  }

  ctx.font = `500 ${size}px "DM Sans", sans-serif`;
  ctx.fillStyle = ink;
  ctx.textBaseline = 'middle';
  const inset = plain ? 0 : 8;
  lines.forEach((line, i) => ctx.fillText(line, box.x + inset, box.y + 4.5 + size * 1.3 * (i + 0.5)));
  ctx.textBaseline = 'alphabetic';
}

/** Left and right edge of a box, stretched to the chart edge where it is extended. */
function rectSpan(d: DrawingObject, x0: number, x1: number, mapper: CoordMapper) {
  return {
    left: d.extendLeft ? Math.min(0, x0, x1) - 4 : Math.min(x0, x1),
    right: d.extendRight ? Math.max(mapper.paneWidth, x0, x1) + 4 : Math.max(x0, x1),
  };
}

const LINE_TEXT_TOOLS = [
  'trendline', 'ray', 'extended', 'arrow', 'info_line', 'trend_angle', 'hline', 'hray',
];

/** Where the label of a line sits (centre point on the line and the line's angle). */
function lineLabelAnchor(
  d: DrawingObject, pts: ScreenPoint[], mapper: CoordMapper, hAlign: 'left' | 'center' | 'right'
): { x: number; y: number; angle: number } {
  const a = pts[0];
  const b = pts[1] || a;
  const along = (from: number, to: number, inset: number) =>
    hAlign === 'left' ? from + inset : hAlign === 'right' ? to - inset : (from + to) / 2;
  if (d.type === 'hline' || d.type === 'hray') {
    return { x: along(d.type === 'hray' ? Math.max(0, a.x) : 0, mapper.paneWidth, 8), y: a.y, angle: 0 };
  }
  // Left and right follow the screen, whichever end was placed first.
  const [start, end] = a.x <= b.x ? [a, b] : [b, a];
  const angle = Math.atan2(end.y - start.y, end.x - start.x);
  const length = Math.hypot(end.x - start.x, end.y - start.y);
  const distance = along(0, length, 4);
  return { x: start.x + Math.cos(angle) * distance, y: start.y + Math.sin(angle) * distance, angle };
}

/** Rectangle (in the line's own rotated frame) that the line must stay out of, or null. */
function lineLabelGap(ctx: CanvasRenderingContext2D, d: DrawingObject, pts: ScreenPoint[], mapper: CoordMapper) {
  if (!d.text || !LINE_TEXT_TOOLS.includes(d.type)) return null;
  if ((d.style.textVAlign ?? 'top') !== 'middle') return null;
  const size = d.style.fontSize ?? 12;
  const lineHeight = size * 1.25;
  const lines = d.text.split('\n').slice(0, 6);
  const hAlign = d.style.textHAlign ?? 'center';
  ctx.save();
  const slant = d.style.italic === false ? '' : 'italic ';
  ctx.font = `${slant}${d.style.bold ? 700 : 500} ${size}px "DM Sans", sans-serif`;
  const width = Math.max(...lines.map((line) => ctx.measureText(line).width));
  ctx.restore();
  const pad = 5;
  const anchor = lineLabelAnchor(d, pts, mapper, hAlign);
  const left = hAlign === 'left' ? -pad : hAlign === 'right' ? -width - pad : -width / 2 - pad;
  const right = hAlign === 'left' ? width + pad : hAlign === 'right' ? pad : width / 2 + pad;
  return { ...anchor, left, right, halfH: (lines.length * lineHeight) / 2 + 1 };
}

/** The optional label typed on a line or rectangle ("Sell zone", "choch", ...). */
function paintShapeText(
  ctx: CanvasRenderingContext2D,
  d: DrawingObject,
  pts: ScreenPoint[],
  mapper: CoordMapper
) {
  if (!d.text) return;
  const isRect = d.type === 'rect';
  if (!isRect && !LINE_TEXT_TOOLS.includes(d.type)) return;

  const a = pts[0];
  const b = pts[1] || a;
  const size = d.style.fontSize ?? 12;
  const lineHeight = size * 1.25;
  const lines = d.text.split('\n').slice(0, 6);
  const block = lines.length * lineHeight;
  const vAlign = d.style.textVAlign ?? (isRect ? 'middle' : 'top');
  const hAlign = d.style.textHAlign ?? 'center';
  ctx.save();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
  const slant = d.style.italic === false ? '' : 'italic ';
  ctx.font = `${slant}${d.style.bold ? 700 : 500} ${size}px "DM Sans", sans-serif`;
  ctx.textAlign = hAlign;
  ctx.textBaseline = 'middle';
  const color = d.style.textColor || (mapper.isDark ? '#D1D4DC' : '#131722');

  // Horizontal position between two edges, keeping a small inset from them.
  const along = (from: number, to: number, inset: number) =>
    hAlign === 'left' ? from + inset : hAlign === 'right' ? to - inset : (from + to) / 2;

  if (isRect) {
    const left = Math.max(0, Math.min(a.x, b.x, d.extendLeft ? 0 : Infinity));
    const right = d.extendRight ? mapper.paneWidth : Math.max(a.x, b.x);
    const top = Math.min(a.y, b.y);
    const bottom = Math.max(a.y, b.y);
    const x = along(left, right, 6);
    const first =
      vAlign === 'top'
        ? top + lineHeight / 2 + 3
        : vAlign === 'bottom'
        ? bottom - block + lineHeight / 2 - 3
        : (top + bottom - block + lineHeight) / 2;
    ctx.fillStyle = color;
    lines.forEach((line, i) => ctx.fillText(line, x, first + i * lineHeight));
  } else {
    const { x, y, angle } = lineLabelAnchor(d, pts, mapper, hAlign);
    ctx.translate(x, y);
    ctx.rotate(angle);
    const first =
      vAlign === 'top'
        ? -block + lineHeight / 2 - 3
        : vAlign === 'bottom'
        ? lineHeight / 2 + 4
        : (-block + lineHeight) / 2;
    // No box behind the words (as in TradingView): candles stay visible through a label.
    ctx.fillStyle = color;
    lines.forEach((line, i) => ctx.fillText(line, 0, first + i * lineHeight));
  }
  ctx.restore();
}

export { POSITION_PROFIT_COLOR, POSITION_STOP_COLOR };

/** Drops the alpha channel of #RRGGBBAA or rgba(...) colours so pills stay crisp and readable. */
function opaque(color: string) {
  const s = color.trim();
  if (/^#[0-9a-f]{8}$/i.test(s)) return s.slice(0, 7);
  const m = s.match(/^rgba\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*[0-9.]+\s*\)$/i);
  if (m) return `rgb(${Math.round(Number(m[1]))}, ${Math.round(Number(m[2]))}, ${Math.round(Number(m[3]))})`;
  return s;
}

/** Ensures translucent fills stay legible even when user supplies a solid color. */
function safeZoneColor(color: string, maxAlpha = 0.22): string {
  const s = color.trim();
  if (/^#[0-9a-f]{8}$/i.test(s)) {
    const a = parseInt(s.slice(6, 8), 16) / 255;
    if (a <= maxAlpha) return s;
    const clamped = Math.round(maxAlpha * 255).toString(16).padStart(2, '0');
    return `${s.slice(0, 7)}${clamped}`;
  }
  const m = s.match(/^rgba\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)\s*\)$/i);
  if (m) {
    const a = Math.min(Number(m[4]), maxAlpha);
    return `rgba(${Math.round(Number(m[1]))}, ${Math.round(Number(m[2]))}, ${Math.round(Number(m[3]))}, ${Number(a.toFixed(3))})`;
  }
  return s;
}

function paintPosition(
  ctx: CanvasRenderingContext2D,
  d: DrawingObject,
  pts: ScreenPoint[],
  mapper: CoordMapper,
  selected: boolean
) {
  if (pts.length < 3) return;
  const [entry, tp, sl] = pts;
  const direction = d.type === 'long_position' ? 1 : -1;
  const left = Math.min(entry.x, tp.x);
  const width = Math.max(2, Math.abs(tp.x - entry.x));
  const profitRaw = d.style.profitColor || POSITION_PROFIT_COLOR;
  const stopRaw = d.style.stopColor || POSITION_STOP_COLOR;
  const profit = safeZoneColor(profitRaw, 0.22);
  const stop = safeZoneColor(stopRaw, 0.20);
  const profitEdge = opaque(profitRaw);
  const stopEdge = opaque(stopRaw);
  const zone = (to: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(left, Math.min(entry.y, to), width, Math.abs(to - entry.y));
  };

  ctx.setLineDash([]);
  zone(tp.y, profit);
  zone(sl.y, stop);

  // Subtle boundary hairlines for Entry, TP, and SL so zones remain clear in both themes.
  const hline = (y: number, stroke: string, alpha: number, dash: number[] = []) => {
    ctx.save();
    ctx.strokeStyle = stroke;
    ctx.globalAlpha = alpha;
    ctx.lineWidth = 1;
    ctx.setLineDash(dash);
    const ry = Math.round(y) + 0.5;
    ctx.beginPath();
    ctx.moveTo(left, ry);
    ctx.lineTo(left + width, ry);
    ctx.stroke();
    ctx.restore();
  };
  hline(tp.y, profitEdge, selected ? 0.85 : 0.45);
  hline(sl.y, stopEdge, selected ? 0.85 : 0.45);

  // Follow the candles from the entry until the target or stop is touched.
  const bars = mapper.bars ?? [];
  let low = 0;
  let high = bars.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (bars[mid].time < entry.raw.time) low = mid + 1;
    else high = mid;
  }
  let exit: { time: number; price: number } | null = null;
  let closed = false;
  // The trade only exists once price has actually traded through the entry level.
  let touchedAt = -1;
  for (let i = low; i < bars.length && bars[i].time <= tp.raw.time; i++) {
    if (bars[i].low <= entry.raw.price && bars[i].high >= entry.raw.price) {
      touchedAt = i;
      break;
    }
  }
  const entered = touchedAt >= 0;
  if (entered) {
    exit = { time: bars[touchedAt].time, price: bars[touchedAt].close };
    for (let i = touchedAt + 1; i < bars.length && bars[i].time <= tp.raw.time; i++) {
      const bar = bars[i];
      const stopHit = direction > 0 ? bar.low <= sl.raw.price : bar.high >= sl.raw.price;
      const targetHit = direction > 0 ? bar.high >= tp.raw.price : bar.low <= tp.raw.price;
      if (stopHit || targetHit) {
        exit = { time: bar.time, price: stopHit ? sl.raw.price : tp.raw.price };
        closed = true;
        break;
      }
      exit = { time: bar.time, price: bar.close };
    }
  }

  if (exit) {
    const exitX = mapper.timeToX(exit.time);
    const exitY = mapper.priceToY(exit.price);
    const winning = (exit.price - entry.raw.price) * direction >= 0;
    zone(exitY, winning ? profit : stop);
    ctx.save();
    ctx.strokeStyle = mapper.isDark ? 'rgba(203, 213, 225, 0.55)' : 'rgba(71, 85, 105, 0.55)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(entry.x, entry.y);
    ctx.lineTo(exitX, exitY);
    ctx.stroke();
    ctx.restore();
  }

  // Crisp Entry dividing line
  hline(entry.y, mapper.isDark ? '#94A3B8' : '#475569', selected ? 0.95 : 0.72);

  // Compact R:R badge even when unselected (if box has room)
  const reward = Math.abs(tp.raw.price - entry.raw.price);
  const risk = Math.abs(entry.raw.price - sl.raw.price);
  const rr = risk > 0 ? reward / risk : 0;
  const short = (value: number, digits = 2) => String(Number(value.toFixed(digits)));
  if (!selected) {
    if (width >= 56 && Math.abs(tp.y - sl.y) >= 34) {
      ctx.save();
      ctx.font = '600 10px ui-monospace, "SF Mono", "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      const label = `R:R ${short(rr)}`;
      const lw = ctx.measureText(label).width + 8;
      const lx = Math.max(2, Math.min(mapper.paneWidth - lw - 2, left + 6));
      const ly = Math.max(10, Math.min(mapper.paneHeight - 10, entry.y - 10));
      ctx.fillStyle = mapper.isDark ? 'rgba(15, 23, 42, 0.72)' : 'rgba(255, 255, 255, 0.84)';
      ctx.strokeStyle = mapper.isDark ? 'rgba(148, 163, 184, 0.28)' : 'rgba(15, 23, 42, 0.16)';
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      ctx.roundRect(lx, ly - 8, lw, 16, 3);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = mapper.isDark ? '#E2E8F0' : '#0F172A';
      ctx.fillText(label, lx + 4, ly + 0.5);
      ctx.restore();
    }
    return;
  }

  const account = d.riskAccountSize ?? 1000;
  const riskCash = (account * (d.riskPercent ?? 25)) / 100;
  const qty = risk > 0 ? riskCash / risk : 0;
  const ticksPerUnit = Math.pow(10, mapper.precision);
  const distance = (value: number) => {
    const pct = entry.raw.price ? (value / entry.raw.price) * 100 : 0;
    return `${formatPrice(value, mapper.precision)} (${short(pct, 2)}%) ${Math.round(
      value * ticksPerUnit
    ).toLocaleString('en-US')}`;
  };
  const pnl = exit ? (exit.price - entry.raw.price) * direction * qty : 0;
  const center = left + width / 2;
  const textColor = d.style.textColor || '#FFFFFF';

  const pill = (lines: string[], rawY: number, color: string) => {
    ctx.save();
    ctx.font = '600 10.5px -apple-system, BlinkMacSystemFont, "DM Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const w = Math.max(...lines.map((line) => ctx.measureText(line).width)) + 14;
    const h = lines.length * 13 + 7;
    const x = Math.max(w / 2 + 4, Math.min(mapper.paneWidth - w / 2 - 4, center));
    const y = Math.max(4, Math.min(mapper.paneHeight - h - 4, rawY));
    ctx.fillStyle = opaque(color);
    ctx.globalAlpha = 0.94;
    ctx.beginPath();
    ctx.roundRect(x - w / 2, y, w, h, 4);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
    ctx.lineWidth = 0.75;
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = textColor;
    lines.forEach((line, i) => ctx.fillText(line, x, y + 10 + i * 13));
    ctx.restore();
  };

  const gap = (mapper.handleRadius ?? 5.5) + 8;
  const targetAbove = tp.y <= entry.y;
  pill(
    [`Target ${formatPrice(tp.raw.price, mapper.precision)} · ${distance(reward)} · $${short(account + qty * reward)}`],
    targetAbove ? tp.y - gap - 20 : tp.y + gap,
    profitRaw
  );
  pill(
    [`Stop ${formatPrice(sl.raw.price, mapper.precision)} · ${distance(risk)} · $${short(account - riskCash)}`],
    targetAbove ? sl.y + gap : sl.y - gap - 20,
    stopRaw
  );
  pill(
    [
      entered
        ? `${closed ? 'Closed' : 'Open'} PnL: ${formatPrice(pnl, 2)} · Qty: ${short(qty, qty < 1 ? 5 : 3)}`
        : `Entry ${formatPrice(entry.raw.price, mapper.precision)} · Qty: ${short(qty, qty < 1 ? 5 : 3)}`,
      `Risk/Reward: ${short(rr)}`,
    ],
    entry.y + gap,
    entered ? (pnl >= 0 ? profitRaw : stopRaw) : '#475569'
  );
}

export function renderRulerOverlay(
  ctx: CanvasRenderingContext2D,
  start: AnchorPoint,
  end: AnchorPoint,
  startBarIdx: number,
  endBarIdx: number,
  mapper: CoordMapper
) {
  const x1 = mapper.timeToX(start.time);
  const y1 = mapper.priceToY(start.price);
  const x2 = mapper.timeToX(end.time);
  const y2 = mapper.priceToY(end.price);

  const isUp = end.price >= start.price;
  const col = isUp ? '#089981' : '#F23645';

  ctx.save();
  ctx.fillStyle = isUp ? 'rgba(8, 153, 129, 0.14)' : 'rgba(242, 54, 69, 0.14)';
  ctx.fillRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
  ctx.strokeStyle = col;
  ctx.lineWidth = 1;
  ctx.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));

  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();

  const priceDelta = end.price - start.price;
  const pct = start.price !== 0 ? (priceDelta / start.price) * 100 : 0;
  const barDiff = Math.abs(endBarIdx - startBarIdx);
  // Times are UTC milliseconds
  const secDiff = Math.abs(end.time - start.time) / 1000;
  const mins = Math.floor(secDiff / 60);
  const hrs = Math.floor(mins / 60);
  const days = Math.floor(hrs / 24);
  const timeLabel =
    days > 0
      ? `${days}d ${hrs % 24}h`
      : hrs > 0
      ? `${hrs}h ${mins % 60}m`
      : mins > 0
      ? `${mins}m`
      : `${Math.round(secDiff)}s`;

  const line1 = `${priceDelta >= 0 ? '+' : ''}${formatPrice(priceDelta, mapper.precision)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%)`;
  const line2 = `${barDiff} bars · ${timeLabel}`;

  ctx.font = '600 11px "JetBrains Mono", monospace';
  const w = Math.max(ctx.measureText(line1).width, ctx.measureText(line2).width) + 18;
  const h = 42;
  const bx = Math.min(mapper.paneWidth - w - 8, Math.max(8, (x1 + x2) / 2 - w / 2));
  const by = isUp ? Math.max(8, Math.min(y1, y2) - h - 8) : Math.min(mapper.paneHeight - h - 8, Math.max(y1, y2) + 8);

  ctx.fillStyle = col;
  ctx.beginPath();
  ctx.roundRect(bx, by, w, h, 4);
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(line1, bx + 9, by + 16);
  ctx.font = '500 10px "JetBrains Mono", monospace';
  ctx.fillText(line2, bx + 9, by + 32);
  ctx.restore();
}

export function renderTradingLines(
  ctx: CanvasRenderingContext2D,
  mapper: CoordMapper,
  positions: PaperPosition[],
  orders: PaperOrder[],
  alerts: PriceAlert[],
  currentPrice: number,
  options?: {
    showPositions?: boolean;
    showOrders?: boolean;
    showAlertLines?: boolean;
    onlyActiveAlerts?: boolean;
    alertLineColor?: string;
  }
) {
  ctx.save();
  ctx.font = '600 10px "JetBrains Mono", monospace';

  const drawTagLine = (
    price: number,
    color: string,
    label: string,
    dashed = false
  ) => {
    const y = mapper.priceToY(price);
    if (y < 0 || y > mapper.paneHeight) return;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.setLineDash(dashed ? [5, 4] : []);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(mapper.paneWidth, y);
    ctx.stroke();

    const tw = ctx.measureText(label).width + 14;
    const x = mapper.paneWidth - tw - 12;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(x, y - 9, tw, 18, 3);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(label, x + 7, y + 3.5);
  };

  if (options?.showPositions !== false) {
    for (const pos of positions) {
      const pnl =
        pos.side === 'long'
          ? (currentPrice - pos.entryPrice) * pos.qty
          : (pos.entryPrice - currentPrice) * pos.qty;
      const sign = pnl >= 0 ? '+' : '-';
      const col = pos.side === 'long' ? '#2962FF' : '#F59E0B';
      drawTagLine(pos.entryPrice, col, `${pos.side.toUpperCase()} ${pos.qty} · ${sign}$${Math.abs(pnl).toFixed(2)}`);
      if (pos.takeProfit) {
        drawTagLine(pos.takeProfit, '#089981', `TP ${formatPrice(pos.takeProfit, mapper.precision)}`, true);
      }
      if (pos.stopLoss) {
        drawTagLine(pos.stopLoss, '#F23645', `SL ${formatPrice(pos.stopLoss, mapper.precision)}`, true);
      }
    }
  }

  if (options?.showOrders !== false) {
    for (const ord of orders) {
      if (ord.status !== 'pending' || !ord.limitPrice) continue;
      drawTagLine(ord.limitPrice, '#8B5CF6', `${ord.type.toUpperCase()} ${ord.side.toUpperCase()} ${ord.qty}`, true);
    }
  }

  if (options?.showAlertLines !== false) {
    const alColor = options?.alertLineColor || '#D97706';
    for (const al of alerts) {
      if (options?.onlyActiveAlerts !== false && !al.active) continue;
      if (al.source === 'indicator' || al.condition.startsWith('rsi_')) continue;
      drawTagLine(al.targetPrice, alColor, `Alert ${formatPrice(al.targetPrice, mapper.precision)}`, true);
    }
  }

  ctx.restore();
}
