import React from 'react';
import { createPortal } from 'react-dom';

export interface WheelPopupItem {
  key: string;
  label: string;
  /** Short text for the round badge (symbols). Leave out for plain labels (timeframes). */
  badge?: string;
  badgeColor?: string;
}

const PALETTE = ['#F7931A', '#2962FF', '#089981', '#7C3AED', '#E11D48', '#0891B2', '#D97706'];
export function badgeColorFor(text: string): string {
  let h = 0;
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

const ROW_H = 46;
const VISIBLE = 4; // rows shown above and below the middle one

interface WheelPopupProps {
  open: boolean;
  /** The chip being scrolled: the popup floats just above it. */
  anchor: { left: number; top: number; width: number } | null;
  items: WheelPopupItem[];
  /** Fractional position in the list (scrollTop / row height), so rows follow the finger smoothly. */
  pos: number;
  width: number;
}

/**
 * TradingView's scroll picker: while you scroll the pair or timeframe chip, a frosted white panel rises over the
 * chart showing the list sliding past with the pair under your finger in the middle, then fades once you stop.
 */
export const WheelPopup: React.FC<WheelPopupProps> = ({ open, anchor, items, pos, width }) => {
  if (!anchor || typeof document === 'undefined') return null;
  const height = ROW_H * (VISIBLE * 2 + 1);
  const left = Math.max(8, Math.min(window.innerWidth - width - 8, anchor.left));
  const bottom = Math.max(8, window.innerHeight - anchor.top + 10);
  const first = Math.max(0, Math.floor(pos) - VISIBLE - 1);
  const last = Math.min(items.length - 1, Math.ceil(pos) + VISIBLE + 1);
  const rows: React.ReactNode[] = [];
  for (let i = first; i <= last; i++) {
    const it = items[i];
    const d = i - pos; // distance from the middle in rows
    const ad = Math.abs(d);
    const centre = ad < 0.5;
    rows.push(
      <div
        key={it.key}
        className="absolute inset-x-0 flex items-center gap-3 px-4"
        style={{
          height: ROW_H,
          top: height / 2 - ROW_H / 2,
          transform: `translateY(${d * ROW_H}px) scale(${1 - Math.min(ad, 4) * 0.04})`,
          opacity: Math.max(0, 1 - ad * 0.27),
          transition: 'opacity 90ms linear',
        }}
      >
        {it.badge !== undefined && (
          <span
            className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white"
            style={{ background: it.badgeColor || '#2962FF' }}
          >
            {it.badge}
          </span>
        )}
        <span className={`truncate ${it.badge !== undefined ? '' : 'w-full text-center'} ${centre ? 'text-[22px] font-bold text-black dark:text-white' : 'text-[19px] font-medium text-black/55 dark:text-white/55'}`}>
          {it.label}
        </span>
      </div>
    );
  }
  return createPortal(
    <div
      aria-hidden
      className="pointer-events-none fixed z-[70] overflow-hidden rounded-3xl border border-white/60 bg-white/55 shadow-[0_18px_50px_rgba(0,0,0,0.25)] backdrop-blur-xl backdrop-saturate-150 dark:border-white/10 dark:bg-black/45"
      style={{
        left, bottom, width, height,
        opacity: open ? 1 : 0,
        transform: open ? 'translateY(0) scale(1)' : 'translateY(8px) scale(0.97)',
        transition: 'opacity 180ms ease, transform 180ms ease',
        WebkitMaskImage: 'linear-gradient(to bottom, transparent 0%, #000 22%, #000 78%, transparent 100%)',
        maskImage: 'linear-gradient(to bottom, transparent 0%, #000 22%, #000 78%, transparent 100%)',
        WebkitBackdropFilter: 'blur(18px) saturate(1.5)',
      }}
    >
      {rows}
    </div>,
    document.body
  );
};
