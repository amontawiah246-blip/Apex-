/**
 * Small interface pieces drawn on top of the chart: the crosshair used to place drawings with a
 * finger, the bar that says what to do next, the "+" alert button and the dot cursor.
 *
 * The crosshair, "+" and dot follow the pointer, so they are moved directly through refs; a React
 * render on every pointer movement would make drawing feel slow.
 */
import React, { forwardRef, useImperativeHandle, useRef } from 'react';
import { Plus, Scissors, Trash2 } from 'lucide-react';
import type { PlacementStatus } from './drawingController';

export interface CrosshairView {
  x: number; y: number;               // container pixels
  paneLeft: number; paneWidth: number; plotHeight: number;
  price: string; time: string;
  priceOnLeft: boolean;
}
/** The Bar Replay scissors: a blue line at the chosen candle, the future dimmed, a time tag below. */
export interface ScissorsView {
  x: number; y: number;               // container pixels (x is the candle centre)
  paneLeft: number; paneWidth: number; plotHeight: number;
  label: string;
}
export interface ChartHudHandle {
  scissors(view: ScissorsView | null): void;
  crosshair(view: CrosshairView | null): void;
  plus(at: { x: number; y: number } | null): void;
  dot(at: { x: number; y: number } | null): void;
}

export function placementText(p: PlacementStatus): { count: string; text: string } {
  const { step, total, aimed } = p;
  if (total === 0) return { count: '', text: step === 0 ? 'Move cursor to start point' : 'Tap to add points' };
  // Each point takes two steps: move the cursor there, then tap.
  const count = `${Math.min(step, total - 1) * 2 + (aimed ? 2 : 1)} of ${total * 2}`;
  const first = step === 0, last = step >= total - 1;
  if (total === 1) return { count, text: aimed ? 'Tap to finish up' : 'Move cursor into position' };
  if (aimed) return { count, text: first ? 'Tap to set first point' : last ? 'Tap to finish up' : 'Tap to set next point' };
  return { count, text: `Move cursor to ${first ? 'start point' : last ? 'end point' : 'next point'}` };
}

interface Props {
  placement: PlacementStatus | null;
  onFinish: () => void;
  onCancel: () => void;
  onPlus: () => void;
}

const hidden: React.CSSProperties = { display: 'none', position: 'absolute', left: 0, top: 0, pointerEvents: 'none' };

