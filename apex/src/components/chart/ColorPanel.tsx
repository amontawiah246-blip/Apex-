import React, { useState } from 'react';
import { Plus } from 'lucide-react';

function mix(hex: string, target: number, amount: number): string {
  const channel = (i: number) => {
    const v = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
    return Math.round(v + (target - v) * amount)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${channel(0)}${channel(1)}${channel(2)}`.toUpperCase();
}

const GRAYS = [
  '#FFFFFF', '#DBDBDB', '#B8B8B8', '#9C9C9C', '#808080',
  '#636363', '#4A4A4A', '#2E2E2E', '#0F0F0F', '#000000',
];
const BRIGHT = [
  '#F23645', '#FF9800', '#FFEB3B', '#4CAF50', '#089981',
  '#00BCD4', '#2962FF', '#673AB7', '#9C27B0', '#E91E63',
];
const SHADES: [number, number][] = [
  [255, 0.75],
  [255, 0.52],
  [255, 0.34],
  [255, 0.16],
  [0, 0.24],
  [0, 0.45],
];
const ROWS = [GRAYS, BRIGHT, ...SHADES.map(([target, amount]) => BRIGHT.map((c) => mix(c, target, amount)))];

const CUSTOM_KEY = 'apexchart_custom_colors';

function loadCustomColors(): string[] {
  try {
    const stored = JSON.parse(localStorage.getItem(CUSTOM_KEY) || '[]');
    return Array.isArray(stored) ? stored.filter((c) => typeof c === 'string') : [];
  } catch {
    return [];
  }
}

function hsvToHex(h: number, s: number, v: number): string {
  const channel = (n: number) => {
    const k = (n + h / 60) % 6;
    const value = v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
    return Math.round(value * 255)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${channel(5)}${channel(3)}${channel(1)}`.toUpperCase();
}

function hexToHsv(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const delta = max - Math.min(r, g, b);
  let h = 0;
  if (delta) {
    if (max === r) h = ((g - b) / delta + 6) % 6;
    else if (max === g) h = (b - r) / delta + 2;
    else h = (r - g) / delta + 4;
  }
  return { h: h * 60, s: max ? delta / max : 0, v: max };
}

/** Pointer position inside the element, from 0 to 1 on each axis. */
function ratioAt(e: React.PointerEvent<HTMLElement>) {
  const box = e.currentTarget.getBoundingClientRect();
  return {
    x: Math.max(0, Math.min(1, (e.clientX - box.left) / box.width)),
    y: Math.max(0, Math.min(1, (e.clientY - box.top) / box.height)),
  };
}

/** Saturation and brightness square, hue bar and hex field. */
const CustomColorPicker: React.FC<{ initial: string; onAdd: (hex: string) => void }> = ({
  initial,
  onAdd,
}) => {
  const [hsv, setHsv] = useState(() => hexToHsv(initial));
  const [typed, setTyped] = useState<string | null>(null);
  const color = hsvToHex(hsv.h, hsv.s, hsv.v);

  const drag = (apply: (at: { x: number; y: number }) => void) => ({
    onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      setTyped(null);
      apply(ratioAt(e));
    },
    onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) apply(ratioAt(e));
    },
  });

  return (
    <div>
      <div className="flex items-center gap-2">
        <span className="h-7 w-7 shrink-0 rounded border border-black/10" style={{ backgroundColor: color }} />
        <input
          aria-label="Hex colour"
          value={typed ?? color.toLowerCase()}
          spellCheck={false}
          onChange={(e) => {
            setTyped(e.target.value);
            const value = e.target.value.trim().replace(/^#?/, '#');
            if (/^#[0-9a-f]{6}$/i.test(value)) setHsv(hexToHsv(value));
          }}
          className="min-w-0 flex-1 rounded border border-line bg-transparent px-2 py-1 text-[16px] outline-none"
        />
        <button
          type="button"
          onClick={() => onAdd(color)}
          className="rounded-md bg-accent px-3 py-1.5 text-[13px] font-medium text-white"
        >
          Add
        </button>
      </div>
      <div className="mt-3 flex gap-2">
        <div
          aria-label="Saturation and brightness"
          className="relative h-40 flex-1 touch-none rounded-sm"
          style={{
            background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, ${hsvToHex(hsv.h, 1, 1)})`,
          }}
          {...drag(({ x, y }) => setHsv((c) => ({ ...c, s: x, v: 1 - y })))}
        >
          <span
            className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow ring-1 ring-black/50"
            style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%` }}
          />
        </div>
        <div
          aria-label="Hue"
          className="relative h-40 w-5 touch-none rounded-sm"
          style={{ background: 'linear-gradient(to bottom, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)' }}
          {...drag(({ y }) => setHsv((c) => ({ ...c, h: Math.min(359.9, y * 360) })))}
        >
          <span
            className="pointer-events-none absolute -left-0.5 -right-0.5 h-1.5 -translate-y-1/2 rounded-sm border border-white shadow ring-1 ring-black/50"
            style={{ top: `${(hsv.h / 360) * 100}%` }}
          />
        </div>
      </div>
    </div>
  );
};

