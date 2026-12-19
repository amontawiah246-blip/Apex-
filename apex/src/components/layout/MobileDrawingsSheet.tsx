import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Brush,
  Circle,
  Crosshair,
  Eraser,
  Eye,
  EyeOff,
  Fan,
  Flag,
  Highlighter,
  Lock,
  Magnet,
  MapPin,
  MessageCircle,
  MessageSquare,
  Minus,
  MoveUpRight,
  Pin,
  Ruler,
  Search,
  Shapes,
  Signpost,
  Spline,
  Square,
  Star,
  StickyNote,
  Table,
  Target,
  Trash2,
  TrendingDown,
  TrendingUp,
  Triangle,
  Type,
  Unlock,
  Waypoints,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { DrawingToolType } from '../../types/trading';

type Tile = { id: DrawingToolType; label: string };
type Tab = { id: string; label: string; heading: string; tools: Tile[] };

/** Tool catalogue, grouped like the reference app. Only tools the engine can already draw. */
const TABS: Tab[] = [
  {
    id: 'trend',
    label: 'Trend tools',
    heading: 'Trend tools',
    tools: [
      { id: 'trendline', label: 'Trendline' },
      { id: 'ray', label: 'Ray' },
      { id: 'info_line', label: 'Info line' },
      { id: 'extended', label: 'Extended line' },
      { id: 'trend_angle', label: 'Trend angle' },
      { id: 'hline', label: 'Horizontal line' },
      { id: 'hray', label: 'Horizontal ray' },
      { id: 'vline', label: 'Vertical line' },
      { id: 'cross_line', label: 'Crossline' },
      { id: 'channel', label: 'Parallel channel' },
      { id: 'regression_trend', label: 'Regression trend' },
      { id: 'flat_top_bottom', label: 'Flat top/bottom' },
      { id: 'disjoint_channel', label: 'Disjoint channel' },
      { id: 'pitchfork', label: 'Pitchfork' },
      { id: 'schiff_pitchfork', label: 'Schiff pitchfork' },
      { id: 'mod_schiff_pitchfork', label: 'Modified Schiff' },
      { id: 'inside_pitchfork', label: 'Inside pitchfork' },
    ],
  },
  {
    id: 'fib',
    label: 'Gann and Fibonacci',
    heading: 'Gann and Fibonacci',
    tools: [
      { id: 'fib_retracement', label: 'Fib retracement' },
      { id: 'fib_extension', label: 'Trend-based fib extension' },
      { id: 'fib_channel', label: 'Fib channel' },
      { id: 'fib_time_zone', label: 'Fib time zone' },
      { id: 'speed_fan', label: 'Fib speed resistance fan' },
      { id: 'trend_fib_time', label: 'Trend-based fib time' },
      { id: 'fib_circles', label: 'Fib circles' },
      { id: 'fib_spiral', label: 'Fib spiral' },
      { id: 'speed_arcs', label: 'Fib speed resistance arcs' },
      { id: 'fib_wedge', label: 'Fib wedge' },
      { id: 'pitchfan', label: 'Pitchfan' },
      { id: 'gann_box', label: 'Gann box' },
      { id: 'gann_square_fixed', label: 'Gann fixed square' },
      { id: 'gann_square', label: 'Gann square' },
      { id: 'gann_fan', label: 'Gann fan' },
    ],
  },
  {
    id: 'patterns',
    label: 'Patterns',
    heading: 'Patterns',
    tools: [
      { id: 'xabcd', label: 'XABCD pattern' },
      { id: 'cypher', label: 'Cypher pattern' },
      { id: 'head_shoulders', label: 'Head and shoulders' },
      { id: 'abcd', label: 'ABCD pattern' },
      { id: 'triangle_pattern', label: 'Triangle pattern' },
      { id: 'three_drives', label: 'Three drives pattern' },
      { id: 'elliott_impulse', label: 'Elliott impulse (1·2·3·4·5)' },
      { id: 'elliott_correction', label: 'Elliott correction (A·B·C)' },
      { id: 'elliott_triangle', label: 'Elliott triangle (A·B·C·D·E)' },
      { id: 'elliott_double', label: 'Elliott double combo (W·X·Y)' },
      { id: 'elliott_triple', label: 'Elliott triple combo (W·X·Y·X·Z)' },
      { id: 'cyclic_lines', label: 'Cyclic lines' },
      { id: 'time_cycles', label: 'Time cycles' },
      { id: 'sine_line', label: 'Sine line' },
    ],
  },
  {
    id: 'forecast',
    label: 'Forecasting and measurement',
    heading: 'Forecasting and measurement',
    tools: [
      { id: 'long_position', label: 'Long position' },
      { id: 'short_position', label: 'Short position' },
      { id: 'forecast', label: 'Position forecast' },
      { id: 'projection', label: 'Projection' },
      { id: 'bars_pattern', label: 'Bar pattern' },
      { id: 'ghost_feed', label: 'Ghost feed' },
      { id: 'sector', label: 'Sector' },
      { id: 'anchored_vwap', label: 'Anchored VWAP' },
      { id: 'fixed_vp', label: 'Fixed range volume profile' },
      { id: 'anchored_vp', label: 'Anchored volume profile' },
      { id: 'price_range', label: 'Price range' },
      { id: 'date_range', label: 'Date range' },
      { id: 'price_date_range', label: 'Date and price range' },
    ],
  },
  {
    id: 'shapes',
    label: 'Geometric shapes',
    heading: 'Geometric shapes',
    tools: [
      { id: 'brush', label: 'Brush' },
      { id: 'highlighter', label: 'Highlighter' },
      { id: 'arrow_marker', label: 'Arrow marker' },
      { id: 'arrow', label: 'Arrow' },
      { id: 'arrow_up', label: 'Arrow mark up' },
      { id: 'arrow_down', label: 'Arrow mark down' },
      { id: 'rect', label: 'Rectangle' },
      { id: 'rotated_rect', label: 'Rotated rectangle' },
      { id: 'path', label: 'Path' },
      { id: 'circle', label: 'Circle' },
      { id: 'ellipse', label: 'Ellipse' },
      { id: 'polyline', label: 'Polyline' },
      { id: 'triangle', label: 'Triangle' },
      { id: 'arc', label: 'Arc' },
      { id: 'curve', label: 'Curve' },
      { id: 'double_curve', label: 'Double curve' },
    ],
  },
  {
    id: 'annotation',
    label: 'Annotation',
    heading: 'Annotation',
    tools: [
      { id: 'text', label: 'Text' },
      { id: 'anchored_text', label: 'Anchored text' },
      { id: 'note', label: 'Note' },
      { id: 'anchored_note', label: 'Anchored note' },
      { id: 'price_note', label: 'Price note' },
      { id: 'pin', label: 'Pin' },
      { id: 'table', label: 'Table' },
      { id: 'callout', label: 'Callout' },
      { id: 'comment', label: 'Comment' },
      { id: 'price_label', label: 'Price label' },
      { id: 'signpost', label: 'Signpost' },
      { id: 'flag', label: 'Flag mark' },
      { id: 'emoji', label: 'Emoji stamp' },
    ],
  },
];

