/**
 * Decides, for every press on the chart, who owns it:
 *   - a drawing tool or a drawing (DrawingController): the chart library must not see the touch, or
 *     it would scroll while the drawing is being made;
 *   - otherwise Lightweight Charts keeps it (scrolling, pinch, axis scaling, long-press crosshair).
 *
 * It listens in the capture phase on the chart's container, so it runs before the library's own
 * listeners, and stops only the touch / mouse events of presses a tool owns.
 *
 * It also adds what the library does not do: double tap to open settings, moving the chart up and
 * down while auto scale is on, picking a replay start, and dragging stop-loss / take-profit lines.
 */
import { isCursorTool, usesPlacementCrosshair, type DrawingController, type Point } from './drawingController';

const LONG_PRESS_MS = 240;      // the library switches to its tracking crosshair after this
const TOUCH_SLOP = 7;
const MOUSE_SLOP = 3;
const DOUBLE_TAP_MS = 330;
const DOUBLE_TAP_SLOP = 30;

export type Zone = 'pane' | 'subpane' | 'priceAxis' | 'timeAxis';

export interface ChartGeometry {
  paneLeft: number;
  paneWidth: number;
  paneHeight: number;      // main pane
  height: number;          // whole chart
  timeAxisHeight: number;
}

export interface SltpHit { posId: string; kind: 'sl' | 'tp' }

export interface RouterEnv {
  controller: DrawingController;
  tool(): string;
  geometry(): ChartGeometry;
  /** The indicator pane under a whole-chart y (null on the price pane or off the panes). */
  paneAt(y: number): { id: string; top: number } | null;
  /** Tells the canvas which pane the next controller calls belong to ('main' = price pane). */
  setActivePane(pane: { id: string; top: number } | null): { id: string; top: number } | null;
  replayPicking(): boolean;
  /** Pane x of the scissors line, or null when none is placed. */
  replayLineX(): number | null;
  onReplayPick(x: number): void;
  /** Moves the replay crosshair (touch: while the finger is down; mouse: while hovering). */
  replayMove(x: number, y: number): void;
  /** A drag ended while choosing the replay start: leave the line where it is. */
  replayHold(x: number): void;
  sltpAt(x: number, y: number, touch: boolean): SltpHit | null;
  sltpMove(hit: SltpHit, y: number): void;
  sltpEnd(hit: SltpHit, y: number, commit: boolean): void;
  /** A plain tap on empty chart. */
  onTap(): void;
  onDoubleTap(x: number, y: number, touch: boolean): void;
  /** A gesture on the price axis ended. `tap` = no dragging. */
  onPriceAxisEnd(tap: boolean): void;
  /** Auto scale is on and the user started to drag up or down. @returns false if not possible. */
  verticalPanStart(): boolean;
  verticalPan(dy: number): void;
  /** The user is scrolling or zooming by hand (used to share the time window between charts). */
  onUserInput(): void;
  setCursor(cursor: string): void;
}

interface Press {
  id: number;
  touch: boolean;
  zone: Zone;
  sx: number; sy: number;
  x: number; y: number;
  startedAt: number;
  moved: boolean;
  consumed: boolean;
  /** The controller saw the press and must see the release. */
  toController: boolean;
  replay: boolean;
  /** Choosing the replay start: this press grabbed the scissors line (otherwise the chart pans). */
  lineDrag: boolean;
  sltp: SltpHit | null;
  /** The library's tracking crosshair was already up when the press began. */
  tracking: boolean;
  longPressed: boolean;
  vertical: 'undecided' | 'active' | 'off';
  /** Indicator pane the press started in; y values given to the controller are relative to its top. */
  pane: { id: string; top: number } | null;
}

export function zoneOf(x: number, y: number, g: ChartGeometry): Zone {
  if (y >= g.height - g.timeAxisHeight) return 'timeAxis';
  if (x < 0 || x >= g.paneWidth) return 'priceAxis';
  return y < g.paneHeight ? 'pane' : 'subpane';
}

