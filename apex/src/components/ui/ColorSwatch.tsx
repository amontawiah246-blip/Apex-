import React, { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ColorPanel, joinColor, splitColor } from '../chart/ColorPanel';

type LineStyle = 'solid' | 'dashed' | 'dotted';

interface ColorSwatchProps {
  label: string;
  /** #RRGGBB or #RRGGBBAA. */
  value: string;
  onChange: (value: string) => void;
  showOpacity?: boolean;
  disabled?: boolean;
  thickness?: number;
  onThickness?: (width: number) => void;
  widths?: number[];
  lineStyle?: LineStyle;
  onLineStyle?: (style: LineStyle) => void;
}

const CHECKS = 'repeating-conic-gradient(#bbb 0 25%, #fff 0 50%)';

/** A colour square that opens the colour panel next to itself. */
export const ColorSwatch: React.FC<ColorSwatchProps> = ({
  label,
  value,
  onChange,
  showOpacity = true,
  disabled,
  thickness,
  onThickness,
  widths,
  lineStyle,
  onLineStyle,
}) => {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const { hex, alpha } = splitColor(value);
  const showsLine = !!onLineStyle || !!onThickness;

  // Below the button when it fits, otherwise above, always inside the screen.
  useLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return;
    }
    const place = () => {
      const button = buttonRef.current?.getBoundingClientRect();
      const panel = panelRef.current;
      if (!button || !panel) return;
      const width = panel.offsetWidth;
      const height = Math.min(panel.scrollHeight, window.innerHeight - 16);
      const left = Math.max(8, Math.min(window.innerWidth - width - 8, button.left));
      let top = button.bottom + 6;
      if (top + height > window.innerHeight - 8) top = button.top - height - 6;
      top = Math.max(8, Math.min(window.innerHeight - height - 8, top));
      setPosition((p) => (p && p.left === left && p.top === top ? p : { left, top }));
    };
    place();
    const observer = new ResizeObserver(place);
    if (panelRef.current) observer.observe(panelRef.current);
    window.addEventListener('resize', place);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', place);
    };
  }, [open]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        disabled={disabled}
        onClick={() => setOpen(true)}
        className={`flex h-9 shrink-0 items-center gap-2 rounded-lg border px-[5px] disabled:opacity-35 ${
          open ? 'border-accent' : 'border-line'
        }`}
      >
        <span className="relative h-6 w-6 overflow-hidden rounded" style={{ background: CHECKS, backgroundSize: '8px 8px' }}>
          <span className="absolute inset-0" style={{ backgroundColor: value }} />
        </span>
        {showsLine && (
          <span
            className="mr-1 block w-7 border-t"
            style={{
              borderTopStyle: lineStyle ?? 'solid',
              borderTopWidth: Math.min(thickness ?? 1, 10),
              borderTopColor: 'currentColor',
              opacity: 0.55,
            }}
          />
        )}
      </button>
      {open &&
        createPortal(
          <div
            className="fixed inset-0 z-[110]"
            onClick={(e) => {
              e.stopPropagation();
              if (e.target === e.currentTarget) setOpen(false);
            }}
          >
            <div
              ref={panelRef}
              role="dialog"
              aria-label={label}
              className="fixed max-h-[calc(100dvh-16px)] overflow-y-auto rounded-lg border border-line bg-elevated text-ink shadow-2xl"
              style={position ?? { left: 8, top: 8, visibility: 'hidden' }}
            >
              <ColorPanel
                hex={hex}
                alpha={alpha}
                showOpacity={showOpacity}
                onCommit={(h, a) => onChange(showOpacity ? joinColor(h, a) : h)}
                thickness={thickness}
                onThickness={onThickness}
                widths={widths}
                lineStyle={lineStyle}
                onLineStyle={onLineStyle}
              />
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
