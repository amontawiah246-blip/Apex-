import React, { useRef } from 'react';
import { GripVertical, X } from 'lucide-react';
import type { Timeframe } from '../../types/trading';

/** Canonical order, so the panel always reads shortest to longest whatever order they were starred in. */
const ORDER = ['1s', '1m', '3m', '5m', '15m', '30m', '45m', '1h', '2h', '4h', '6h', '8h', '12h', '1d', '3d', '1w', '1M'];
const rank = (tf: string) => { const i = ORDER.indexOf(tf); return i < 0 ? 999 : i; };

interface FloatingTimeframeBarProps {
  visible: boolean;
  favorites: Timeframe[];
  current: Timeframe;
  position: { x: number; y: number };
  minTop?: number;
  /** Space kept free below the panel (phones: symbol bar, time axis and navigation sit there). */
  bottomReserve?: number;
  onSelect: (tf: Timeframe) => void;
  onChangePosition: (pos: { x: number; y: number }) => void;
  onClose: () => void;
}

/** Movable on-chart panel of the favourite timeframes (same behaviour as the favourite drawing tools bar). */
export const FloatingTimeframeBar: React.FC<FloatingTimeframeBarProps> = ({
  visible, favorites, current, position, minTop = 4, bottomReserve = 4, onSelect, onChangePosition, onClose,
}) => {
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const barRef = useRef<HTMLDivElement>(null);
  if (!visible || favorites.length === 0) return null;

  const list = [...favorites].sort((a, b) => rank(a) - rank(b));
  const BAR_H = 40;
  const barWidth = Math.min(9, list.length) * 38 + 56;

  return (
    <div
      ref={barRef}
      style={{
        left: `max(4px, min(${position.x}px, calc(100% - ${barWidth}px)))`,
        top: `max(${minTop}px, min(${position.y}px, calc(100% - ${bottomReserve + BAR_H}px)))`,
        maxWidth: 'calc(100% - 8px)',
      }}
      data-testid="timeframe-bar"
      className="absolute z-30 flex items-center gap-0.5 rounded-md bg-elevated border border-line shadow-float px-1 py-1 select-none touch-none"
    >
      <div
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          dragRef.current = {
            startX: e.clientX, startY: e.clientY,
            origX: barRef.current?.offsetLeft ?? position.x, origY: barRef.current?.offsetTop ?? position.y,
          };
        }}
        onPointerMove={(e) => {
          if (!dragRef.current) return;
          const area = barRef.current?.parentElement;
          const maxX = (area?.clientWidth ?? window.innerWidth) - (barRef.current?.offsetWidth ?? barWidth) - 4;
          const maxY = (area?.clientHeight ?? window.innerHeight) - bottomReserve - BAR_H;
          onChangePosition({
            x: Math.max(4, Math.min(maxX, dragRef.current.origX + (e.clientX - dragRef.current.startX))),
            y: Math.max(minTop, Math.min(maxY, dragRef.current.origY + (e.clientY - dragRef.current.startY))),
          });
        }}
        onPointerUp={() => { dragRef.current = null; }}
        title="Drag the timeframe panel"
        className="cursor-grab p-1 text-ink-3 hover:text-ink active:cursor-grabbing"
      >
        <GripVertical className="h-3.5 w-3.5" />
      </div>

      <div className="no-scrollbar flex items-center gap-0.5 overflow-x-auto">
        {list.map((tf) => (
          <button
            key={tf}
            type="button"
            aria-pressed={tf === current}
            onClick={() => { if (tf !== current) { navigator.vibrate?.(8); onSelect(tf); } }}
            className={`h-8 min-w-[34px] shrink-0 rounded-full px-2 text-[12px] font-bold tabular-nums transition-colors ${
              tf === current ? 'bg-accent text-white' : 'text-ink hover:bg-fill active:bg-fill'
            }`}
          >
            {tf}
          </button>
        ))}
      </div>

      <button type="button" title="Hide timeframe panel" onClick={onClose} className="ml-0.5 p-1 text-ink-3 hover:text-ink">
        <X className="h-3 w-3" />
      </button>
    </div>
  );
};
