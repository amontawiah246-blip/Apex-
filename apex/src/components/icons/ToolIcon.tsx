import React from 'react';
import type { DrawingToolType } from '../../types/trading';

/*
 * ApexChart's own drawing-tool glyphs on a 28x28 grid.
 * `d` is stroked, `f` is filled, `n` are anchor nodes, `x` is a dashed guide, `t` is a letter.
 */
interface Glyph {
  d?: string;
  x?: string;
  f?: string;
  n?: [number, number][];
  t?: [string, number, number];
}

const GLYPHS: Partial<Record<DrawingToolType, Glyph>> = {
  trendline: { d: 'M7 21L21 7', n: [[5, 23], [23, 5]] },
  ray: { d: 'M7 21L25 3', n: [[5, 23], [14, 14]] },
  info_line: { d: 'M6 18L18 6M18 17h7v7h-7zM21.5 20v2', n: [[4.5, 19.5], [19.5, 4.5]] },
  extended: { d: 'M3 25L25 3', n: [[10, 18], [18, 10]] },
  trend_angle: { d: 'M7 21L21 7M7.5 22H25', x: 'M16 22a10 10 0 0 0-3-7', n: [[5, 22], [23, 5]] },
  hline: { d: 'M3 14h8.5M16.5 14H25', n: [[14, 14]] },
  hray: { d: 'M8.5 14H25', n: [[6, 14]] },
  vline: { d: 'M14 3v8.5M14 16.5V25', n: [[14, 14]] },
  cross_line: { d: 'M3 14h8.5M16.5 14H25M14 3v8.5M14 16.5V25', n: [[14, 14]] },
  channel: { d: 'M7 17L17 7M12 24L24 12', n: [[5, 19], [19, 5], [10, 25.5]] },
  regression_trend: { d: 'M4 18L20 4M8 24L24 10', x: 'M6 21L22 7', n: [[6, 21], [22, 7]] },
  flat_top_bottom: { d: 'M6 7h16M7 21l14-6', n: [[4, 7], [24, 7], [5, 22], [23, 14]] },
  disjoint_channel: { d: 'M7 12l14-6M7 17l14 6', n: [[5, 13], [23, 5], [5, 16], [23, 24]] },
  pitchfork: { d: 'M7 21L23 5M10 12l7-7M17 19l7-7M10 12l7 7', n: [[5, 23], [10, 12], [17, 19]] },
  schiff_pitchfork: { d: 'M7 17L23 6M10 11l7-7M18 20l7-7M10 11l8 9', n: [[5, 19], [10, 11], [18, 20]] },
  mod_schiff_pitchfork: { d: 'M9 17L24 8M10 10l8-6M18 21l7-6M10 10l8 11', n: [[7, 19], [10, 10], [18, 21]] },
  inside_pitchfork: { d: 'M12 18L24 6M8 10l8-6M19 22l6-6M8 10l11 12', n: [[8, 10], [19, 22], [12, 18]] },

  fib_retracement: { d: 'M4 6h16M4 11.5h20M4 17h20M8 22.5h16', n: [[22.5, 6], [5.5, 22.5]] },
  fib_extension: { d: 'M4 17h20M4 22.5h20M6 11l7-6 4 5', n: [[5, 12], [13.5, 4.5], [18, 11]] },
  fib_channel: { d: 'M4 16L18 4M7 20L22 7M11 24L25 12', n: [[4, 16], [18, 4]] },
  fib_time_zone: { d: 'M5 4v20M9 4v20M15 4v20M24 4v20', n: [[5, 14], [9, 14]] },
  speed_fan: { d: 'M7 22L24 5M7.5 23H25M6 20L11 4M7 21L25 14', n: [[5, 23]] },
  trend_fib_time: { d: 'M14 4v20M19 4v20M25 4v20M4 19l6-9', n: [[4, 20], [10, 9]] },
  fib_circles: { d: 'M14 14m-4 0a4 4 0 1 0 8 0a4 4 0 1 0-8 0M14 14m-10 0a10 10 0 1 0 20 0a10 10 0 1 0-20 0', n: [[14, 14]] },
  fib_spiral: { d: 'M14 14a2 2 0 0 1 3 1.5c0 2.5-3.500 4-5.500 2.500C8.500 16 9 10.500 13 9c5-1.800 10 2 9.500 7C22 22 16 25.500 10 23.500', n: [[14, 14]] },
  speed_arcs: { d: 'M5 23a5 5 0 0 1 5-5M4 14a10 10 0 0 1 15 9M5 7a17 17 0 0 1 20 16', n: [[5, 23]] },
  fib_wedge: { d: 'M7 22L24 9M7 22L12 4M9.500 14.500a8 8 0 0 1 8 .500M11 8.500a14 14 0 0 1 10 3', n: [[6, 23]] },
  pitchfan: { d: 'M6 22L24 4M6 22L25 13M6 22L15 3M12 8l8 8', n: [[5, 23], [12, 8], [20, 16]] },
  gann_box: { d: 'M5 5h18v18H5zM11 5v18M17 5v18M5 11h18M5 17h18' },
  gann_square_fixed: { d: 'M5 5h18v18H5zM5 23L23 5M5 5l18 18', n: [[5, 23]] },
  gann_square: { d: 'M5 5h18v18H5zM5 23L23 5M5 23a18 18 0 0 1 18-18' },
  gann_fan: { d: 'M5 23L23 5M5 23L25 14M5 23L14 3M5 23L25 20M5 23L8 3', n: [[5, 23]] },

  xabcd: { d: 'M4 20L9 7l5 11 5-11 5 13M4 20h10l10 0', n: [[4, 20], [9, 7], [14, 18], [19, 7], [24, 20]] },
  cypher: { d: 'M4 22L9 12l5 7 6-15 4 18M4 22l10-3 10 3', n: [[4, 22], [9, 12], [14, 19], [20, 4], [24, 22]] },
  head_shoulders: { d: 'M3 23l4-9 3.500 5L14 5l3.500 14 3.500-5 4 9', n: [[7, 14], [14, 5], [21, 14]] },
  abcd: { d: 'M5 21l5-14 8 14 5-15', n: [[5, 21], [10, 7], [18, 21], [23, 6]] },
  triangle_pattern: { d: 'M5 5v18l18-9zM5 23l4-15 5 11 4-8', n: [[5, 5], [5, 23], [23, 14]] },
  three_drives: { d: 'M3 23l4-8 3 4 4-9 3 4 5-10 3 5', n: [[7, 15], [14, 10], [22, 4]] },
  elliott_impulse: { d: 'M4 23l4-8 4 4 5-12 3 5 4-8', t: ['5', 8, 10] },
  elliott_correction: { d: 'M5 6l5 14 6-7 7 11', t: ['C', 20, 10] },
  elliott_triangle: { d: 'M4 6l6 16 5-12 4 8 5-4', t: ['E', 21, 8] },
  elliott_double: { d: 'M4 21l6-12 6 8 7-12', t: ['Y', 20, 22] },
  elliott_triple: { d: 'M3 20l4-9 4 5 4-9 4 5 5-9', t: ['Z', 20, 24] },
  cyclic_lines: { d: 'M6 4v20M14 4v20M22 4v20', n: [[6, 20], [14, 20]] },
  time_cycles: { d: 'M3 21a5.500 8 0 0 1 11 0a5.500 8 0 0 1 11 0M3 21h22' },
  sine_line: { d: 'M3 14c3-12 8-12 11 0s8 12 11 0', n: [[3, 14], [14, 14]] },

  long_position: { d: 'M7 4h18v10H7zM7 14h18v7H7M10 11l5-4 3 2 4-3', n: [[5, 14]], x: 'M7 24h18' },
  short_position: { d: 'M7 24h18V14H7zM7 14h18V7H7M10 17l5 4 3-2 4 3', n: [[5, 14]], x: 'M7 4h18' },
  forecast: { d: 'M7 20c3-10 9-13 15-13M18 4l5 3-4 4', n: [[5, 22]], x: 'M7 22h18' },
  bars_pattern: { d: 'M7 8v14M4 11h3M7 18h3M15 4v14M12 8h3M15 14h3M22 9v14M19 13h3M22 19h3' },
  ghost_feed: { d: 'M6 9h4v9H6zM8 5v4M8 18v4', x: 'M18 7h4v9h-4zM20 3v4M20 16v4M11 14l6-3' },
  projection: { d: 'M6 22L22 6M6 22h19', x: 'M25 22A19 19 0 0 0 19.500 8.500', n: [[6, 22], [22, 6]] },
  sector: { d: 'M7 21L9 5a17 17 0 0 1 15 13z', n: [[6, 22], [9, 5], [24, 18]] },
  anchored_vwap: { d: 'M7 19c5-10 8 3 12-4 2-4 3-6 6-7M5 22V6', n: [[5, 23.500]] },
  fixed_vp: { d: 'M5 3v22M5 6h9v4H5M5 10h14v4H5M5 14h11v4H5M23 9v16', n: [[23, 6.500]] },
  anchored_vp: { d: 'M5 6h9v4H5M5 10h16v4H5M5 14h12v4H5M5 18h7v4H5M5 3v22' },
  price_range: { d: 'M5 5h18M5 23h18M14 20V9M10.500 12L14 8.500l3.500 3.500' },
  date_range: { d: 'M5 5v18M23 5v18M8 14h12M16.500 10.500L20 14l-3.500 3.500' },
  price_date_range: { d: 'M4 4v20h20M8 19h13M18 16l3 3-3 3M8 19V7M5 10l3-3 3 3', x: 'M8 7h13v12' },

  brush: { d: 'M4 24c5 0 4-5 8-6s4 2 8-2M13 15l9-11 3 3-10 10z' },
  highlighter: { d: 'M10 15l9-11 5 5-11 9zM10 15l-2 5 5-2M4 24h13' },
  arrow_marker: { f: 'M5 23l5-12 2.500 3L21 4l3 3-10 8.500 3 2.500z' },
  arrow: { d: 'M7.500 20.500L22 6M13 6h9v9', n: [[5.500, 22.500]] },
  arrow_up: { d: 'M14 4l9 11h-5v9h-8v-9H5z' },
  arrow_down: { d: 'M14 24l9-11h-5V4h-8v9H5z' },
  rect: { d: 'M8 6h12M22 8v12M20 22H8M6 20V8', n: [[6, 6], [22, 6], [22, 22], [6, 22]] },
  rotated_rect: { d: 'M7 13l7-7M17 6l6 6M22 15l-7 7M12 22l-6-6', n: [[15.500, 4.500], [24, 13.500], [13.500, 23.500], [4.500, 14.500]] },
  path: { d: 'M6 21l5-9 6 6 7-12M18 5.500l6.500-.500 0 6.500', n: [[5, 22.500]] },
  circle: { d: 'M14 14m-10 0a10 10 0 1 0 20 0a10 10 0 1 0-20 0', n: [[14, 14], [24, 14]] },
  ellipse: { d: 'M14 14m-11 0a11 7 0 1 0 22 0a11 7 0 1 0-22 0', n: [[3, 14], [25, 14]] },
  polyline: { d: 'M7 20l-1-9 8-6 9 7-4 10z', n: [[7, 21], [5.500, 10], [14, 5], [23, 12], [19, 22]] },
  triangle: { d: 'M14 6L6 21h16z', n: [[14, 5], [5, 22], [23, 22]] },
  arc: { d: 'M5 21a10 12 0 0 1 18 0M7 22h14', n: [[5, 22], [23, 22], [14, 10.500]] },
  curve: { d: 'M6 20C10 4 18 24 22 8', n: [[5.500, 22], [22.500, 6]] },
  double_curve: { d: 'M5 21c1-9 6-10 9-7s8 2 9-7', n: [[5, 23], [14, 14], [23, 5]] },

  text: { d: 'M6 9V6h16v3M14 6v17M10.500 23h7' },
  anchored_text: { d: 'M7 8V5h14v3M14 5v12M11 17h6M14 17v4', n: [[14, 23.500]] },
  note: { d: 'M5 5h18v12l-6 6H5zM17 23v-6h6M9 10h10M9 14h6' },
  anchored_note: { d: 'M6 4h16v14H6zM10 9h8M10 13h5M14 18v3', n: [[14, 23.500]] },
  price_note: { d: 'M10 5h15v10H10zM13 10h9M12 15l-5 6', n: [[5.500, 22.500]] },
  pin: { d: 'M14 25s-7-8-7-13.500a7 7 0 0 1 14 0C21 17 14 25 14 25z', n: [[14, 11.500]] },
  table: { d: 'M4 6h20v16H4zM4 11.500h20M4 17h20M11 6v16M18 6v16' },
  callout: { d: 'M9 5h16v11H13l-6 6 2-6zM13 10.500h8', n: [[5.500, 23]] },
  comment: { d: 'M5 5h18v14H11l-4 4', n: [[5.500, 23.500]] },
  price_label: { d: 'M10 6h15v12H10l-4-6zM13 12h9', n: [[4.500, 21]] },
  signpost: { d: 'M7 5h14l4 4-4 4H7zM14 13v8', n: [[14, 23.500]] },
  flag: { d: 'M7 25V4M7 5h15l-4 5 4 5H7' },
  emoji: { d: 'M14 14m-10 0a10 10 0 1 0 20 0a10 10 0 1 0-20 0M9.500 17c2.500 3 6.500 3 9 0', f: 'M10.500 10.500h2v2.500h-2zM15.500 10.500h2v2.500h-2z' },

  ruler: { d: 'M4 19L19 4l5 5L9 24zM8 15l3 3M11.500 11.500l2 2M15 8l3 3' },
  eraser: { d: 'M5 18L16 6l7 7-9 9h-4zM10 12l7 7M14 22h10' },
  zoom_in: { d: 'M12 12m-7 0a7 7 0 1 0 14 0a7 7 0 1 0-14 0M17 17l7 7M9 12h6M12 9v6' },
};

interface ToolIconProps {
  tool: DrawingToolType;
  className?: string;
}

export const ToolIcon: React.FC<ToolIconProps> = ({ tool, className = 'w-7 h-7' }) => {
  const g = GLYPHS[tool] || { n: [[14, 14]] as [number, number][] };
  return (
    <svg
      viewBox="0 0 28 28"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {g.d && <path d={g.d} />}
      {g.x && <path d={g.x} strokeDasharray="2 3" />}
      {g.f && <path d={g.f} fill="currentColor" stroke="none" />}
      {g.n?.map(([cx, cy], i) => (
        <circle key={i} cx={cx} cy={cy} r={1.9} />
      ))}
      {g.t && (
        <text x={g.t[1]} y={g.t[2]} fontSize={9} fontWeight={700} textAnchor="middle" fill="currentColor" stroke="none">
          {g.t[0]}
        </text>
      )}
    </svg>
  );
};