const ICONS: Partial<Record<DrawingToolType, React.ComponentType<{ className?: string; strokeWidth?: number }>>> = {
  trendline: TrendingUp,
  ray: MoveUpRight,
  info_line: TrendingUp,
  extended: Minus,
  trend_angle: TrendingUp,
  hline: Minus,
  hray: Minus,
  vline: Minus,
  cross_line: Crosshair,
  channel: Waypoints,
  regression_trend: TrendingDown,
  flat_top_bottom: Waypoints,
  disjoint_channel: Waypoints,
  pitchfork: Fan,
  schiff_pitchfork: Fan,
  mod_schiff_pitchfork: Fan,
  inside_pitchfork: Fan,
  fib_retracement: Activity,
  fib_extension: Activity,
  fib_channel: Waypoints,
  speed_fan: Fan,
  pitchfan: Fan,
  gann_fan: Fan,
  fib_circles: Target,
  fib_spiral: Spline,
  speed_arcs: Spline,
  fib_wedge: Spline,
  xabcd: Activity,
  cypher: Activity,
  abcd: Activity,
  head_shoulders: Activity,
  three_drives: Activity,
  elliott_impulse: Activity,
  elliott_correction: Activity,
  elliott_triangle: Activity,
  elliott_double: Activity,
  elliott_triple: Activity,
  sine_line: Spline,
  time_cycles: Spline,
  triangle_pattern: Triangle,
  long_position: TrendingUp,
  short_position: TrendingDown,
  brush: Brush,
  highlighter: Highlighter,
  arrow: MoveUpRight,
  arrow_marker: MoveUpRight,
  arrow_up: ArrowUp,
  arrow_down: ArrowDown,
  rect: Square,
  rotated_rect: Square,
  circle: Circle,
  ellipse: Circle,
  triangle: Triangle,
  arc: Spline,
  curve: Spline,
  double_curve: Spline,
  path: Waypoints,
  polyline: Waypoints,
  text: Type,
  anchored_text: Type,
  note: StickyNote,
  anchored_note: StickyNote,
  price_note: StickyNote,
  pin: MapPin,
  table: Table,
  callout: MessageSquare,
  comment: MessageCircle,
  price_label: MessageSquare,
  signpost: Signpost,
  flag: Flag,
};

