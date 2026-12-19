import React, { useEffect, useRef, useState } from 'react';
import { TimeframeSheet } from '../../ui/TimeframeSheet';
import type { Timeframe } from '../../types/trading';
import { WheelPopup } from './WheelPopup';

const ROW = 36;
const TIMEFRAMES: Timeframe[] = [
  '1s', '1m', '3m', '5m', '15m', '30m', '45m', '1h', '2h',
  '4h', '6h', '8h', '12h', '1d', '3d', '1w', '1M',
];

interface TimeframeWheelProps {
  current: Timeframe;
  onSelect: (tf: Timeframe) => void;
  favorites?: Timeframe[];
  onToggleFavorite?: (tf: Timeframe) => void;
  panelVisible?: boolean;
  onTogglePanel?: () => void;
}

/** A scrollable timeframe chip: swipe up / down, and it opens where you stop. */
export const TimeframeWheel: React.FC<TimeframeWheelProps> = ({ current, onSelect, favorites, onToggleFavorite, panelVisible, onTogglePanel }) => {
  const ref = useRef<HTMLDivElement>(null);
  const timer = useRef<number | null>(null);
  const programmatic = useRef(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const hideTimer = useRef<number | null>(null);
  const [pop, setPop] = useState<{ open: boolean; pos: number; anchor: { left: number; top: number; width: number } | null }>({ open: false, pos: 0, anchor: null });

  const list = TIMEFRAMES.includes(current) ? TIMEFRAMES : [current, ...TIMEFRAMES];
  const currentIndex = list.indexOf(current);

  useEffect(() => {
    const el = ref.current;
    if (!el || Math.round(el.scrollTop / ROW) === currentIndex) return;
    programmatic.current = true;
    el.scrollTo({ top: currentIndex * ROW, behavior: 'auto' });
    window.setTimeout(() => {
      programmatic.current = false;
    }, 120);
  }, [currentIndex]);

  // Always call the newest handler, even if the pair changed while the wheel settled.
  const selectRef = useRef(onSelect);
  selectRef.current = onSelect;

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
      const r = box.getBoundingClientRect();
      const pos = Math.max(0, Math.min(list.length - 1, box.scrollTop / ROW));
      setPop({ open: true, pos, anchor: { left: r.left - 26, top: r.top, width: r.width } });
      if (hideTimer.current) window.clearTimeout(hideTimer.current);
      hideTimer.current = window.setTimeout(() => setPop((p) => ({ ...p, open: false })), 650);
    }
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const el = ref.current;
      if (!el) return;
      const picked = list[Math.max(0, Math.min(list.length - 1, Math.round(el.scrollTop / ROW)))];
      if (picked && picked !== current) {
        navigator.vibrate?.(8);
        selectRef.current(picked);
      }
    }, 280);
  };

  return (
    <>
    <div
      ref={ref}
      onScroll={onScroll}
      title="Tap for all timeframes, swipe up / down to step through them"
      className="no-scrollbar snap-y snap-mandatory overflow-y-auto overscroll-contain touch-pan-y rounded-lg bg-fill !rounded-full shrink-0"
      style={{ height: ROW, width: 44 }}
    >
      {list.map((tf) => (
        <button
          key={tf}
          type="button"
          onClick={() => (tf === current ? setSheetOpen(true) : onSelect(tf))}
          aria-haspopup="dialog"
          className={`flex w-full snap-center items-center justify-center text-xs font-bold ${
            tf === current ? 'text-ink' : 'text-ink-2'
          }`}
          style={{ height: ROW }}
        >
          {tf}
        </button>
      ))}
    </div>
    <WheelPopup open={pop.open} anchor={pop.anchor} pos={pop.pos} width={96} items={list.map((tf) => ({ key: tf, label: tf }))} />
    <TimeframeSheet
      open={sheetOpen} current={current} onSelect={onSelect} onClose={() => setSheetOpen(false)}
      favorites={favorites} onToggleFavorite={onToggleFavorite} panelVisible={panelVisible} onTogglePanel={onTogglePanel}
    />
    </>
  );
};
