import React, { useRef } from 'react';
import { GripVertical, X } from 'lucide-react';
import type { DrawingToolType } from '../../types/trading';
import { ToolIcon } from '../icons/ToolIcon';

interface FloatingFavoritesBarProps {
  visible: boolean;
  favoriteTools: DrawingToolType[];
  activeTool: DrawingToolType;
  position: { x: number; y: number };
  /** Lowest the bar may sit from the top (keeps it clear of the drawing toolbar). */
  minTop?: number;
  /** Space kept free below the bar (phones: the symbol/timeframe bar, time axis and nav sit there). */
  bottomReserve?: number;
  onSelectTool: (tool: DrawingToolType) => void;
  onChangePosition: (pos: { x: number; y: number }) => void;
  onClose: () => void;
}

export const FloatingFavoritesBar: React.FC<FloatingFavoritesBarProps> = ({
  visible,
  favoriteTools,
  activeTool,
  position,
  minTop = 4,
  bottomReserve = 4,
  onSelectTool,
  onChangePosition,
  onClose,
}) => {
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const barRef = useRef<HTMLDivElement>(null);

  if (!visible || favoriteTools.length === 0) return null;
  const barWidth = Math.min(8, favoriteTools.length) * 34 + 70;
  const BAR_H = 44; // bar height incl. padding

  return (
    <div
      ref={barRef}
      // Positioned inside the chart area (never over other screens) and kept within it.
      style={{
        left: `max(4px, min(${position.x}px, calc(100% - ${barWidth}px)))`,
        top: `max(${minTop}px, min(${position.y}px, calc(100% - ${bottomReserve + BAR_H}px)))`,
        maxWidth: 'calc(100% - 8px)',
      }}
      data-testid="favorites-bar"
      className="no-scrollbar absolute z-30 flex items-center gap-0.5 overflow-x-auto px-1 py-1 rounded-md bg-elevated border border-line shadow-float select-none touch-none"
    >
      <div
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          dragRef.current = {
            startX: e.clientX,
            startY: e.clientY,
            origX: barRef.current?.offsetLeft ?? position.x,
            origY: barRef.current?.offsetTop ?? position.y,
          };
        }}
        onPointerMove={(e) => {
          if (!dragRef.current) return;
          const area = barRef.current?.parentElement;
          const maxX = (area?.clientWidth ?? window.innerWidth) - (barRef.current?.offsetWidth ?? barWidth) - 4;
          const maxY = (area?.clientHeight ?? window.innerHeight) - bottomReserve - BAR_H;
          const nx = Math.max(4, Math.min(maxX, dragRef.current.origX + (e.clientX - dragRef.current.startX)));
          const ny = Math.max(minTop, Math.min(maxY, dragRef.current.origY + (e.clientY - dragRef.current.startY)));
          onChangePosition({ x: nx, y: ny });
        }}
        onPointerUp={() => {
          dragRef.current = null;
        }}
        title="Drag floating favorites bar"
        className="p-1 cursor-grab active:cursor-grabbing text-ink-3 hover:text-ink"
      >
        <GripVertical className="w-3.5 h-3.5" />
      </div>

      {favoriteTools.slice(0, 8).map((tool) => {
        const active = activeTool === tool;
        return (
          <button
            key={tool}
            type="button"
            title={tool.replace(/_/g, ' ')}
            onClick={() => onSelectTool(active ? 'cursor' : tool)}
            className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${
              active
                ? 'bg-accent text-white'
                : 'text-ink hover:bg-fill'
            }`}
          >
            <ToolIcon tool={tool} className="w-6 h-6" />
          </button>
        );
      })}

      <button
        type="button"
        title="Hide favorites bar"
        onClick={onClose}
        className="p-1 ml-0.5 text-ink-3 hover:text-ink"
      >
        <X className="w-3 h-3" />
      </button>
    </div>
  );
};