export const ChartHud = forwardRef<ChartHudHandle, Props>(function ChartHud({ placement, onFinish, onCancel, onPlus }, ref) {
  const vert = useRef<HTMLDivElement>(null);
  const horz = useRef<HTMLDivElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const price = useRef<HTMLDivElement>(null);
  const time = useRef<HTMLDivElement>(null);
  const plus = useRef<HTMLButtonElement>(null);
  const dot = useRef<HTMLDivElement>(null);
  const cutVeil = useRef<HTMLDivElement>(null);
  const cutLine = useRef<HTMLDivElement>(null);
  const cutIcon = useRef<HTMLDivElement>(null);
  const cutTag = useRef<HTMLDivElement>(null);

  useImperativeHandle(ref, (): ChartHudHandle => {
    const place = (el: HTMLElement | null, x: number, y: number) => {
      if (!el) return;
      el.style.display = '';
      el.style.transform = `translate(${x}px, ${y}px)`;
    };
    const hide = (...els: (HTMLElement | null)[]) => els.forEach((el) => { if (el) el.style.display = 'none'; });
    return {
      scissors(v) {
        if (!v) { hide(cutVeil.current, cutLine.current, cutIcon.current, cutTag.current); return; }
        const x = Math.round(v.x);
        const right = v.paneLeft + v.paneWidth;
        if (cutVeil.current) {
          cutVeil.current.style.width = `${Math.max(0, right - x)}px`;
          cutVeil.current.style.height = `${v.plotHeight}px`;
          place(cutVeil.current, x, 0);
        }
        if (cutLine.current) { cutLine.current.style.height = `${v.plotHeight}px`; place(cutLine.current, x - 1, 0); }
        place(cutIcon.current, x - 11, Math.max(0, Math.min(v.plotHeight - 22, v.y - 11)));
        if (cutTag.current) {
          cutTag.current.textContent = v.label;
          cutTag.current.style.display = '';
          const w = cutTag.current.offsetWidth || 130;
          place(cutTag.current, Math.max(v.paneLeft, Math.min(right - w, x - w / 2)), v.plotHeight + 2);
        }
      },
      crosshair(v) {
        if (!v) { hide(vert.current, horz.current, ring.current, price.current, time.current); return; }
        if (vert.current) vert.current.style.height = `${v.plotHeight}px`;
        if (horz.current) horz.current.style.width = `${v.paneWidth}px`;
        place(vert.current, Math.round(v.x), 0);
        place(horz.current, v.paneLeft, Math.round(v.y));
        place(ring.current, v.x - 3.5, v.y - 3.5);
        if (price.current) {
          price.current.textContent = v.price;
          price.current.style.display = '';
          const x = v.priceOnLeft ? Math.max(0, v.paneLeft - price.current.offsetWidth) : v.paneLeft + v.paneWidth;
          place(price.current, x, v.y - 10);
        }
        if (time.current) {
          time.current.textContent = v.time;
          time.current.style.display = '';
          const w = time.current.offsetWidth || 120;
          const x = Math.max(v.paneLeft, Math.min(v.paneLeft + v.paneWidth - w, v.x - w / 2));
          place(time.current, x, v.plotHeight + 2);
        }
      },
      plus(at) { if (at) place(plus.current, at.x, at.y); else hide(plus.current); },
      dot(at) { if (at) place(dot.current, at.x - 6, at.y - 6); else hide(dot.current); },
    };
  }, []);

  const words = placement ? placementText(placement) : null;
  // Thin neutral lines, a small blue dot and dark labels, like TradingView (the old look was a thick
  // saturated-blue line with a large ring). The colours follow the light / dark theme.
  const line = 'color-mix(in srgb, var(--text-primary) 62%, transparent)';
  const tag = 'whitespace-nowrap rounded px-1.5 py-[3px] text-[11px] font-semibold leading-none';
  const tagStyle: React.CSSProperties = { ...hidden, background: 'var(--text-primary)', color: 'var(--canvas-bg)' };

  return (
    <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'hidden', zIndex: 25 }}>
      <div ref={cutVeil} data-testid="replay-future-veil" style={{ ...hidden, background: 'color-mix(in srgb, var(--canvas-bg) 58%, transparent)' }} />
      <div ref={cutLine} data-testid="replay-scissors-line" style={{ ...hidden, width: 2, background: '#2962FF' }} />
      <div ref={cutIcon} data-testid="replay-scissors" style={{ ...hidden, width: 22, height: 22, color: 'var(--text-primary)', background: 'var(--canvas-bg)', borderRadius: 11 }}>
        <Scissors style={{ display: 'block', margin: 3, width: 16, height: 16, transform: 'rotate(-90deg)' }} />
      </div>
      <div ref={cutTag} className={tag} style={{ ...hidden, background: '#2962FF', color: '#fff' }} />
      <div ref={vert} data-testid="draw-crosshair" style={{ ...hidden, width: 1, background: line }} />
      <div ref={horz} style={{ ...hidden, height: 1, background: line }} />
      <div ref={ring} style={{ ...hidden, width: 7, height: 7, borderRadius: 7, background: '#2962FF', boxShadow: '0 0 0 1.5px rgba(255,255,255,0.92)' }} />
      <div ref={price} className={tag} style={tagStyle} />
      <div ref={time} className={tag} style={tagStyle} />
      <div ref={dot} style={{ ...hidden, width: 12, height: 12, borderRadius: 12, background: '#F23645', opacity: 0.75 }} />
      <button
        ref={plus}
        type="button"
        aria-label="Add alert at this price"
        data-chart-ui
        onClick={onPlus}
        style={{ ...hidden, pointerEvents: 'auto', width: 22, height: 22 }}
        className="flex items-center justify-center rounded-md bg-accent text-white shadow"
      >
        <Plus style={{ width: 16, height: 16, pointerEvents: 'none' }} />
      </button>
      {placement && words && (
        <div className="absolute inset-x-0 top-2 flex justify-center px-2">
          <div
            role="status"
            data-chart-ui
            style={{ pointerEvents: 'auto' }}
            className="flex w-full max-w-md items-center gap-2 rounded-lg bg-fill py-1.5 pl-2 pr-1.5 text-[13px] text-white shadow-lg"
          >
            {words.count && (
              <span className="whitespace-nowrap rounded-md bg-white/15 px-2 py-1 text-[12px] font-semibold">{words.count}</span>
            )}
            <span className="min-w-0 flex-1 truncate py-1 text-center">{words.text}</span>
            {placement.total === 0 && placement.step >= 2 && (
              <button type="button" onClick={onFinish} className="rounded-md bg-accent px-2.5 py-1 font-semibold">
                Finish
              </button>
            )}
            <button type="button" aria-label="Cancel drawing" onClick={onCancel} className="rounded-md p-1.5 active:bg-white/15">
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
});
