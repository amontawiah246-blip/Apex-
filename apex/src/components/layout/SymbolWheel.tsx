import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronsUpDown } from 'lucide-react';
import { tvTicker } from '../../utils/symbolNames';
import type { ProviderId } from '../../types/trading';
import { WheelPopup, badgeColorFor } from './WheelPopup';

export interface WheelItem {
  provider: ProviderId;
  symbol: string;
  displayName: string;
  precision: number;
  category?: string;
}

interface SymbolWheelProps {
  items: WheelItem[];
  current: { provider: ProviderId; symbol: string; displayName: string; precision: number };
  onSelect: (item: WheelItem) => void;
  onOpenSearch: () => void;
}

const ROW = 36;

/**
 * A scrollable symbol chip: swipe it up/down to move through your watchlist.
 * When you stop on a pair it opens automatically (after a short settle delay).
 */
export const SymbolWheel: React.FC<SymbolWheelProps> = ({ items, current, onSelect, onOpenSearch }) => {
  const ref = useRef<HTMLDivElement>(null);
  const timer = useRef<number | null>(null);
  const programmatic = useRef(false);
  const hideTimer = useRef<number | null>(null);
  const [pop, setPop] = useState<{ open: boolean; pos: number; anchor: { left: number; top: number; width: number } | null }>({ open: false, pos: 0, anchor: null });

  const list = useMemo(() => {
    const has = items.some((i) => i.provider === current.provider && i.symbol === current.symbol);
    return has ? items : [{ ...current }, ...items];
  }, [items, current]);

  const currentIndex = Math.max(
    0,
    list.findIndex((i) => i.provider === current.provider && i.symbol === current.symbol)
  );

  // Keep the wheel parked on the active pair (also when it changes from elsewhere).
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (Math.round(el.scrollTop / ROW) === currentIndex) return;
    programmatic.current = true;
    el.scrollTo({ top: currentIndex * ROW, behavior: 'auto' });
    window.setTimeout(() => {
      programmatic.current = false;
    }, 120);
  }, [currentIndex, list.length]);

  useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current);
      if (hideTimer.current) window.clearTimeout(hideTimer.current);
    },
    []
  );

  const onScroll = () => {
    if (programmatic.current) return;
    const box = ref.current;
    if (box) {
      // The frosted picker follows the finger while the chip is scrolled and fades shortly after it stops.
      const r = box.getBoundingClientRect();
      const pos = Math.max(0, Math.min(list.length - 1, box.scrollTop / ROW));
      setPop({ open: true, pos, anchor: { left: r.left - 6, top: r.top, width: r.width } });
      if (hideTimer.current) window.clearTimeout(hideTimer.current);
      hideTimer.current = window.setTimeout(() => setPop((p) => ({ ...p, open: false })), 650);
    }
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const el = ref.current;
      if (!el) return;
      const idx = Math.max(0, Math.min(list.length - 1, Math.round(el.scrollTop / ROW)));
      const picked = list[idx];
      if (picked && !(picked.provider === current.provider && picked.symbol === current.symbol)) {
        try {
          navigator.vibrate?.(8);
        } catch {
          /* ignore */
        }
        onSelect(picked);
      }
    }, 280);
  };

  return (
    <div
      className="relative flex items-center rounded-full bg-fill pl-1.5 pr-2"
      style={{ height: ROW }}
    >
      <div
        ref={ref}
        onScroll={onScroll}
        onClick={onOpenSearch}
        className="no-scrollbar snap-y snap-mandatory overflow-y-auto overscroll-contain touch-pan-y"
        style={{ height: ROW, width: 84 }}
        title="Swipe up / down to switch pair — tap to search"
      >
        {list.map((it) => {
          const active = it.provider === current.provider && it.symbol === current.symbol;
          return (
            <div
              key={`${it.provider}:${it.symbol}`}
              className={`flex snap-center items-center justify-center px-1 text-xs font-bold truncate transition-opacity ${
                active ? 'text-ink' : 'text-ink-2'
              }`}
              style={{ height: ROW }}
            >
              {tvTicker(it.symbol)}
            </div>
          );
        })}
      </div>
      <ChevronsUpDown className="w-3.5 h-3.5 shrink-0 text-ink-2 pointer-events-none" />
      <WheelPopup
        open={pop.open}
        anchor={pop.anchor}
        pos={pop.pos}
        width={210}
        items={list.map((it) => ({ key: `${it.provider}:${it.symbol}`, label: tvTicker(it.symbol), badge: tvTicker(it.symbol).slice(0, 3).toUpperCase(), badgeColor: badgeColorFor(it.symbol) }))}
      />
    </div>
  );
};