export interface PointerRouter {
  detach(): void;
  /** Forget the tracking crosshair (new symbol, tool change). */
  resetTracking(): void;
}

export function attachPointerRouter(el: HTMLElement, env: RouterEnv): PointerRouter {
  const pointers = new Set<number>();
  let press: Press | null = null;
  /** True while the current press (and the mouse events that follow it) is hidden from the library. */
  let swallow = false;
  let tracking = false;
  let longPressTimer = 0;
  let lastTap = { time: -Infinity, x: 0, y: 0 };
  let lastPointerType = 'mouse';
  const win: Window = el.ownerDocument.defaultView ?? window;

  const local = (e: { clientX: number; clientY: number }): Point => {
    const r = el.getBoundingClientRect();
    return { x: e.clientX - r.left - env.geometry().paneLeft, y: e.clientY - r.top };
  };
  const clearLongPress = () => {
    if (longPressTimer) win.clearTimeout(longPressTimer);
    longPressTimer = 0;
  };

  const endPress = () => {
    clearLongPress();
    press = null;
    win.removeEventListener('pointermove', onMove, true);
    win.removeEventListener('pointerup', onUp, true);
    win.removeEventListener('pointercancel', onCancel, true);
  };

  const abort = () => {
    const p = press;
    if (!p) return;
    if (p.sltp) env.sltpEnd(p.sltp, p.y, false);
    else if (p.toController) env.controller.cancel();
    endPress();
  };

  function onDown(e: PointerEvent) {
    lastPointerType = e.pointerType;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    // Buttons drawn on top of the chart (placement bar, "+") handle themselves.
    if ((e.target as Element | null)?.closest?.('[data-chart-ui]')) return;
    if (e.isPrimary) pointers.clear();
    pointers.add(e.pointerId);
    env.onUserInput();

    if (pointers.size > 1) { // second finger: pinch zoom belongs to the library
      abort();
      swallow = false;
      lastTap = { time: -Infinity, x: 0, y: 0 };
      return;
    }
    abort();
    swallow = false;
    const touch = e.pointerType !== 'mouse';
    const { x, y } = local(e);
    const zone = zoneOf(x, y, env.geometry());
    const p: Press = {
      id: e.pointerId, touch, zone, sx: x, sy: y, x, y, startedAt: e.timeStamp, moved: false,
      consumed: false, toController: false, replay: false, lineDrag: false, sltp: null, tracking: touch && tracking,
      longPressed: false, vertical: 'undecided', pane: null,
    };
    press = p;
    // While choosing the replay start every press belongs to the scissors, indicator panes included.
    const replayChoosing = env.replayPicking() && (zone === 'pane' || zone === 'subpane');
    const hitPane = zone === 'subpane' && !replayChoosing ? env.paneAt(y) : null;
    // Returns the pane the controller really works in (a half placed drawing keeps its own pane).
    p.pane = env.setActivePane(hitPane);
    if (p.pane) { p.y = p.sy = y - p.pane.top; }
    win.addEventListener('pointermove', onMove, true);
    win.addEventListener('pointerup', onUp, true);
    win.addEventListener('pointercancel', onCancel, true);

    // The finger crosshair can be steered from anywhere in the chart, indicator panes included.
    if (zone !== 'pane' && !p.pane && !replayChoosing) return;
    if (p.pane) { // drawings inside an indicator pane: price pane features (replay, SL/TP) do not apply
      if (isCursorTool(env.tool()) && p.tracking) return;
      p.toController = true;
      p.consumed = swallow = env.controller.pointerDown(p.x, p.y, { touch, shift: e.shiftKey });
      return;
    }
    if (env.replayPicking()) {
      p.replay = true;
      // Like TradingView: the chart can still be dragged to look further back while choosing. Only a touch that
      // starts on the blue line moves the line; a drag anywhere else pans the chart, and a plain tap picks the
      // candle under the line. With a mouse the line follows the cursor, so a drag always pans.
      const lx = env.replayLineX();
      p.lineDrag = touch && (lx === null || Math.abs(x - lx) <= 36);
      if (p.lineDrag) {
        p.consumed = swallow = true; // the chart must not pan while the line is dragged
      } else if (!touch) {
        env.replayMove(x, y);
      }
      return;
    }
    const cursorTool = isCursorTool(env.tool());
    if (p.tracking && cursorTool) return; // dragging moves the tracking crosshair; a tap closes it

    if (cursorTool) {
      const hit = env.sltpAt(x, y, touch);
      if (hit) { p.sltp = hit; p.consumed = swallow = true; return; }
    }
    p.toController = true;
    p.consumed = swallow = env.controller.pointerDown(x, y, { touch, shift: e.shiftKey });

    if (touch && !p.consumed) {
      longPressTimer = win.setTimeout(() => {
        longPressTimer = 0;
        if (press !== p || p.moved) return;
        p.longPressed = true;
        tracking = true;
        env.controller.cancel(); // a long press is neither a tap nor a drag of a drawing
        p.toController = false;
      }, LONG_PRESS_MS);
    }
  }

  function onMove(e: PointerEvent) {
    const p = press;
    if (!p || e.pointerId !== p.id) return;
    const { x, y: yAll } = local(e);
    const y = press?.pane ? yAll - press.pane.top : yAll;
    const prevY = p.y;
    p.x = x; p.y = y;
    const dx = x - p.sx, dy = y - p.sy;
    if (!p.moved && Math.hypot(dx, dy) > (p.touch ? TOUCH_SLOP : MOUSE_SLOP)) {
      p.moved = true;
      clearLongPress();
    }
    if (p.moved) env.onUserInput();

    if (p.replay) { if (p.lineDrag && p.moved) env.replayMove(x, y); return; }
    if (p.sltp) { env.sltpMove(p.sltp, y); return; }
    if (p.consumed) {
      const samples = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
      if (samples.length > 1 && env.controller.brushSamples(samples.map((q) => { const l = local(q); return p.pane ? { x: l.x, y: l.y - p.pane.top } : l; }))) return;
      env.controller.pointerMove(x, y);
      return;
    }
    if (p.toController) env.controller.pointerMove(x, y);

    // Up / down movement while auto scale is on.
    if (p.zone !== 'pane' || p.tracking || p.longPressed || !isCursorTool(env.tool()) || !p.moved) return;
    if (p.vertical === 'undecided') {
      const mostlyVertical = Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx) * 1.4;
      if (mostlyVertical || Math.abs(dy) > 40) {
        p.vertical = env.verticalPanStart() ? 'active' : 'off';
        if (p.vertical === 'active') env.verticalPan(dy);
      }
    } else if (p.vertical === 'active') {
      env.verticalPan(y - prevY);
    }
  }

  function onUp(e: PointerEvent) {
    pointers.delete(e.pointerId);
    const p = press;
    if (!p || e.pointerId !== p.id) return;
    const { x, y: yAll } = local(e);
    const y = press?.pane ? yAll - press.pane.top : yAll;
    const moved = p.moved || Math.hypot(x - p.sx, y - p.sy) > (p.touch ? TOUCH_SLOP : MOUSE_SLOP);
    const cursorTool = isCursorTool(env.tool());
    const openPath = env.controller.isOpenPath();
    endPress();

    if (p.sltp) { env.sltpEnd(p.sltp, y, moved); return; }
    if (p.zone === 'priceAxis') { env.onPriceAxisEnd(!moved); return; }
    if (p.replay) {
      if (moved) { if (p.lineDrag) env.replayHold(x); } // dragged: the line stays where it was left (a pan keeps it too)
      else env.onReplayPick(x);                          // tapped: start the replay at the line
      return;
    }
    if (p.tracking) { // the library closes its crosshair on this tap
      if (!moved) tracking = false;
      return;
    }
    if (p.toController) env.controller.pointerUp(x, y);
    if (moved || p.longPressed || (p.zone !== 'pane' && !p.toController)) { lastTap = { time: -Infinity, x, y }; return; }

    if (p.touch) {
      const double = e.timeStamp - lastTap.time < DOUBLE_TAP_MS && Math.hypot(x - lastTap.x, y - lastTap.y) < DOUBLE_TAP_SLOP;
      lastTap = { time: double ? -Infinity : e.timeStamp, x, y };
      if (double) {
        if (openPath) env.controller.finishPlacement();
        else if (cursorTool) env.onDoubleTap(x, y, true);
        return;
      }
    }
    if (cursorTool) env.onTap();
  }

  function onCancel(e: PointerEvent) {
    pointers.delete(e.pointerId);
    if (press && e.pointerId === press.id) abort();
  }

  const onHover = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' || press || e.buttons !== 0) return;
    const { x, y } = local(e);
    const zone = zoneOf(x, y, env.geometry());
    const pane = zone === 'subpane' ? env.paneAt(y) : null;
    if (zone !== 'pane' && !pane) { env.setCursor(''); return; }
    const used = env.setActivePane(pane);
    const ly = used ? y - used.top : y;
    if (!pane && env.replayPicking()) env.replayMove(x, y);
    env.controller.hover(x, ly);
    env.setCursor(!pane && env.replayPicking() ? 'col-resize' : env.controller.hoverCursor(x, ly));
  };

  const onDoubleClick = (e: MouseEvent) => {
    if (lastPointerType !== 'mouse') return; // touch double taps are handled when the finger lifts
    const { x, y } = local(e);
    const zone = zoneOf(x, y, env.geometry());
    if (zone === 'priceAxis') { env.onPriceAxisEnd(false); return; }
    if (env.controller.isOpenPath()) { env.controller.finishPlacement(); return; }
    if (zone === 'pane' && isCursorTool(env.tool())) { env.setActivePane(null); env.onDoubleTap(x, y, false); }
    else if (zone === 'subpane' && isCursorTool(env.tool())) {
      const pane = env.paneAt(y);
      if (pane) { env.setActivePane(pane); env.onDoubleTap(x, y - pane.top, false); }
    }
  };

  // The library listens for touch and mouse events: hide the ones that belong to a tool.
  const hide = (e: Event) => {
    if (!swallow) return;
    if ((e.target as Element | null)?.closest?.('[data-chart-ui]')) return;
    e.stopPropagation();
    // No scrolling, text selection or imitation mouse events for a press a tool owns.
    if (e.cancelable && (e.type === 'touchend' || e.type === 'touchmove' || e.type === 'mousedown')) e.preventDefault();
  };
  const onContextMenu = (e: Event) => {
    if (lastPointerType === 'mouse') return;
    e.preventDefault(); // a long press must show the crosshair, not the browser menu
    e.stopPropagation();
  };
  const onWheel = () => env.onUserInput();
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') env.controller.escape(); };

  const hidden = ['touchstart', 'touchmove', 'touchend', 'touchcancel', 'mousedown', 'mouseup'] as const;
  el.addEventListener('pointerdown', onDown, true);
  el.addEventListener('pointermove', onHover, true);
  el.addEventListener('dblclick', onDoubleClick, true);
  el.addEventListener('contextmenu', onContextMenu, true);
  el.addEventListener('wheel', onWheel, { capture: true, passive: true });
  for (const type of hidden) el.addEventListener(type, hide, { capture: true, passive: false });
  win.addEventListener('keydown', onKey);

  return {
    resetTracking: () => { tracking = false; },
    detach: () => {
      abort();
      el.removeEventListener('pointerdown', onDown, true);
      el.removeEventListener('pointermove', onHover, true);
      el.removeEventListener('dblclick', onDoubleClick, true);
      el.removeEventListener('contextmenu', onContextMenu, true);
      el.removeEventListener('wheel', onWheel, true);
      for (const type of hidden) el.removeEventListener(type, hide, true);
      win.removeEventListener('keydown', onKey);
    },
  };
}