const ALL_TOOLS: (Tile & { tab: string })[] = TABS.flatMap((t) => t.tools.map((x) => ({ ...x, tab: t.id })));

export interface MobileDrawingsSheetProps {
  open: boolean;
  activeTool: DrawingToolType;
  favoriteTools: DrawingToolType[];
  magnetStrength: 'off' | 'weak' | 'strong';
  stayInDrawingMode: boolean;
  drawingsLocked: boolean;
  drawingsHidden: boolean;
  showFavoritesOnChart: boolean;
  onClose: () => void;
  onSelectTool: (tool: DrawingToolType) => void;
  onToggleFavorite: (tool: DrawingToolType) => void;
  onCycleMagnet: () => void;
  onToggleStayInDrawing: () => void;
  onToggleLockAll: () => void;
  onToggleHideAll: () => void;
  onRequestRemoveAll: () => void;
  onToggleShowFavorites: () => void;
  onZoomOut: () => void;
}

const tileBase =
  'relative flex flex-col items-center justify-center gap-2 rounded-2xl px-2 py-3.5 min-h-[88px] text-center ' +
  'transition-all duration-200 active:scale-[0.96] select-none ' +
  'bg-surface shadow-card ring-1 ring-inset ring-transparent';
const tileActive =
  '!bg-accent/12 !ring-accent/70 shadow-[0_0_0_4px_rgba(41,98,255,0.10)] text-accent';

