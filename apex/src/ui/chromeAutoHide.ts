/**
 * Hides the floating toolbars while the trader is working the chart (drag, pinch, trackpad
 * scroll) and brings them back when the hand rests or the pointer reaches for a screen edge.
 * State is written straight to a data attribute so panning never re-renders React.
 */
import { useEffect, useSyncExternalStore, type RefObject } from 'react';

const KEY = 'apexchart.toolbarAutoHide';
const RETURN_MS = 1400;
const DRAG_SLOP = 8;
const EDGE_PX = 72;

const listeners = new Set<() => void>();
let enabled = true;
try { enabled = localStorage.getItem(KEY) !== 'off'; } catch { /* private mode */ }

export function setToolbarAutoHide(next: boolean): void {
  enabled = next;
  try { localStorage.setItem(KEY, next ? 'on' : 'off'); } catch { /* ignore */ }
  listeners.forEach((l) => l());
}

export function useToolbarAutoHide(): boolean {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => { listeners.delete(l); }; },
    () => enabled,
    () => true
  );
}

/**
 * @param stageRef element that contains both the chart (marked `data-chart-surface`) and the chrome
 * @param suspended keep the toolbars visible (for example while a drawing tool is armed)
 */
export function useChromeAutoHide(stageRef: RefObject<HTMLElement | null>, suspended: boolean): void {
  const autoHide = useToolbarAutoHide();

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    stage.dataset.chrome = 'visible';
    if (!autoHide || suspended) return;

    let timer = 0;
    const pointers = new Map<number, { x: number; y: number }>();

    const show = () => { window.clearTimeout(timer); stage.dataset.chrome = 'visible'; };
    const showSoon = () => { window.clearTimeout(timer); timer = window.setTimeout(show, RETURN_MS); };
    const hide = () => {
      // An open menu or flyout marks itself with data-chrome-lock.
      if (stage.querySelector('[data-chrome-lock]')) return;
      window.clearTimeout(timer);
      stage.dataset.chrome = 'hidden';
    };
    const onChart = (target: EventTarget | null) =>
      target instanceof Element && target.closest('[data-chart-surface]') !== null &&
      target.closest('button, input, select, textarea, [role="dialog"]') === null;

    const down = (e: PointerEvent) => {
      if (onChart(e.target)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    };
    const move = (e: PointerEvent) => {
      const start = pointers.get(e.pointerId);
      if (start) {
        if (pointers.size > 1 || Math.hypot(e.clientX - start.x, e.clientY - start.y) > DRAG_SLOP) hide();
        return;
      }
      if (e.pointerType === 'mouse' && e.buttons === 0 && stage.dataset.chrome === 'hidden') {
        const r = stage.getBoundingClientRect();
        if (e.clientY - r.top < EDGE_PX || e.clientX - r.left < EDGE_PX) show();
      }
    };
    const up = (e: PointerEvent) => {
      if (pointers.delete(e.pointerId) && pointers.size === 0) showSoon();
    };
    // Touch browsers may cancel the pointer once a scroll gesture starts; follow touch end too.
    const touchEnd = (e: TouchEvent) => {
      if (e.touches.length === 0) { pointers.clear(); showSoon(); }
    };
    const wheel = (e: WheelEvent) => {
      if (!onChart(e.target)) return;
      hide();
      showSoon();
    };

    const opts = { capture: true, passive: true } as const;
    stage.addEventListener('pointerdown', down, opts);
    stage.addEventListener('wheel', wheel, opts);
    window.addEventListener('pointermove', move, opts);
    window.addEventListener('pointerup', up, opts);
    window.addEventListener('pointercancel', up, opts);
    window.addEventListener('touchend', touchEnd, opts);
    window.addEventListener('blur', show);
    return () => {
      window.clearTimeout(timer);
      stage.removeEventListener('pointerdown', down, true);
      stage.removeEventListener('wheel', wheel, true);
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
      window.removeEventListener('touchend', touchEnd, true);
      window.removeEventListener('blur', show);
      stage.dataset.chrome = 'visible';
    };
  }, [stageRef, autoHide, suspended]);
}