/** Splits #RGB / #RRGGBB / #RRGGBBAA into an opaque colour and an opacity from 0 to 1. */
export function splitColor(color: string): { hex: string; alpha: number } {
  const value = color.trim();
  if (/^#[0-9a-f]{8}$/i.test(value)) {
    return { hex: value.slice(0, 7).toUpperCase(), alpha: parseInt(value.slice(7), 16) / 255 };
  }
  if (/^#[0-9a-f]{6}$/i.test(value)) return { hex: value.toUpperCase(), alpha: 1 };
  if (/^#[0-9a-f]{3}$/i.test(value)) {
    const [, r, g, b] = value.toUpperCase();
    return { hex: `#${r}${r}${g}${g}${b}${b}`, alpha: 1 };
  }
  return { hex: '#2962FF', alpha: 1 };
}

export function joinColor(hex: string, alpha: number): string {
  if (alpha >= 0.995) return hex;
  return `${hex}${Math.round(Math.max(0, alpha) * 255)
    .toString(16)
    .padStart(2, '0')
    .toUpperCase()}`;
}

type LineStyle = 'solid' | 'dashed' | 'dotted';

interface ColorPanelProps {
  hex: string;
  alpha: number;
  onCommit: (hex: string, alpha: number) => void;
  /** Called while the opacity slider moves, before the value is saved. */
  onPreview?: (hex: string, alpha: number) => void;
  showOpacity?: boolean;
  /** Passing a handler adds the "Thickness" row. */
  thickness?: number;
  onThickness?: (width: number) => void;
  /** The thickness choices of the tool. */
  widths?: number[];
  /** Passing a handler adds the "Line style" row. */
  lineStyle?: LineStyle;
  onLineStyle?: (style: LineStyle) => void;
}

const segment = (selected: boolean) =>
  `flex h-8 flex-1 items-center justify-center border-r border-line last:border-r-0 ${
    selected ? 'bg-accent text-white' : ''
  }`;

export const ColorPanel: React.FC<ColorPanelProps> = ({
  hex,
  alpha,
  onCommit,
  onPreview,
  showOpacity = true,
  thickness,
  onThickness,
  widths = [0.5, 1, 2, 3, 4],
  lineStyle,
  onLineStyle,
}) => {
  const [custom, setCustom] = useState(loadCustomColors);
  const [picking, setPicking] = useState(false);
  const [liveAlpha, setLiveAlpha] = useState<number | null>(null);
  const shownAlpha = liveAlpha ?? alpha;
  const percent = Math.round(shownAlpha * 100);

  const swatch = (color: string) => (
    <button
      key={color}
      type="button"
      aria-label={color}
      onClick={() => onCommit(color, alpha)}
      className={`h-[22px] w-[22px] rounded border border-black/10 ${
        color === hex ? 'ring-2 ring-slate-900 ring-offset-1 dark:ring-white dark:ring-offset-[#2C2C2E]' : ''
      }`}
      style={{ backgroundColor: color }}
    />
  );

  const addCustom = (color: string) => {
    const next = [color.toUpperCase(), ...custom.filter((c) => c !== color.toUpperCase())].slice(0, 8);
    setCustom(next);
    try {
      localStorage.setItem(CUSTOM_KEY, JSON.stringify(next));
    } catch {
      /* Storage can be unavailable; the colour still applies. */
    }
    onCommit(color.toUpperCase(), alpha);
    setPicking(false);
  };

  const commitSlider = () => {
    if (liveAlpha === null) return;
    onCommit(hex, liveAlpha);
    setLiveAlpha(null);
  };

  if (picking) {
    return (
      <div className="w-[272px] p-3">
        <CustomColorPicker initial={hex} onAdd={addCustom} />
      </div>
    );
  }

  return (
    <div className="w-[272px] p-3">
      <div className="flex flex-col gap-1.5">
        {ROWS.map((row, i) => (
          <div key={i} className={`flex justify-between ${i === 2 ? 'mt-1.5' : ''}`}>
            {row.map(swatch)}
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-line pt-3">
        {custom.map(swatch)}
        <button
          type="button"
          aria-label="Add a custom colour"
          onClick={() => setPicking(true)}
          className="flex h-[22px] w-[22px] items-center justify-center rounded"
        >
          <Plus className="h-4 w-4" />
        </button>
      </div>
      {showOpacity && (
        <>
          <div className="mt-3 text-[12px] text-ink-2">Opacity</div>
          <div className="mt-1 flex items-center gap-3">
            <input
              type="range"
              min={0}
              max={100}
              value={percent}
              aria-label="Opacity"
              onChange={(e) => {
                const next = Number(e.target.value) / 100;
                setLiveAlpha(next);
                onPreview?.(hex, next);
              }}
              onPointerUp={commitSlider}
              onKeyUp={commitSlider}
              onBlur={commitSlider}
              className="opacity-slider h-2.5 flex-1"
              style={{
                backgroundImage: `linear-gradient(to right, ${hex}00, ${hex}), repeating-conic-gradient(#bbb 0 25%, #fff 0 50%)`,
                backgroundSize: '100% 100%, 8px 8px',
              }}
            />
            <span className="w-11 rounded border border-line py-0.5 text-center text-[12px]">
              {percent}%
            </span>
          </div>
        </>
      )}
      {onThickness && (
        <>
          <div className="mt-3 text-[12px] text-ink-2">Thickness</div>
          <div className="mt-1 flex overflow-hidden rounded-md border border-line">
            {widths.map((width) => (
              <button
                key={width}
                type="button"
                aria-label={`${width}px`}
                onClick={() => onThickness(width)}
                className={segment(thickness === width)}
              >
                <span className="block w-7 bg-current" style={{ height: Math.min(width, 14) }} />
              </button>
            ))}
          </div>
        </>
      )}
      {onLineStyle && (
        <>
          <div className="mt-3 text-[12px] text-ink-2">Line style</div>
          <div className="mt-1 flex overflow-hidden rounded-md border border-line">
            {(['solid', 'dashed', 'dotted'] as const).map((style) => (
              <button
                key={style}
                type="button"
                aria-label={style}
                onClick={() => onLineStyle(style)}
                className={segment(lineStyle === style)}
              >
                <span className="block w-8 border-t-2 border-current" style={{ borderTopStyle: style }} />
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
};
