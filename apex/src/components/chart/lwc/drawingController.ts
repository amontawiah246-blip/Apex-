/**
 * Everything a pointer can do with drawings: placing each tool point by point, freehand strokes,
 * open paths, measuring, zoom box, erasing, selecting, moving and resizing.
 *
 * Pure logic written against `ControllerEnv`, so it runs in unit tests without a browser or the
 * chart library. `lwc/pointerRouter.ts` feeds it pane coordinates.
 *
 * Touch screens place points with a crosshair: dragging moves it (relative to the finger, so the
 * finger never covers the point) and a tap puts the point down. A mouse places points directly.
 */
import type { AnchorPoint, Bar, DrawingObject, DrawingToolType } from '../../../types/trading';
import { getRequiredPointsForTool, hitTestDrawing, type CoordMapper } from '../drawingRenderer';
import {
  alignLine,
  canStraighten,
  findHandleAt,
  getDrawingHandles,
  isMostlyFlat,
  squareCorner,
  type DrawingHandle,
} from '../drawingHandles';
import { getDefaultExtras, getDefaultStyle } from '../drawingDefaults';
import { alignHandleStraighten } from './straighten';
import { isStraightenOn } from '../../../ui/straightenMode';

export const TEXT_TOOLS = new Set([
  'text', 'anchored_text', 'note', 'anchored_note', 'callout', 'comment', 'signpost', 'price_note',
]);
/** Tools that ask for words (or an emoji / table title) before the drawing exists. */
const ASKS_FOR_TEXT = new Set([...TEXT_TOOLS, 'emoji', 'table']);
const NEEDS_THIRD = new Set([
  'channel', 'flat_top_bottom', 'disjoint_channel', 'pitchfork', 'schiff_pitchfork',
  'mod_schiff_pitchfork', 'inside_pitchfork', 'triangle', 'fib_extension',
]);
const MAGNET_WEAK_PX = 24;
const TOUCH_SLOP = 7;
const MOUSE_SLOP = 3;
/** A mouse press that travels this far before release also places the second point. */
const DRAG_THRESHOLD_PX = 6;

export const isCursorTool = (t: DrawingToolType | string) => t === 'cursor' || t === 'crosshair';
export const isFreehandTool = (t: DrawingToolType | string) => t === 'brush' || t === 'highlighter';
/** Tools placed point by point (with the on-screen crosshair on touch screens). */
export const usesPlacementCrosshair = (t: DrawingToolType | string) =>
  !(isCursorTool(t) || isFreehandTool(t) || t === 'eraser' || t === 'zoom_in');

export interface Point { x: number; y: number }
export interface RulerState { start: AnchorPoint; end: AnchorPoint; done: boolean }
export interface BoxState { x0: number; y0: number; x1: number; y1: number }
export interface PlacementStatus {
  step: number;
  /** 0 = open-ended tool that ends with Finish (or a double tap). */
  total: number;
  /** The crosshair was moved for this step, so a tap places the point. */
  aimed: boolean;
}

export interface ControllerEnv {
  tool(): DrawingToolType;
  drawings(): DrawingObject[];                 // visible, main-pane, sorted back-to-front
  selectedId(): string | null;
  locked(): boolean;
  stayInDrawingMode(): boolean;
  magnet(): 'off' | 'weak' | 'strong';
  bars(): Bar[];
  timeframeMs(): number;
  mapper(): CoordMapper | null;
  /** Raw (un-snapped) time/price under a pane pixel, or null if the chart has no scale yet. */
  pixelToRaw(x: number, y: number): AnchorPoint | null;
  xToTime(x: number): number | null;
  priceSpan(): number | null;                   // visible max - min price
  paneWidth(): number;
  paneHeight(): number;
  barSpacing(): number;
  onAddDrawing(d: DrawingObject): void;
  onUpdateDrawing(d: DrawingObject): void;
  onDeleteDrawing(id: string): void;
  onSelectDrawing(id: string | null): void;
  onRequestTextDrawing(p: AnchorPoint, type: DrawingObject['type']): void;
  onToolUsed(): void;
  /** Zoom box released between these two pane x positions. */
  onZoomRange(x0: number, x1: number): void;
  setDraft(d: DrawingObject | null): void;      // for painting
  setPreview(d: DrawingObject | null): void;    // drag preview, replaces the stored drawing while dragging
  setRuler(r: RulerState | null): void;
  setZoomBox(b: BoxState | null): void;
  setCrosshair(p: Point | null): void;          // placement crosshair (touch)
  setPlacement(s: PlacementStatus | null): void;
  redraw(): void;
}

