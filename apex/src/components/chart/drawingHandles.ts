import type { AnchorPoint, DrawingObject } from '../../types/trading';
import type { CoordMapper } from './drawingRenderer';

export interface DrawingHandle {
  x: number;
  y: number;
  shape: 'circle' | 'square';
  /** Set when the handle is one of the drawing's own points. */
  index?: number;
  /** Returns the drawing as it looks after this handle is dragged to `a`. */
  apply: (a: AnchorPoint) => DrawingObject;
}

function withPoints(d: DrawingObject, patch: Record<number, Partial<AnchorPoint>>): DrawingObject {
  return {
    ...d,
    points: d.points.map((p, i) => (patch[i] ? { ...p, ...patch[i] } : p)),
  };
}

export function isPositionTool(type: string): boolean {
  return type === 'long_position' || type === 'short_position';
}

export function getDrawingHandles(d: DrawingObject, mapper: CoordMapper): DrawingHandle[] {
  if (d.points.length === 0 || d.type === 'brush' || d.type === 'highlighter') return [];
  const px = d.points.map((p) => ({ x: mapper.timeToX(p.time), y: mapper.priceToY(p.price) }));

  if (d.type === 'rect' && d.points.length >= 2) {
    const [a, b] = px;
    const midX = (a.x + b.x) / 2;
    const midY = (a.y + b.y) / 2;
    const corner = (xi: 0 | 1, yi: 0 | 1): DrawingHandle => ({
      x: px[xi].x,
      y: px[yi].y,
      shape: 'circle',
      apply: (n) =>
        xi === yi
          ? withPoints(d, { [xi]: { time: n.time, price: n.price } })
          : withPoints(d, { [xi]: { time: n.time }, [yi]: { price: n.price } }),
    });
    return [
      corner(0, 0),
      corner(1, 1),
      corner(0, 1),
      corner(1, 0),
      { x: midX, y: a.y, shape: 'square', apply: (n) => withPoints(d, { 0: { price: n.price } }) },
      { x: midX, y: b.y, shape: 'square', apply: (n) => withPoints(d, { 1: { price: n.price } }) },
      { x: a.x, y: midY, shape: 'square', apply: (n) => withPoints(d, { 0: { time: n.time } }) },
      { x: b.x, y: midY, shape: 'square', apply: (n) => withPoints(d, { 1: { time: n.time } }) },
    ];
  }

  if (isPositionTool(d.type) && d.points.length >= 3) {
    const [entry, tp, sl] = px;
    const isLong = d.type === 'long_position';
    const entryPrice = d.points[0].price;
    // The target can never cross to the losing side of the entry, and vice versa.
    const clampTarget = (p: number) => (isLong ? Math.max(entryPrice, p) : Math.min(entryPrice, p));
    const clampStop = (p: number) => (isLong ? Math.min(entryPrice, p) : Math.max(entryPrice, p));
    return [
      {
        x: entry.x,
        y: entry.y,
        shape: 'circle',
        apply: (n) => {
          const lo = Math.min(d.points[1].price, d.points[2].price);
          const hi = Math.max(d.points[1].price, d.points[2].price);
          return withPoints(d, {
            0: {
              time: Math.min(n.time, d.points[1].time),
              price: Math.max(lo, Math.min(hi, n.price)),
            },
          });
        },
      },
      {
        x: tp.x,
        y: entry.y,
        shape: 'square',
        apply: (n) => {
          const time = Math.max(n.time, d.points[0].time);
          return withPoints(d, { 1: { time }, 2: { time } });
        },
      },
      {
        x: entry.x,
        y: tp.y,
        shape: 'square',
        apply: (n) => withPoints(d, { 1: { price: clampTarget(n.price) } }),
      },
      {
        x: entry.x,
        y: sl.y,
        shape: 'square',
        apply: (n) => withPoints(d, { 2: { price: clampStop(n.price) } }),
      },
    ];
  }

  if (d.type === 'hline') {
    const x = Math.max(40, Math.min(mapper.paneWidth - 90, px[0].x));
    return [
      { x, y: px[0].y, shape: 'circle', apply: (n) => withPoints(d, { 0: { price: n.price } }) },
    ];
  }

  if (d.type === 'vline') {
    return [
      {
        x: px[0].x,
        y: (mapper.paneTop ?? 0) + (mapper.paneHeight - (mapper.paneTop ?? 0)) / 2,
        shape: 'circle',
        apply: (n) => withPoints(d, { 0: { time: n.time } }),
      },
    ];
  }

  return px.map((pt, i) => ({
    x: pt.x,
    y: pt.y,
    shape: 'circle' as const,
    index: i,
    apply: (n: AnchorPoint) => withPoints(d, { [i]: { time: n.time, price: n.price } }),
  }));
}

export const ANGLE_LOCK_TOOLS = ['trendline', 'ray', 'extended', 'arrow', 'info_line', 'trend_angle'];

/** Tools with the straighten button: lines become flat or upright, a box becomes square. */
export function canStraighten(type: string): boolean {
  return type === 'rect' || ANGLE_LOCK_TOOLS.includes(type);
}

type XY = { x: number; y: number };

/** True when a segment is closer to horizontal than to vertical on screen. */
export function isMostlyFlat(from: XY, to: XY): boolean {
  return Math.abs(to.x - from.x) >= Math.abs(to.y - from.y);
}

/** The other end of a square that starts at `fixed` and is as wide as the reach to `moving`. */
export function squareCorner(fixed: XY, moving: XY): XY {
  const side = Math.max(Math.abs(moving.x - fixed.x), Math.abs(moving.y - fixed.y));
  return {
    x: fixed.x + (moving.x < fixed.x ? -side : side),
    y: fixed.y + (moving.y < fixed.y ? -side : side),
  };
}

/** Makes `points[moved]` share the price (flat) or the time (upright) of the other end, exactly. */
export function alignLine(d: DrawingObject, moved: number, flat: boolean): DrawingObject {
  const other = d.points[moved === 0 ? 1 : 0];
  return withPoints(d, { [moved]: flat ? { price: other.price } : { time: other.time } });
}

export function findHandleAt(
  handles: DrawingHandle[],
  x: number,
  y: number,
  radius: number
): DrawingHandle | null {
  let best: DrawingHandle | null = null;
  let bestDist = radius;
  for (const h of handles) {
    const dist = Math.hypot(h.x - x, h.y - y);
    if (dist <= bestDist) {
      best = h;
      bestDist = dist;
    }
  }
  return best;
}

export function paintHandles(
  ctx: CanvasRenderingContext2D,
  handles: DrawingHandle[],
  radius: number,
  isDark: boolean
) {
  ctx.save();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
  ctx.fillStyle = isDark ? '#0B0E14' : '#FFFFFF';
  ctx.strokeStyle = '#2962FF';
  ctx.lineWidth = radius > 7 ? 2.5 : 1.75;
  for (const h of handles) {
    ctx.beginPath();
    if (h.shape === 'square') {
      ctx.roundRect(h.x - radius, h.y - radius, radius * 2, radius * 2, radius * 0.45);
    } else {
      ctx.arc(h.x, h.y, radius, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}
