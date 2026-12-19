import type { DrawingObject } from '../../types/trading';
import { ANGLE_LOCK_TOOLS, canStraighten, isPositionTool } from './drawingHandles';
import { usesLevels } from './drawingLevels';

type Type = DrawingObject['type'];

/**
 * What can be changed on each tool. The floating toolbar and the settings window are both built
 * from this, so a tool only offers the controls that mean something for it.
 */
export interface ToolSpec {
  /** Name of the main colour, or null when the tool has no colour of its own. */
  line: string | null;
  /** Line thickness choices; empty when thickness means nothing for the tool. */
  widths: number[];
  lineStyle: boolean;
  /** Background colour and on/off switch. */
  fill: boolean;
  /**
   * 'shape'  – a label written on a line or box, with alignment
   * 'note'   – the tool is itself a piece of text
   * 'label'  – only the colour of the labels the tool draws
   */
  text: 'shape' | 'note' | 'label' | null;
  /** Which style colour the words are written in. */
  textKey: 'color' | 'textColor';
  straighten: boolean;
  extend: boolean;
  levels: boolean;
  /** Long / short position profit and stop zones. */
  zones: boolean;
  /** Separate colours for rising and falling candles or volume. */
  upDown: boolean;
  /** Flip and mirror switches. */
  mirror: boolean;
  emoji: boolean;
  table: boolean;
}

const LINE_WIDTHS = [0.5, 1, 2, 3, 4];

const BASE: ToolSpec = {
  line: 'Line', widths: LINE_WIDTHS, lineStyle: true, fill: false, text: null, textKey: 'textColor',
  straighten: false, extend: false, levels: false, zones: false, upDown: false, mirror: false,
  emoji: false, table: false,
};

const NO_STROKE: Partial<ToolSpec> = { widths: [], lineStyle: false };

const EXTENDABLE: Type[] = [
  'rect', 'trendline', 'info_line', 'trend_angle', 'arrow', 'channel', 'flat_top_bottom',
  'disjoint_channel', 'regression_trend', 'fib_retracement', 'fib_extension',
];
const FILLED_LINES: Type[] = [
  'channel', 'flat_top_bottom', 'disjoint_channel', 'regression_trend', 'pitchfork',
  'schiff_pitchfork', 'mod_schiff_pitchfork', 'inside_pitchfork',
];
const SHAPES: Type[] = ['rect', 'rotated_rect', 'circle', 'ellipse', 'triangle', 'arc'];
const FILLED_PATTERNS: Type[] = ['xabcd', 'cypher', 'triangle_pattern', 'head_shoulders'];
const PATTERNS: Type[] = [
  'abcd', 'three_drives', 'elliott_impulse', 'elliott_correction', 'elliott_triangle',
  'elliott_double', 'elliott_triple',
];
const RANGES: Type[] = ['price_range', 'date_range', 'price_date_range'];

function overrides(type: Type): Partial<ToolSpec> {
  if (isPositionTool(type)) return { line: null, ...NO_STROKE, text: 'label', zones: true };
  if (ANGLE_LOCK_TOOLS.includes(type) || type === 'hline' || type === 'hray') return { text: 'shape' };
  if (SHAPES.includes(type)) return { line: 'Border', fill: true, text: type === 'rect' ? 'shape' : null };
  if (FILLED_LINES.includes(type)) return { fill: true };
  if (usesLevels(type)) {
    const timeOnly = type === 'fib_time_zone';
    return { line: timeOnly ? null : 'Trend line', levels: true, fill: true };
  }
  if (FILLED_PATTERNS.includes(type)) return { fill: true, text: 'label' };
  if (PATTERNS.includes(type)) return { text: 'label' };
  if (RANGES.includes(type)) return { fill: true, text: 'label' };
  switch (type) {
    case 'time_cycles':
    case 'polyline':
      return { fill: true };
    case 'forecast':
      return { text: 'label' };
    case 'projection':
    case 'sector':
      return { fill: true, text: 'label' };
    case 'bars_pattern':
      return { line: null, widths: [1, 2, 3], lineStyle: false, upDown: true, mirror: true };
    case 'ghost_feed':
      return { line: null, widths: [1, 2, 3], lineStyle: false, upDown: true };
    case 'fixed_vp':
    case 'anchored_vp':
      return { line: 'POC line', upDown: true };
    case 'brush':
      return { line: 'Brush', widths: [1, 2, 4, 8, 12] };
    case 'highlighter':
      return { line: 'Highlighter', widths: [10, 16, 24, 32], lineStyle: false };
    case 'arrow_marker':
    case 'arrow_up':
    case 'arrow_down':
    case 'flag':
    case 'pin':
      return { line: 'Marker', ...NO_STROKE, text: 'note' };
    case 'text':
    case 'anchored_text':
      return { line: null, ...NO_STROKE, text: 'note', textKey: 'color' };
    case 'note':
    case 'anchored_note':
    case 'comment':
    case 'signpost':
    case 'price_label':
      return { line: 'Background', ...NO_STROKE, text: 'note' };
    case 'callout':
    case 'price_note':
      return { line: 'Border', ...NO_STROKE, text: 'note' };
    case 'table':
      return { line: 'Border', widths: [1, 2, 3], lineStyle: false, fill: true, text: 'label', table: true };
    case 'emoji':
      return { line: null, ...NO_STROKE, emoji: true };
    default:
      return {};
  }
}

export function toolSpec(type: Type): ToolSpec {
  return {
    ...BASE,
    ...overrides(type),
    straighten: canStraighten(type),
    extend: EXTENDABLE.includes(type),
  };
}

export const EMOJI_CHOICES = ['🚀', '🎯', '🔥', '⚠️', '✅', '❌', '📈', '📉', '💰', '⭐', '👀', '🛑'];

const NAMES: Partial<Record<Type, string>> = {
  trendline: 'trendline',
  extended: 'extended line',
  hline: 'horizontal line',
  hray: 'horizontal ray',
  vline: 'vertical line',
  rect: 'rectangle',
  rotated_rect: 'rotated rectangle',
  channel: 'parallel channel',
  pitchfork: 'pitchfork',
  mod_schiff_pitchfork: 'modified Schiff pitchfork',
  fib_retracement: 'Fib retracement',
  fib_extension: 'trend-based Fib extension',
  trend_fib_time: 'trend-based Fib time',
  speed_fan: 'Fib speed resistance fan',
  speed_arcs: 'Fib speed resistance arcs',
  xabcd: 'XABCD pattern',
  abcd: 'ABCD pattern',
  sine_line: 'sine line',
  anchored_vwap: 'anchored VWAP',
  fixed_vp: 'fixed range volume profile',
  anchored_vp: 'anchored volume profile',
  price_date_range: 'date and price range',
};

export const toolName = (type: Type) => NAMES[type] ?? type.replace(/_/g, ' ');