let idSeq = 0;
export const newDrawingId = () => `drw_${Date.now()}_${(idSeq++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

/** Snap a raw anchor to bar time (inside the data range) and, with magnet on, to the nearest OHLC price. */
export function snapAnchor(
  raw: AnchorPoint, bars: Bar[], magnet: 'off' | 'weak' | 'strong', priceToY: (p: number) => number, y: number
): AnchorPoint {
  if (bars.length === 0) return raw;
  let lo = 0, hi = bars.length - 1;
  if (raw.time < bars[0].time || raw.time > bars[hi].time) return raw; // outside data: keep exact (future anchors)
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (bars[mid].time <= raw.time) lo = mid; else hi = mid; }
  const bar = raw.time - bars[lo].time <= bars[hi].time - raw.time ? bars[lo] : bars[hi];
  if (magnet === 'off') return { time: bar.time, price: raw.price };
  let best = raw.price, bestD = Infinity;
  for (const v of [bar.open, bar.high, bar.low, bar.close]) {
    const d = Math.abs(priceToY(v) - y);
    if (d < bestD) { bestD = d; best = v; }
  }
  const within = magnet === 'strong' || bestD <= MAGNET_WEAK_PX;
  return { time: bar.time, price: within ? best : raw.price };
}

type Mode = 'none' | 'place' | 'placeCursor' | 'handle' | 'move' | 'brush' | 'ruler' | 'zoom' | 'erase' | 'tap';

interface Gesture {
  mode: Mode;
  touch: boolean;
  sx: number; sy: number;
  moved: boolean;
  original: DrawingObject | null;
  handle: DrawingHandle | null;
  preview: DrawingObject | null;
  startCross: Point;
  /** A drawing that was open before this press (so a drag does not close it by accident). */
  hadDraft: boolean;
  /** A tap (no movement) selects this drawing, or deselects when null. */
  tapSelectId: string | null;
}

const idle = (): Gesture => ({
  mode: 'none', touch: false, sx: 0, sy: 0, moved: false, original: null, handle: null, preview: null,
  startCross: { x: 0, y: 0 }, hadDraft: false, tapSelectId: null,
});

export class DrawingController {
  private draft: DrawingObject | null = null;
  private ruler: RulerState | null = null;
  private g: Gesture = idle();
  private cross: Point | null = null;
  private placement: PlacementStatus | null = null;
  private touchMode = false;

  constructor(private readonly env: ControllerEnv) {}

  getDraft() { return this.draft; }
  getRuler() { return this.ruler; }
  getCrosshair() { return this.cross; }
  getPlacement() { return this.placement; }
  /** A drawing is half placed, or a press is in progress: the pane it belongs to must not change. */
  busy() { return !!this.draft || this.g.mode !== 'none'; }
  isDragging() { return this.g.mode === 'handle' || this.g.mode === 'move'; }
  /** True while an open-ended tool (path, polyline, ghost feed) waits for more points. */
  isOpenPath() { return !!this.draft && getRequiredPointsForTool(this.draft.type) === 0; }

  /* ----------------------------------------------------------------- helpers */

  private anchor(x: number, y: number, mode: 'magnet' | 'snap' | 'free' = 'magnet'): AnchorPoint | null {
    const raw = this.env.pixelToRaw(x, y);
    const m = this.env.mapper();
    if (!raw || !m || mode === 'free') return raw;
    return snapAnchor(raw, this.env.bars(), mode === 'magnet' ? this.env.magnet() : 'off', m.priceToY, y);
  }

  /** The topmost drawing under a point. Fingers get a little slack around it. */
  drawingAt(x: number, y: number, touch = false): DrawingObject | null {
    const m = this.env.mapper();
    if (!m) return null;
    const list = this.env.drawings();
    const offsets = touch ? [[0, 0], [0, 10], [0, -10], [10, 0], [-10, 0]] : [[0, 0]];
    for (const [ox, oy] of offsets) {
      for (let i = list.length - 1; i >= 0; i--) {
        if (hitTestDrawing(list[i], x + ox, y + oy, m).hit) return list[i];
      }
    }
    return null;
  }

  private handleAt(d: DrawingObject, x: number, y: number, touch: boolean): DrawingHandle | null {
    const m = this.env.mapper();
    return m ? findHandleAt(getDrawingHandles(d, m), x, y, touch ? 22 : 9) : null;
  }

  /** Cursor to show while hovering (for the container's CSS cursor). */
  hoverCursor(x: number, y: number): 'pointer' | 'crosshair' | 'default' | 'move' | 'zoom-in' {
    const tool = this.env.tool();
    if (tool === 'zoom_in') return 'zoom-in';
    if (!isCursorTool(tool) && tool !== 'eraser') return 'crosshair';
    const sel = this.env.drawings().find((d) => d.id === this.env.selectedId());
    if (sel && tool !== 'eraser' && this.handleAt(sel, x, y, false)) return 'move';
    return this.drawingAt(x, y) ? 'pointer' : 'default';
  }

  private clampToPane(p: Point): Point {
    const w = this.env.paneWidth(), h = this.env.paneHeight();
    return { x: Math.max(0, Math.min(w - 1, p.x)), y: Math.max(0, Math.min(h - 1, p.y)) };
  }

  private moveCrosshair(p: Point | null) {
    this.cross = p ? this.clampToPane(p) : null;
    let shown = this.cross;
    // With the magnet on, the crosshair shows the price the point will really take.
    if (shown && this.env.magnet() !== 'off') {
      const a = this.anchor(shown.x, shown.y);
      const m = this.env.mapper();
      const y = a && m ? m.priceToY(a.price) : NaN;
      if (Number.isFinite(y)) shown = { x: shown.x, y };
    }
    this.env.setCrosshair(shown);
  }

  /** Crosshair lines at a screen position, without touching the placement crosshair state. */
  private showAt(x: number, y: number) {
    const p = this.clampToPane({ x, y });
    this.env.setCrosshair(p);
  }

  /**
   * While a drawing is being moved or stretched the crosshair sits on the point being moved, so its
   * price and time can be read against the axes (the stop and target of a position, for example).
   */
  private followCrosshair(g: Gesture, next: DrawingObject, x: number, y: number) {
    const m = this.env.mapper();
    const i = g.mode === 'handle' ? g.handle?.index : undefined;
    const pt = i !== undefined ? next.points[i] : undefined;
    if (m && pt) {
      const px = m.timeToX(pt.time), py = m.priceToY(pt.price);
      if (Number.isFinite(px) && Number.isFinite(py)) { this.showAt(px, py); return; }
    }
    if (g.mode === 'handle' && g.handle) { this.showAt(g.handle.x + (x - g.sx), g.handle.y + (y - g.sy)); return; }
    this.showAt(x, y);
  }

  private setPlacement(s: PlacementStatus | null) {
    this.placement = s;
    this.env.setPlacement(s);
  }

  private setDraft(d: DrawingObject | null) {
    this.draft = d;
    this.env.setDraft(d);
  }

  private setRuler(r: RulerState | null) {
    this.ruler = r;
    this.env.setRuler(r);
  }

  private beginPlacement() {
    const tool = this.env.tool();
    this.setDraft(null);
    const single = ASKS_FOR_TEXT.has(tool) || tool === 'long_position' || tool === 'short_position';
    const total = tool === 'ruler' ? 2 : single ? 1 : getRequiredPointsForTool(tool);
    this.setPlacement({ step: 0, total, aimed: false });
  }

  private advance(step: number) {
    if (this.placement) this.setPlacement({ ...this.placement, step, aimed: false });
  }

  /* ---------------------------------------------------------------- creating */

  private finish(d: DrawingObject) {
    const env = this.env;
    let result = d;
    if (d.points.length === 2 && NEEDS_THIRD.has(d.type)) {
      const [p0, p1] = d.points;
      const span = env.priceSpan();
      const offset = Math.abs(p1.price - p0.price) * 0.45 || (span ? span * 0.08 : 1);
      // The third point starts on a side where the shape does not cross itself.
      const edge =
        d.type === 'flat_top_bottom' ? Math.min(p0.price, p1.price)
        : d.type === 'disjoint_channel' ? Math.min(p1.price, 2 * p0.price - p1.price)
        : p1.price;
      result = { ...d, points: [p0, p1, { time: p1.time, price: edge - offset }] };
    }
    result = { ...result, ...getDefaultExtras(result.type) };
    // Straighten stays on for this tool until the person switches it off.
    if (result.points.length === 2 && canStraighten(result.type) && isStraightenOn(result.type)) {
      const m = env.mapper();
      const x = m ? m.timeToX(result.points[1].time) : 0;
      result = { ...alignHandleStraighten(result, m, (y) => env.pixelToRaw(x, y)?.price ?? null), angleLock: true };
    }
    this.setDraft(null);
    env.onAddDrawing(result);
    env.onSelectDrawing(result.id);
    this.afterTool();
    env.redraw();
  }

  /** Hands the tool back, or gets ready for the next drawing of the same kind. */
  private afterTool() {
    if (!this.env.stayInDrawingMode()) {
      this.moveCrosshair(null);
      this.setPlacement(null);
      this.env.onToolUsed();
    } else if (this.touchMode) {
      this.advance(0);
    }
  }

  private placeRuler(x: number, y: number) {
    const a = this.anchor(x, y);
    if (!a) return;
    if (!this.ruler || this.ruler.done) {
      this.setRuler({ start: a, end: a, done: false });
      this.advance(1);
    } else {
      this.setRuler({ ...this.ruler, end: a, done: true });
      this.afterTool();
    }
    this.env.redraw();
  }

  private placePoint(x: number, y: number) {
    const env = this.env;
    const tool = env.tool();
    if (isCursorTool(tool) || tool === 'eraser' || tool === 'zoom_in') return;
    if (tool === 'ruler') { this.placeRuler(x, y); return; }
    const point = this.anchor(x, y);
    if (!point) return;
    const type = tool as DrawingObject['type'];

    if (ASKS_FOR_TEXT.has(type)) {
      env.onRequestTextDrawing(point, type);
      this.afterTool();
      return;
    }
    if (type === 'long_position' || type === 'short_position') {
      const isLong = type === 'long_position';
      const span = env.priceSpan();
      const distance = span ? span * 0.12 : point.price * 0.005;
      const widthBars = Math.max(6, Math.round((env.paneWidth() * 0.28) / Math.max(0.5, env.barSpacing())));
      const endTime = env.xToTime(x + widthBars * env.barSpacing()) ?? point.time + widthBars * env.timeframeMs();
      this.finish({
        id: newDrawingId(), type, paneId: 'main',
        points: [point, { time: endTime, price: point.price + (isLong ? distance : -distance) }, { time: endTime, price: point.price + (isLong ? -distance : distance) }],
        riskAccountSize: 1000, riskPercent: 25, style: getDefaultStyle(type),
      } as DrawingObject);
      return;
    }
    const required = getRequiredPointsForTool(tool);
    if (required === 1) {
      this.finish({ id: newDrawingId(), type, paneId: 'main', points: [point], style: getDefaultStyle(type) } as DrawingObject);
      return;
    }
    if (!this.draft) {
      const draft = { id: newDrawingId(), type, paneId: 'main', points: [point, point], style: getDefaultStyle(type) } as DrawingObject;
      const bars = env.bars();
      if (type === 'bars_pattern' && bars.length > 10) {
        const slice = bars.slice(-12);
        draft.barsPatternData = slice.map((b) => ({ open: b.open, high: b.high, low: b.low, close: b.close, dt: b.time - slice[0].time }));
      }
      this.setDraft(draft);
      this.advance(1);
    } else {
      const earlier = this.draft.points.slice(0, -1);
      // A second tap on the same spot adds nothing to a path, so "Finish" only appears once there is one.
      if (required === 0 && this.samePlace(earlier[earlier.length - 1], point)) return;
      const committed = [...earlier, point];
      if (required > 0 && committed.length >= required) { this.finish({ ...this.draft, points: committed }); return; }
      this.setDraft({ ...this.draft, points: [...committed, point] });
      this.advance(committed.length);
    }
    env.redraw();
  }

  private previewAt(x: number, y: number) {
    if (this.ruler && !this.ruler.done && this.env.tool() === 'ruler') {
      const a = this.anchor(x, y);
      if (a) { this.setRuler({ ...this.ruler, end: a }); this.env.redraw(); }
      return;
    }
    if (!this.draft) return;
    const p = this.anchor(x, y);
    if (!p) return;
    this.setDraft({ ...this.draft, points: [...this.draft.points.slice(0, -1), p] });
    this.env.redraw();
  }

  private samePlace(a: DrawingObject['points'][number] | undefined, b: DrawingObject['points'][number]) {
    const m = this.env.mapper();
    if (!a || !m) return false;
    return Math.hypot(m.timeToX(b.time) - m.timeToX(a.time), m.priceToY(b.price) - m.priceToY(a.price)) <= 4;
  }

  /** Ends an open-ended tool. */
  finishPlacement() {
    const draft = this.draft;
    if (!draft) return;
    // Drop the live preview point and any repeats.
    const points = draft.points.slice(0, -1).filter((p, i, all) => i === 0 || !this.samePlace(all[i - 1], p));
    if (points.length >= 2) this.finish({ ...draft, points });
  }

  /** The cancel button of the placement bar. */
  cancelPlacement() {
    this.g = idle();
    this.setDraft(null);
    this.setRuler(null);
    this.moveCrosshair(null);
    this.setPlacement(null);
    this.env.onToolUsed();
    this.env.redraw();
  }

  private eraseAt(x: number, y: number, touch: boolean) {
    if (this.env.locked()) return;
    const hit = this.drawingAt(x, y, touch);
    if (hit && !hit.locked) this.env.onDeleteDrawing(hit.id);
  }

  /* ---------------------------------------------------------------- pointer */

  /** @returns true when the press belongs to a tool (the chart must not pan or zoom with it). */
  pointerDown(x: number, y: number, opts: { touch?: boolean; shift?: boolean } = {}): boolean {
    const env = this.env;
    const tool = env.tool();
    const touch = !!opts.touch;
    this.touchMode = touch;
    const g: Gesture = { ...idle(), touch, sx: x, sy: y, hadDraft: !!this.draft || (!!this.ruler && !this.ruler.done) };
    this.g = g;

    if (tool === 'eraser') {
      g.mode = 'erase';
      this.eraseAt(x, y, touch);
      return true;
    }
    if (tool === 'zoom_in') {
      g.mode = 'zoom';
      env.setZoomBox({ x0: x, y0: y, x1: x, y1: y });
      env.redraw();
      return true;
    }
    if (isCursorTool(tool) && opts.shift) { // Shift + drag measures without changing tool.
      const a = this.anchor(x, y);
      if (a) { g.mode = 'ruler'; this.setRuler({ start: a, end: a, done: false }); env.redraw(); return true; }
    }
    if (isFreehandTool(tool)) {
      const p = this.anchor(x, y, 'free');
      if (!p) return true;
      const type = tool as DrawingObject['type'];
      g.mode = 'brush';
      this.setDraft({ id: newDrawingId(), type, paneId: 'main', points: [p], style: getDefaultStyle(type) } as DrawingObject);
      env.redraw();
      return true;
    }
    if (!isCursorTool(tool)) {
      if (touch) {
        if (!this.cross) { this.moveCrosshair({ x, y }); this.beginPlacement(); }
        g.mode = 'placeCursor';
        g.startCross = this.cross ?? { x, y };
      } else {
        g.mode = 'place';
        this.placePoint(x, y);
      }
      return true;
    }

    // ----- cursor tool -----
    if (this.ruler?.done) { this.setRuler(null); env.redraw(); }
    const selected = env.drawings().find((d) => d.id === env.selectedId()) ?? null;
    if (selected && !selected.locked && !env.locked()) {
      const handle = this.handleAt(selected, x, y, touch);
      if (handle) { Object.assign(g, { mode: 'handle', original: selected, handle }); return true; }
    }
    const hit = this.drawingAt(x, y, touch);
    if (!hit) { g.mode = 'tap'; return false; }

    const movable = !hit.locked && !env.locked();
    // On a touch screen an unselected drawing is only selected by a tap, so a swipe that starts on
    // it still scrolls the chart.
    if (touch && hit.id !== env.selectedId()) { g.mode = 'tap'; g.tapSelectId = hit.id; return false; }
    if (!touch && hit.id !== env.selectedId()) env.onSelectDrawing(hit.id);
    if (!movable) {
      if (!touch) { g.mode = 'none'; return true; }
      g.mode = 'tap'; g.tapSelectId = hit.id; return false;
    }
    const handle = this.handleAt(hit, x, y, touch);
    Object.assign(g, { mode: handle ? 'handle' : 'move', original: hit, handle });
    return true;
  }

  private dragged(g: Gesture, x: number, y: number): DrawingObject | null {
    const env = this.env;
    const m = env.mapper();
    const original = g.original;
    if (!m || !original) return null;
    const dx = x - g.sx, dy = y - g.sy;

    if (g.mode === 'handle' && g.handle) {
      // Keep the offset between the pointer and the handle so nothing jumps.
      let target = { x: g.handle.x + dx, y: g.handle.y + dy };
      const locked = !!original.angleLock && original.points.length === 2;
      // Straightened line: which end moves, and whether it stays flat or upright.
      let line: { moved: number; flat: boolean } | null = null;
      if (locked) {
        const at = (i: number) => ({ x: m.timeToX(original.points[i].time), y: m.priceToY(original.points[i].price) });
        if (original.type === 'rect') {
          if (g.handle.shape === 'circle') {
            const a = at(0), b = at(1);
            target = squareCorner({ x: a.x + b.x - g.handle.x, y: a.y + b.y - g.handle.y }, target);
          }
        } else if (g.handle.index !== undefined) {
          const fixed = at(g.handle.index === 0 ? 1 : 0);
          const flat = isMostlyFlat(fixed, target);
          target = flat ? { x: target.x, y: fixed.y } : { x: fixed.x, y: target.y };
          line = { moved: g.handle.index, flat };
        }
      }
      const point = this.anchor(target.x, target.y, locked ? 'snap' : 'magnet');
      if (!point) return null;
      const next = g.handle.apply(point);
      return line ? alignLine(next, line.moved, line.flat) : next;
    }

    // Moving the whole drawing: whole bars sideways, any distance up and down.
    const freehand = isFreehandTool(original.type);
    const spacing = env.barSpacing();
    const shiftX = freehand || spacing <= 0 ? dx : Math.round(dx / spacing) * spacing;
    const points = original.points.map((p) => {
      const px = m.timeToX(p.time) + shiftX, py = m.priceToY(p.price) + dy;
      const moved = this.anchor(px, py, freehand || shiftX === 0 ? 'free' : 'snap');
      if (!moved || !Number.isFinite(moved.price) || !Number.isFinite(moved.time)) return p;
      return { time: shiftX === 0 ? p.time : moved.time, price: moved.price };
    });
    return { ...original, points };
  }

  /** @returns true while the press belongs to a tool. Plain hover returns false. */
  pointerMove(x: number, y: number): boolean {
    const env = this.env;
    const g = this.g;
    if (g.mode === 'none') { this.previewAt(x, y); return false; }
    const dx = x - g.sx, dy = y - g.sy;
    if (!g.moved && Math.hypot(dx, dy) > (g.touch ? TOUCH_SLOP : MOUSE_SLOP)) g.moved = true;

    switch (g.mode) {
      case 'handle':
      case 'move': {
        if (!g.moved) return true;
        const next = this.dragged(g, x, y);
        if (next) { g.preview = next; env.setPreview(next); this.followCrosshair(g, next, x, y); env.redraw(); }
        return true;
      }
      case 'brush': {
        const d = this.draft;
        const p = this.anchor(x, y, 'free');
        if (d && p) { this.setDraft({ ...d, points: [...d.points, p] }); this.showAt(x, y); env.redraw(); }
        return true;
      }
      case 'placeCursor': {
        if (!g.moved) return true;
        this.moveCrosshair({ x: g.startCross.x + dx, y: g.startCross.y + dy });
        if (this.cross) this.previewAt(this.cross.x, this.cross.y);
        if (this.placement && !this.placement.aimed) this.setPlacement({ ...this.placement, aimed: true });
        env.redraw();
        return true;
      }
      case 'place':
        this.previewAt(x, y);
        return true;
      case 'ruler': {
        const a = this.anchor(x, y);
        if (a && this.ruler) { this.setRuler({ ...this.ruler, end: a }); env.redraw(); }
        return true;
      }
      case 'zoom':
        env.setZoomBox({ x0: g.sx, y0: g.sy, x1: x, y1: y });
        env.redraw();
        return true;
      case 'erase':
        this.eraseAt(x, y, g.touch);
        return true;
      default:
        return false;
    }
  }

  /** Several samples of one stroke at once (coalesced pointer events). */
  brushSamples(samples: Point[]): boolean {
    const d = this.draft;
    if (this.g.mode !== 'brush' || !d) return false;
    const points = samples.map((s) => this.anchor(s.x, s.y, 'free')).filter((p): p is AnchorPoint => !!p);
    if (points.length === 0) return true;
    this.g.moved = true;
    this.setDraft({ ...d, points: [...d.points, ...points] });
    this.env.redraw();
    return true;
  }

  pointerUp(x: number, y: number): boolean {
    const env = this.env;
    const g = this.g;
    this.g = idle();
    switch (g.mode) {
      case 'handle':
      case 'move': {
        const next = g.moved ? this.dragged(g, x, y) ?? g.preview : null;
        if (next) env.onUpdateDrawing(next);
        env.setPreview(null);
        env.setCrosshair(this.cross);
        env.redraw();
        return true;
      }
      case 'brush': {
        const d = this.draft;
        this.setDraft(null);
        env.setCrosshair(this.cross);
        if (d && d.points.length > 1) this.finish(d);
        env.redraw();
        return true;
      }
      case 'placeCursor':
        if (!g.moved && this.cross) this.placePoint(this.cross.x, this.cross.y);
        return true;
      case 'place': {
        // Press, drag, release places the second point too.
        const far = Math.hypot(x - g.sx, y - g.sy) >= DRAG_THRESHOLD_PX;
        const startedDraft = !g.hadDraft && !!this.draft && this.draft.points.length === 2;
        const startedRuler = !g.hadDraft && env.tool() === 'ruler' && !!this.ruler && !this.ruler.done;
        if (far && (startedDraft || startedRuler)) this.placePoint(x, y);
        return true;
      }
      case 'ruler':
        if (this.ruler) { this.setRuler({ ...this.ruler, done: true }); env.redraw(); }
        return true;
      case 'zoom': {
        env.setZoomBox(null);
        if (Math.abs(x - g.sx) > 12) {
          env.onZoomRange(Math.min(g.sx, x), Math.max(g.sx, x));
          if (!env.stayInDrawingMode()) env.onToolUsed();
        }
        env.redraw();
        return true;
      }
      case 'tap':
        if (!g.moved && Math.hypot(x - g.sx, y - g.sy) <= (g.touch ? TOUCH_SLOP : MOUSE_SLOP)) {
          if (g.tapSelectId) env.onSelectDrawing(g.tapSelectId);
          else if (env.selectedId()) env.onSelectDrawing(null);
        }
        return false;
      case 'erase':
        return true;
      default:
        return false;
    }
  }

  /** The prices under the screen changed (new tick, zoom): put the placement crosshair back. */
  pointerRefresh() {
    if (this.cross) this.moveCrosshair(this.cross);
  }

  /** Mouse movement with no button held. */
  hover(x: number, y: number) {
    if (this.g.mode === 'none') this.previewAt(x, y);
  }

  /** A second finger arrived or the system took the pointer away: drop the gesture, keep placed points. */
  cancel() {
    const g = this.g;
    this.g = idle();
    if (g.mode === 'handle' || g.mode === 'move') this.env.setPreview(null);
    if (g.mode === 'zoom') this.env.setZoomBox(null);
    if (g.mode === 'brush') this.setDraft(null);
    if (g.mode === 'handle' || g.mode === 'move' || g.mode === 'brush') this.env.setCrosshair(this.cross);
    this.env.redraw();
  }

  /** Escape: cancel a draft or a measurement. @returns true if something was cancelled. */
  escape(): boolean {
    if (this.draft || this.ruler) {
      this.setDraft(null);
      this.setRuler(null);
      this.advance(0);
      this.env.redraw();
      return true;
    }
    if (this.g.mode !== 'none') { this.cancel(); return true; }
    return false;
  }

  /** Tool changed from outside: discard half-placed work and show the placement crosshair on touch. */
  toolChanged(touch: boolean) {
    const tool = this.env.tool();
    this.cancel();
    this.touchMode = touch;
    this.setDraft(null);
    if (!isCursorTool(tool)) this.setRuler(null); // a finished measurement stays until the next press
    this.env.setZoomBox(null);
    if (usesPlacementCrosshair(tool) && touch) {
      this.cross = null;
      this.moveCrosshair({ x: this.env.paneWidth() / 2, y: this.env.paneHeight() / 2 });
      this.beginPlacement();
      if (this.env.selectedId()) this.env.onSelectDrawing(null);
    } else {
      this.moveCrosshair(null);
      this.setPlacement(null);
    }
    this.env.redraw();
  }

  /** A different symbol or timeframe: nothing half-placed carries over. */
  seriesChanged() {
    this.cancel();
    this.setDraft(null);
    this.setRuler(null);
    this.advance(0);
    this.env.redraw();
  }

  reset() {
    this.g = idle();
    this.setDraft(null);
    this.setRuler(null);
    this.moveCrosshair(null);
    this.setPlacement(null);
    this.env.setZoomBox(null);
    this.env.setPreview(null);
  }
}
