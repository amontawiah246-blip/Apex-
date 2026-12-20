import type { DrawingObject, DrawingStyle } from '../../types/trading';

type Type = DrawingObject['type'];

export const POSITION_PROFIT_COLOR = '#1D4ED826';
export const POSITION_STOP_COLOR = '#E11D4824';
export const UP_COLOR = '#089981';
export const DOWN_COLOR = '#F23645';

const BASE: DrawingStyle = { color: '#2962FF', lineWidth: 1, lineStyle: 'solid', fillOpacity: 0.2 };

/** Shapes and areas are tinted this colour inside and outlined in it. */
const tinted = (color: string, fillOpacity = 0.2): Partial<DrawingStyle> => ({ color, fillOpacity });
const thin = (color: string, fillOpacity = 0.08): Partial<DrawingStyle> => ({ color, lineWidth: 1, fillOpacity });
/** A filled label box with white writing. */
const label = (color: string): Partial<DrawingStyle> => ({ color, textColor: '#FFFFFF', fontSize: 12 });
const updown = (color: string, lineWidth = 1): Partial<DrawingStyle> => ({
  color, lineWidth, upColor: UP_COLOR, downColor: DOWN_COLOR,
});

/** Each tool starts with its own look, so drawings can be told apart at a glance. */
const LOOKS: Partial<Record<Type, Partial<DrawingStyle>>> = {
  // Lines
  info_line: { color: '#00897B', lineWidth: 2 },
  trend_angle: { color: '#7E57C2', lineWidth: 2 },
  hray: { color: '#2962FF', lineWidth: 2 },
  vline: { color: '#5D606B', lineWidth: 1 },
  cross_line: { color: '#5D606B', lineWidth: 1, lineStyle: 'dashed' },
  // Channels and pitchforks
  channel: tinted('#2962FF', 0.14),
  regression_trend: { ...thin('#2962FF', 0.12), lineWidth: 1 },
  flat_top_bottom: tinted('#FF9800', 0.14),
  disjoint_channel: tinted('#4CAF50', 0.14),
  pitchfork: thin('#F23645'),
  schiff_pitchfork: thin('#FF9800'),
  mod_schiff_pitchfork: thin('#9C27B0'),
  inside_pitchfork: thin('#089981'),
  // Fibonacci and Gann: the colour is the dashed guide, the levels have their own
  fib_retracement: thin('#787B86', 0.1),
  fib_extension: thin('#787B86', 0.1),
  fib_channel: thin('#787B86', 0.1),
  fib_time_zone: thin('#787B86', 0.05),
  trend_fib_time: thin('#787B86', 0.06),
  speed_fan: thin('#787B86', 0.06),
  speed_arcs: thin('#787B86', 0.05),
  fib_circles: thin('#787B86', 0.04),
  fib_spiral: { color: '#00897B', lineWidth: 1 },
  fib_wedge: thin('#787B86', 0.06),
  pitchfan: thin('#787B86', 0.06),
  gann_box: thin('#787B86', 0.06),
  gann_square: thin('#FF9800', 0.06),
  gann_square_fixed: thin('#9C27B0', 0.06),
  gann_fan: thin('#787B86', 0.05),
  // Patterns and cycles
  xabcd: { ...tinted('#2962FF', 0.14), textColor: '#2962FF' },
  cypher: { ...tinted('#E91E63', 0.14), textColor: '#E91E63' },
  abcd: { color: '#089981', textColor: '#089981' },
  triangle_pattern: { ...tinted('#673AB7', 0.14), textColor: '#673AB7' },
  three_drives: { color: '#9C27B0', textColor: '#9C27B0' },
  head_shoulders: { ...tinted('#089981', 0.14), textColor: '#089981' },
  elliott_impulse: { color: '#3D85C6', textColor: '#3D85C6' },
  elliott_correction: { color: '#FF9800', textColor: '#FF9800' },
  elliott_triangle: { color: '#00897B', textColor: '#00897B' },
  elliott_double: { color: '#7E57C2', textColor: '#7E57C2' },
  elliott_triple: { color: '#E91E63', textColor: '#E91E63' },
  cyclic_lines: { color: '#00897B', lineWidth: 1 },
  time_cycles: tinted('#00897B', 0.1),
  sine_line: { color: '#00ACC1', lineWidth: 2 },
  // Forecasting, measuring, volume
  forecast: { color: '#2962FF', textColor: '#FFFFFF' },
  projection: { ...tinted('#7E57C2', 0.16), textColor: '#7E57C2' },
  sector: { ...tinted('#FF9800', 0.18), textColor: '#FF9800' },
  price_range: { ...thin('#2962FF', 0.16), textColor: '#FFFFFF' },
  date_range: { ...thin('#7E57C2', 0.16), textColor: '#FFFFFF' },
  price_date_range: { ...thin('#00897B', 0.16), textColor: '#FFFFFF' },
  bars_pattern: updown('#787B86'),
  ghost_feed: updown('#787B86'),
  anchored_vwap: { color: '#1E88E5', lineWidth: 2 },
  fixed_vp: updown('#FF9800'),
  anchored_vp: updown('#FF9800'),
  // Brushes and shapes
  brush: { color: '#00BCD4', lineWidth: 2 },
  highlighter: { color: '#F59E0B', lineWidth: 16 },
  rect: tinted('#2563EB', 0.12),
  rotated_rect: tinted('#4CAF50'),
  circle: tinted('#FF9800'),
  ellipse: tinted('#F23645', 0.16),
  triangle: tinted('#089981'),
  arc: tinted('#E91E63'),
  curve: { color: '#00BCD4' },
  double_curve: { color: '#FF9800' },
  path: { color: '#2962FF' },
  polyline: tinted('#00BCD4', 0.16),
  // Markers and notes
  arrow_marker: { color: '#2962FF', fontSize: 12 },
  arrow_up: { color: UP_COLOR, fontSize: 12 },
  arrow_down: { color: DOWN_COLOR, fontSize: 12 },
  flag: { color: '#2962FF', fontSize: 12 },
  pin: { color: '#E91E63', fontSize: 12 },
  text: { color: '#2962FF', fontSize: 14 },
  anchored_text: { color: '#7E57C2', fontSize: 14 },
  note: label('#F57C00'),
  anchored_note: label('#7E57C2'),
  comment: label('#2962FF'),
  signpost: label('#00897B'),
  price_label: label('#2962FF'),
  callout: { color: '#2962FF', textColor: '#2962FF', fontSize: 12 },
  price_note: { color: '#089981', textColor: '#089981', fontSize: 12 },
  table: { color: '#787B86', lineWidth: 1, fontSize: 11, fillColor: '#2962FF', fillOpacity: 0.1 },
  emoji: { fontSize: 22 },
};

