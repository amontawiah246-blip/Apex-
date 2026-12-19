import type { DrawingObject, FibLevelConfig } from '../../types/trading';

/**
 * The levels of the Fibonacci and Gann tools. Each tool has its own set; a drawing stores a copy
 * in `fibLevels` only after the user changes one.
 */

const PALETTE = [
  '#787B86', '#F23645', '#FF9800', '#4CAF50', '#089981', '#00BCD4', '#787B86', '#2962FF', '#9C27B0', '#E91E63',
];

function set(ratios: number[], hidden: number[] = []): FibLevelConfig[] {
  return ratios.map((ratio, i) => ({ ratio, color: PALETTE[i % PALETTE.length], visible: !hidden.includes(ratio) }));
}

export const DEFAULT_FIB_LEVELS: FibLevelConfig[] = [
  { ratio: 0, color: '#787B86', visible: true },
  { ratio: 0.236, color: '#F23645', visible: true },
  { ratio: 0.382, color: '#FF9800', visible: true },
  { ratio: 0.5, color: '#4CAF50', visible: true },
  { ratio: 0.618, color: '#089981', visible: true },
  { ratio: 0.786, color: '#00BCD4', visible: true },
  { ratio: 1, color: '#787B86', visible: true },
  { ratio: 1.618, color: '#2962FF', visible: true },
  { ratio: 2.618, color: '#F23645', visible: false },
  { ratio: 3.618, color: '#9C27B0', visible: false },
  { ratio: 4.236, color: '#E91E63', visible: false },
];

const LEVELS: Partial<Record<DrawingObject['type'], FibLevelConfig[]>> = {
  fib_retracement: DEFAULT_FIB_LEVELS,
  fib_extension: set([0, 0.236, 0.382, 0.5, 0.618, 1, 1.272, 1.618, 2.618], [0.236]),
  fib_channel: set([0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618, 2.618], [0.236, 0.786, 2.618]),
  fib_time_zone: set([0, 1, 2, 3, 5, 8, 13, 21, 34, 55]),
  trend_fib_time: set([0, 0.382, 0.618, 1, 1.382, 1.618, 2, 2.618], [1.382]),
  speed_fan: set([0.25, 0.382, 0.5, 0.618, 0.75, 1]),
  speed_arcs: set([0.236, 0.382, 0.5, 0.618, 0.786, 1], [0.236, 0.786]),
  fib_circles: set([0.236, 0.382, 0.5, 0.618, 1, 1.618, 2.618], [2.618]),
  fib_wedge: set([0.236, 0.382, 0.5, 0.618, 0.786, 1]),
  pitchfan: set([0, 0.25, 0.382, 0.5, 0.618, 0.75, 1]),
  gann_box: set([0, 0.25, 0.382, 0.5, 0.618, 0.75, 1]),
  gann_square: set([0, 0.25, 0.5, 0.75, 1]),
  gann_square_fixed: set([0, 0.2, 0.4, 0.6, 0.8, 1]),
  gann_fan: set([0.125, 0.25, 0.333, 0.5, 1, 2, 3, 4, 8]),
};

export const usesLevels = (type: DrawingObject['type']) => type in LEVELS;

export function defaultLevels(type: DrawingObject['type']): FibLevelConfig[] {
  return LEVELS[type] ?? DEFAULT_FIB_LEVELS;
}

/** The drawing's own levels, or the factory ones of its tool. */
export function levelsFor(d: DrawingObject): FibLevelConfig[] {
  return d.fibLevels && d.fibLevels.length > 0 ? d.fibLevels : defaultLevels(d.type);
}

export function visibleLevels(d: DrawingObject): FibLevelConfig[] {
  return levelsFor(d)
    .filter((l) => l.visible && Number.isFinite(l.ratio))
    .sort((a, b) => a.ratio - b.ratio);
}

/** Gann angles are read as "price units x time units". */
export function gannAngleName(ratio: number): string {
  if (ratio <= 0) return '0';
  return ratio >= 1 ? `${Number(ratio.toFixed(2))}x1` : `1x${Number((1 / ratio).toFixed(1))}`;
}