export const MobileDrawingsSheet: React.FC<MobileDrawingsSheetProps> = (p) => {
  const [tab, setTab] = useState<string>('favorites');
  const [query, setQuery] = useState('');
  const tabStripRef = useRef<HTMLDivElement>(null);

  // Reset search each time the sheet opens.
  useEffect(() => {
    if (p.open) setQuery('');
  }, [p.open]);

  const pick = (tool: DrawingToolType) => {
    p.onSelectTool(tool);
    p.onClose();
  };

  const tabs = [
    { id: 'favorites', label: 'Favorites' },
    { id: 'tools', label: 'Tools' },
    ...TABS.map((t) => ({ id: t.id, label: t.label })),
  ];

  const q = query.trim().toLowerCase();
  const searchResults = useMemo(
    () => (q ? ALL_TOOLS.filter((t) => t.label.toLowerCase().includes(q)) : []),
    [q],
  );

  const renderTile = (t: Tile) => {
    const Icon = ICONS[t.id] ?? Shapes;
    const isFav = p.favoriteTools.includes(t.id);
    const active = p.activeTool === t.id;
    return (
      <div key={t.id} className="relative">
        <button
          type="button"
          onClick={() => pick(t.id)}
          className={`${tileBase} w-full ${active ? tileActive : 'text-ink'}`}
        >
          <Icon className="w-[22px] h-[22px]" strokeWidth={1.75} />
          <span className="text-[12px] leading-[1.15] font-medium">{t.label}</span>
        </button>
        <button
          type="button"
          aria-label={isFav ? 'Remove from favorites' : 'Add to favorites'}
          onClick={() => p.onToggleFavorite(t.id)}
          className="absolute top-1 right-1 p-1.5 rounded-full active:scale-90 transition-transform"
        >
          <Star
            className={`w-3.5 h-3.5 ${isFav ? 'text-amber-400' : 'text-ink-2'}`}
            fill={isFav ? 'currentColor' : 'none'}
            strokeWidth={2}
          />
        </button>
      </div>
    );
  };

  const grid = (tools: Tile[]) => (
    <div className="grid grid-cols-3 gap-2.5">{tools.map(renderTile)}</div>
  );

  const actionTile = (opts: {
    key: string;
    label: string;
    icon: React.ReactNode;
    on?: boolean;
    disabled?: boolean;
    danger?: boolean;
    onClick: () => void;
  }) => (
    <button
      key={opts.key}
      type="button"
      disabled={opts.disabled}
      onClick={opts.onClick}
      className={`${tileBase} ${opts.on ? tileActive : ''} ${
        opts.danger ? 'text-[#F23645]' : 'text-ink'
      } ${opts.disabled ? 'opacity-35 pointer-events-none' : ''}`}
    >
      {opts.icon}
      <span className="text-[12px] leading-[1.15] font-medium">{opts.label}</span>
    </button>
  );

  const ic = 'w-[22px] h-[22px]';
  const toolsTab = (
    <div className="grid grid-cols-3 gap-2.5">
      {actionTile({
        key: 'measure',
        label: 'Measure',
        icon: <Ruler className={ic} strokeWidth={1.75} />,
        on: p.activeTool === 'ruler',
        onClick: () => pick('ruler'),
      })}
      {actionTile({
        key: 'eraser',
        label: 'Eraser',
        icon: <Eraser className={ic} strokeWidth={1.75} />,
        on: p.activeTool === 'eraser',
        onClick: () => pick('eraser'),
      })}
      {actionTile({
        key: 'keep',
        label: 'Keep drawing',
        icon: <Pin className={ic} strokeWidth={1.75} />,
        on: p.stayInDrawingMode,
        onClick: p.onToggleStayInDrawing,
      })}
      {actionTile({
        key: 'hide',
        label: p.drawingsHidden ? 'Show drawings' : 'Hide drawings',
        icon: p.drawingsHidden ? (
          <EyeOff className={ic} strokeWidth={1.75} />
        ) : (
          <Eye className={ic} strokeWidth={1.75} />
        ),
        on: p.drawingsHidden,
        onClick: p.onToggleHideAll,
      })}
      {actionTile({
        key: 'lock',
        label: p.drawingsLocked ? 'Unlock all' : 'Lock all drawings',
        icon: p.drawingsLocked ? (
          <Lock className={ic} strokeWidth={1.75} />
        ) : (
          <Unlock className={ic} strokeWidth={1.75} />
        ),
        on: p.drawingsLocked,
        onClick: p.onToggleLockAll,
      })}
      {actionTile({
        key: 'magnet',
        label: p.magnetStrength === 'off' ? 'Magnet off' : p.magnetStrength === 'weak' ? 'Weak magnet' : 'Strong magnet',
        icon: <Magnet className={ic} strokeWidth={1.75} />,
        on: p.magnetStrength !== 'off',
        onClick: p.onCycleMagnet,
      })}
      {actionTile({
        key: 'remove',
        label: 'Remove drawings',
        icon: <Trash2 className={ic} strokeWidth={1.75} />,
        danger: true,
        onClick: () => {
          p.onClose();
          p.onRequestRemoveAll();
        },
      })}
      {actionTile({
        key: 'zoomin',
        label: 'Zoom In',
        icon: <ZoomIn className={ic} strokeWidth={1.75} />,
        on: p.activeTool === 'zoom_in',
        onClick: () => pick('zoom_in'),
      })}
      {actionTile({
        key: 'zoomout',
        label: 'Zoom Out',
        icon: <ZoomOut className={ic} strokeWidth={1.75} />,
        onClick: () => {
          p.onZoomOut();
          p.onClose();
        },
      })}
    </div>
  );

  const favoritesTab = () => {
    if (!p.favoriteTools.length) {
      return (
        <div className="flex flex-col items-center gap-2 py-12 text-center text-ink-2">
          <Star className="w-7 h-7" strokeWidth={1.5} />
          <p className="text-sm">Tap the star on any tool to pin it here.</p>
        </div>
      );
    }
    return (
      <div className="space-y-5">
        {TABS.map((t) => {
          const favs = t.tools.filter((x) => p.favoriteTools.includes(x.id));
          if (!favs.length) return null;
          return (
            <section key={t.id}>
              <h3 className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-2">
                {t.heading}
              </h3>
              {grid(favs)}
            </section>
          );
        })}
      </div>
    );
  };

  let body: React.ReactNode;
  if (q) {
    body = searchResults.length ? (
      grid(searchResults)
    ) : (
      <p className="py-12 text-center text-sm text-ink-2">No tools match “{query}”.</p>
    );
  } else if (tab === 'favorites') body = favoritesTab();
  else if (tab === 'tools') body = toolsTab;
  else body = grid(TABS.find((t) => t.id === tab)?.tools ?? []);

  return (
    <AnimatePresence>
      {p.open && (
        <motion.div
          key="drawings-backdrop"
          className="fixed inset-0 z-50 flex flex-col justify-end bg-black/30 backdrop-blur-[2px] min-[600px]:hidden"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={p.onClose}
        >
          <motion.div
            onClick={(e) => e.stopPropagation()}
            drag="y"
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.6 }}
            onDragEnd={(_, info) => {
              if (info.offset.y > 110 || info.velocity.y > 600) p.onClose();
            }}
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 32, stiffness: 320, mass: 0.9 }}
            className="flex h-[66vh] flex-col rounded-t-[28px] bg-sheet shadow-[0_-20px_60px_-12px_rgba(15,23,42,0.35)]"
          >
            {/* Grab handle */}
            <div className="flex justify-center pt-2.5 pb-1 cursor-grab touch-none">
              <span className="h-1 w-10 rounded-full bg-fill" />
            </div>

            <div className="flex items-center justify-between px-5 pt-1">
              <h2 className="font-display text-[22px] font-bold tracking-tight text-ink">
                Drawings
              </h2>
              <button
                type="button"
                onClick={p.onClose}
                aria-label="Close"
                className="rounded-full p-2 text-ink-2 active:scale-90 transition-transform"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Search */}
            <div className="px-5 pt-3">
              <label className="flex items-center gap-2.5 rounded-2xl bg-fill px-3.5 py-3 ring-1 ring-inset ring-transparent focus-within:ring-accent/50 transition-shadow">
                <Search className="w-[18px] h-[18px] text-ink-2" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search"
                  className="w-full bg-transparent text-[15px] text-ink outline-none placeholder:text-ink-2"
                />
                {query && (
                  <button type="button" aria-label="Clear search" onClick={() => setQuery('')}>
                    <X className="w-4 h-4 text-ink-3" />
                  </button>
                )}
              </label>
            </div>

            {/* Tabs */}
            {!q && (
              <div
                ref={tabStripRef}
                className="no-scrollbar mt-3 flex gap-1.5 overflow-x-auto px-5 pb-1"
              >
                {tabs.map((t) => {
                  const on = tab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={(e) => {
                        setTab(t.id);
                        (e.currentTarget as HTMLElement).scrollIntoView({
                          behavior: 'smooth',
                          inline: 'center',
                          block: 'nearest',
                        });
                      }}
                      className={`shrink-0 rounded-full px-4 py-2 text-[14px] font-medium transition-all duration-200 ${
                        on
                          ? 'bg-accent text-white shadow-sm'
                          : 'text-ink-2'
                      }`}
                    >
                      {t.label}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Content */}
            <div className="flex-1 overflow-y-auto overscroll-contain px-5 pt-3 pb-4">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={q ? 'search' : tab}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.15 }}
                >
                  {body}
                </motion.div>
              </AnimatePresence>
            </div>

            {/* Footer: show favorites on chart */}
            <div className="flex items-center justify-between border-t border-line px-5 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
              <div className="flex items-center gap-3 text-[15px] font-medium text-ink">
                <Star className="w-5 h-5 text-amber-400" fill="currentColor" />
                Show favorites on chart
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={p.showFavoritesOnChart}
                onClick={p.onToggleShowFavorites}
                className={`relative h-8 w-14 rounded-full transition-colors duration-200 ${
                  p.showFavoritesOnChart ? 'bg-accent' : 'bg-fill'
                }`}
              >
                <motion.span
                  layout
                  transition={{ type: 'spring', stiffness: 500, damping: 32 }}
                  className={`absolute top-1 h-6 w-6 rounded-full bg-white shadow ${
                    p.showFavoritesOnChart ? 'right-1' : 'left-1'
                  }`}
                />
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