/** The factory look of each tool; "Reset settings" and "Apply default template" go back to this. */
export function getFactoryStyle(type: Type): DrawingStyle {
  if (type === 'long_position' || type === 'short_position') {
    return { color: '#787B86', lineWidth: 1, lineStyle: 'solid' };
  }
  return { ...BASE, ...LOOKS[type] };
}

/**
 * Like TradingView, a tool remembers what it was last set to. Change the colour of a trendline once
 * and the next trendline starts with that colour; the settings only go back when the user resets them.
 */
interface RememberedLook { style: DrawingStyle; extendLeft?: boolean; extendRight?: boolean; fibLevels?: DrawingObject['fibLevels']; riskPercent?: number; riskAccountSize?: number }
const LOOKS_KEY = 'apexchart_drawing_looks_v1';
let remembered: Partial<Record<Type, RememberedLook>> | null = null;

function load(): Partial<Record<Type, RememberedLook>> {
  if (remembered) return remembered;
  try { remembered = JSON.parse(localStorage.getItem(LOOKS_KEY) || '{}') || {}; } catch { remembered = {}; }
  return remembered!;
}

export function rememberLook(d: DrawingObject): void {
  const all = load();
  const { text: _t, ...style } = d.style as DrawingStyle & { text?: string };
  all[d.type] = {
    style: style as DrawingStyle, extendLeft: d.extendLeft, extendRight: d.extendRight, fibLevels: d.fibLevels,
    riskPercent: d.riskPercent, riskAccountSize: d.riskAccountSize,
  };
  try { localStorage.setItem(LOOKS_KEY, JSON.stringify(all)); } catch { /* storage full or blocked: stays for this visit */ }
}

/** The look a NEW drawing of this tool starts with: the remembered one, else the factory one. */
export function getDefaultStyle(type: Type): DrawingStyle {
  return { ...getFactoryStyle(type), ...load()[type]?.style };
}

/** Everything else that is remembered besides the style, to be spread into a new drawing. */
export function getDefaultExtras(type: Type): Partial<DrawingObject> {
  const r = load()[type];
  if (!r) return {};
  const out: Partial<DrawingObject> = {};
  if (r.extendLeft !== undefined) out.extendLeft = r.extendLeft;
  if (r.extendRight !== undefined) out.extendRight = r.extendRight;
  if (r.fibLevels) out.fibLevels = r.fibLevels;
  if (r.riskPercent !== undefined) out.riskPercent = r.riskPercent;
  if (r.riskAccountSize !== undefined) out.riskAccountSize = r.riskAccountSize;
  return out;
}
