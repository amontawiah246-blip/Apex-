import React, { useEffect, useMemo, useState } from 'react';
import {
  Crosshair,
  Eraser,
  Eye,
  EyeOff,
  Lock,
  Magnet,
  MousePointer,
  Pin,
  Ruler,
  Search,
  Star,
  Trash2,
  Unlock,
  X,
  ZoomIn,
} from 'lucide-react';
import type { CursorMode, DrawingToolType } from '../../types/trading';
import { ToolIcon } from '../icons/ToolIcon';
import { MobileDrawingsSheet } from './MobileDrawingsSheet';

interface DrawingToolbarProps {
  activeTool: DrawingToolType;
  cursorMode: CursorMode;
  magnetStrength: 'off' | 'weak' | 'strong';
  snapToIndicators: boolean;
  stayInDrawingMode: boolean;
  drawingsLocked: boolean;
  drawingsHidden: boolean;
  favoriteTools: DrawingToolType[];
  recentTools?: DrawingToolType[];
  showFavoritesFloatingBar?: boolean;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
  onSelectTool: (tool: DrawingToolType) => void;
  onChangeCursorMode: (mode: CursorMode) => void;
  onCycleMagnet: () => void;
  onToggleSnapToIndicators: () => void;
  onToggleStayInDrawing: () => void;
  onToggleLockAll: () => void;
  onToggleHideAll: () => void;
  onToggleFavoriteTool: (tool: DrawingToolType) => void;
  onToggleFavoritesFloatingBar?: () => void;
  onZoomOut?: () => void;
  onClearAllDrawings: () => void;
}

interface ToolDef {
  id: DrawingToolType;
  label: string;
}

interface ToolGroup {
  id: string;
  label: string;
  tools: ToolDef[];
}

export const TOOL_SHORTCUTS: Partial<Record<DrawingToolType, string>> = {
  trendline: 'Alt+T',
  hline: 'Alt+H',
  vline: 'Alt+V',
  fib_retracement: 'Alt+F',
  rect: 'Alt+R',
  long_position: 'Alt+L',
  short_position: 'Alt+S',
  brush: 'Alt+B',
};

const GROUPS: ToolGroup[] = [
  {
    id: 'lines',
    label: 'Lines & Channels',
    tools: [
      { id: 'trendline', label: 'Trend Line' },
      { id: 'ray', label: 'Ray' },
      { id: 'extended', label: 'Extended Line' },
      { id: 'arrow', label: 'Trend Arrow' },
      { id: 'info_line', label: 'Info Line' },
      { id: 'trend_angle', label: 'Trend Angle' },
      { id: 'hline', label: 'Horizontal Line' },
      { id: 'hray', label: 'Horizontal Ray' },
      { id: 'vline', label: 'Vertical Line' },
      { id: 'cross_line', label: 'Cross Line' },
      { id: 'channel', label: 'Parallel Channel' },
      { id: 'regression_trend', label: 'Regression Trend' },
      { id: 'flat_top_bottom', label: 'Flat Top/Bottom' },
      { id: 'disjoint_channel', label: 'Disjoint Channel' },
      { id: 'pitchfork', label: 'Andrews Pitchfork' },
      { id: 'schiff_pitchfork', label: 'Schiff Pitchfork' },
      { id: 'mod_schiff_pitchfork', label: 'Modified Schiff' },
      { id: 'inside_pitchfork', label: 'Inside Pitchfork' },
    ],
  },
  {
    id: 'fib',
    label: 'Fib & Gann',
    tools: [
      { id: 'fib_retracement', label: 'Fib Retracement' },
      { id: 'fib_extension', label: 'Trend-Based Fib Extension' },
      { id: 'fib_channel', label: 'Fib Channel' },
      { id: 'fib_time_zone', label: 'Fib Time Zone' },
      { id: 'trend_fib_time', label: 'Trend-Based Fib Time' },
      { id: 'speed_fan', label: 'Fib Speed Resistance Fan' },
      { id: 'speed_arcs', label: 'Fib Speed Resistance Arcs' },
      { id: 'fib_circles', label: 'Fib Circles' },
      { id: 'fib_spiral', label: 'Fib Spiral' },
      { id: 'fib_wedge', label: 'Fib Wedge' },
      { id: 'pitchfan', label: 'Pitchfan' },
      { id: 'gann_box', label: 'Gann Box' },
      { id: 'gann_square', label: 'Gann Square' },
      { id: 'gann_square_fixed', label: 'Gann Square Fixed' },
      { id: 'gann_fan', label: 'Gann Fan' },
    ],
  },
  {
    id: 'patterns',
    label: 'Patterns & Cycles',
    tools: [
      { id: 'xabcd', label: 'XABCD Pattern' },
      { id: 'cypher', label: 'Cypher Pattern' },
      { id: 'abcd', label: 'ABCD Pattern' },
      { id: 'triangle_pattern', label: 'Triangle Pattern' },
      { id: 'three_drives', label: 'Three Drives' },
      { id: 'head_shoulders', label: 'Head & Shoulders' },
      { id: 'elliott_impulse', label: 'Elliott Impulse (1-5)' },
      { id: 'elliott_correction', label: 'Elliott Correction (A-C)' },
      { id: 'elliott_triangle', label: 'Elliott Triangle (A-E)' },
      { id: 'elliott_double', label: 'Elliott Double Combo' },
      { id: 'elliott_triple', label: 'Elliott Triple Combo' },
      { id: 'cyclic_lines', label: 'Cyclic Lines' },
      { id: 'time_cycles', label: 'Time Cycles' },
      { id: 'sine_line', label: 'Sine Line' },
    ],
  },
  {
    id: 'forecast',
    label: 'Forecast & Volume',
    tools: [
      { id: 'long_position', label: 'Long Position (R:R)' },
      { id: 'short_position', label: 'Short Position (R:R)' },
      { id: 'forecast', label: 'Forecast' },
      { id: 'projection', label: 'Projection' },
      { id: 'sector', label: 'Sector' },
      { id: 'bars_pattern', label: 'Bars Pattern' },
      { id: 'ghost_feed', label: 'Ghost Feed' },
      { id: 'price_range', label: 'Price Range' },
      { id: 'date_range', label: 'Date Range' },
      { id: 'price_date_range', label: 'Date & Price Range' },
      { id: 'anchored_vwap', label: 'Anchored VWAP' },
      { id: 'fixed_vp', label: 'Fixed Range Volume Profile' },
      { id: 'anchored_vp', label: 'Anchored Volume Profile' },
    ],
  },
  {
    id: 'shapes',
    label: 'Shapes & Notes',
    tools: [
      { id: 'brush', label: 'Brush' },
      { id: 'highlighter', label: 'Highlighter' },
      { id: 'rect', label: 'Rectangle' },
      { id: 'rotated_rect', label: 'Rotated Rectangle' },
      { id: 'circle', label: 'Circle' },
      { id: 'ellipse', label: 'Ellipse' },
      { id: 'triangle', label: 'Triangle' },
      { id: 'arc', label: 'Arc' },
      { id: 'curve', label: 'Curve' },
      { id: 'double_curve', label: 'Double Curve' },
      { id: 'path', label: 'Path' },
      { id: 'polyline', label: 'Polyline' },
      { id: 'arrow_marker', label: 'Arrow Marker' },
      { id: 'arrow_up', label: 'Arrow Mark Up' },
      { id: 'arrow_down', label: 'Arrow Mark Down' },
      { id: 'flag', label: 'Flag Mark' },
      { id: 'text', label: 'Text' },
      { id: 'anchored_text', label: 'Anchored Text' },
      { id: 'note', label: 'Note' },
      { id: 'anchored_note', label: 'Anchored Note' },
      { id: 'pin', label: 'Pin' },
      { id: 'callout', label: 'Callout' },
      { id: 'comment', label: 'Comment' },
      { id: 'signpost', label: 'Signpost' },
      { id: 'price_label', label: 'Price Label' },
      { id: 'price_note', label: 'Price Note' },
      { id: 'table', label: 'Table' },
      { id: 'emoji', label: 'Emoji Stamp' },
    ],
  },
];

const ALL_TOOLS: (ToolDef & { groupId: string; groupLabel: string })[] = GROUPS.flatMap((g) =>
  g.tools.map((t) => ({ ...t, groupId: g.id, groupLabel: g.label }))
);
const TOOL_MAP = new Map<DrawingToolType, ToolDef & { groupId: string }>(
  ALL_TOOLS.map((t) => [t.id, t])
);

export const DrawingToolbar: React.FC<DrawingToolbarProps> = ({
  activeTool,
  cursorMode,
  magnetStrength,
  snapToIndicators,
  stayInDrawingMode,
  drawingsLocked,
  drawingsHidden,
  favoriteTools,
  recentTools = [],
  showFavoritesFloatingBar,
  mobileOpen,
  onCloseMobile,
  onSelectTool,
  onChangeCursorMode,
  onCycleMagnet,
  onToggleSnapToIndicators,
  onToggleStayInDrawing,
  onToggleLockAll,
  onToggleHideAll,
  onToggleFavoriteTool,
  onToggleFavoritesFloatingBar,
  onZoomOut,
  onClearAllDrawings,
}) => {
  const [openFlyout, setOpenFlyout] = useState<string | null>(null);
  const [flyoutTop, setFlyoutTop] = useState(52);
  const [toolSearch, setToolSearch] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [localShowFavBar, setLocalShowFavBar] = useState(false);
  const isFavBarShown = showFavoritesFloatingBar ?? localShowFavBar;
  const toggleFavBar = () => {
    if (onToggleFavoritesFloatingBar) onToggleFavoritesFloatingBar();
    else setLocalShowFavBar((v) => !v);
  };
  const openFlyoutFromEl = (id: string, el: HTMLElement | null) => {
    if (openFlyout === id) {
      setOpenFlyout(null);
      return;
    }
    if (el) {
      const rect = el.getBoundingClientRect();
      setFlyoutTop(Math.max(48, Math.min(window.innerHeight - 280, rect.top)));
    }
    setOpenFlyout(id);
  };
  const [lastToolPerGroup, setLastToolPerGroup] = useState<Record<string, DrawingToolType>>({
    lines: 'trendline',
    fib: 'fib_retracement',
    patterns: 'xabcd',
    forecast: 'long_position',
    shapes: 'rect',
  });

  // Sync group primary icon when tool changes via keyboard shortcut, mobile sheet, or search
  useEffect(() => {
    const entry = TOOL_MAP.get(activeTool);
    if (!entry) return;
    setLastToolPerGroup((prev) =>
      prev[entry.groupId] === activeTool ? prev : { ...prev, [entry.groupId]: activeTool }
    );
  }, [activeTool]);

  const searchResults = useMemo(() => {
    const q = toolSearch.trim().toLowerCase();
    if (!q) return ALL_TOOLS;
    return ALL_TOOLS.filter(
      (t) =>
        t.label.toLowerCase().includes(q) ||
        t.id.replace(/_/g, ' ').toLowerCase().includes(q) ||
        t.groupLabel.toLowerCase().includes(q)
    );
  }, [toolSearch]);

  const btnBase =
    'w-[34px] h-[34px] flex items-center justify-center rounded transition-colors relative shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';
  const activeCls = 'bg-[var(--tv-active-bg)] text-accent';
  const idleCls = 'text-ink-2 hover:text-ink hover:bg-fill';

  const pickTool = (tool: DrawingToolType) => {
    onSelectTool(tool);
    setOpenFlyout(null);
    setToolSearch('');
    onCloseMobile?.();
  };

  const renderToolRow = (t: ToolDef, groupId?: string) => {
    const isFav = favoriteTools.includes(t.id);
    const shortcut = TOOL_SHORTCUTS[t.id];
    const active = activeTool === t.id;
    return (
      <div
        key={t.id}
        className={`flex items-center justify-between px-2.5 py-1.5 text-xs transition-colors ${
          active ? 'text-accent bg-[var(--tv-active-bg)] font-semibold' : 'text-ink hover:bg-fill'
        }`}
      >
        <button
          type="button"
          onClick={() => {
            if (groupId) {
              setLastToolPerGroup((prev) => ({ ...prev, [groupId]: t.id }));
            }
            pickTool(t.id);
          }}
          className="flex-1 flex items-center gap-2 text-left min-w-0 pr-1.5"
        >
          <ToolIcon
            tool={t.id}
            className={`w-4 h-4 shrink-0 ${active ? 'text-accent' : 'text-ink-2'}`}
          />
          <span className="truncate">{t.label}</span>
        </button>
        <div className="flex items-center gap-1.5 shrink-0">
          {shortcut && (
            <kbd className="text-[10px] font-mono tabular-nums text-ink-3 px-1 py-0.5 rounded bg-fill">
              {shortcut}
            </kbd>
          )}
          <button
            type="button"
            aria-label={isFav ? `Unstar ${t.label}` : `Star ${t.label}`}
            title={isFav ? 'Remove from Favorite Tools' : 'Star Favorite Tool'}
            onClick={() => onToggleFavoriteTool(t.id)}
            className={`p-0.5 rounded ${isFav ? 'text-accent' : 'text-ink-3 hover:text-accent'}`}
          >
            <Star className="w-3 h-3" fill={isFav ? 'currentColor' : 'none'} />
          </button>
        </div>
      </div>
    );
  };

  return (
    <>
      {/* Desktop Left Docked Drawing Rail (>=600px, never overlaps bottom panel or shrinks below 34px) */}
      <aside
        aria-label="Drawing toolbar"
        data-testid="drawing-toolbar"
        className={`hidden min-[600px]:flex relative ${
          openFlyout ? 'z-50' : 'z-20'
        } h-full w-[44px] lg:w-[48px] shrink-0 flex-col items-center border-r border-line bg-surface py-1.5 gap-0.5 overflow-y-auto overflow-x-visible rail-scroll select-none`}
      >
        {/* Cursor & Mode Flyout */}
        <div className="relative">
          <button
            type="button"
            aria-label="Cursor mode"
            title={`Cursor (${cursorMode}) · Esc to exit drawing`}
            onClick={(e) => {
              onSelectTool('cursor');
              openFlyoutFromEl('cursor', e.currentTarget);
            }}
            className={`${btnBase} ${
              activeTool === 'cursor' || activeTool === 'crosshair' ? activeCls : idleCls
            }`}
          >
            {activeTool === 'crosshair' ? (
              <Crosshair className="w-4 h-4" />
            ) : (
              <MousePointer className="w-4 h-4" />
            )}
            <span className="absolute bottom-0.5 right-0.5 w-1 h-1 border-r border-b border-current opacity-70" />
          </button>

          {openFlyout === 'cursor' && (
            <div
              style={{ top: `${flyoutTop}px` }}
              className="fixed left-[46px] lg:left-[50px] z-50 w-44 py-1.5 rounded-md bg-elevated border border-line shadow-float"
            >
              <div className="px-3 py-1 text-[10px] font-semibold text-ink-2">
                Cursor Style
              </div>
              {(
                [
                  { mode: 'cross' as const, label: 'Crosshair' },
                  { mode: 'dot' as const, label: 'Dot' },
                  { mode: 'arrow' as const, label: 'Arrow' },
                  { mode: 'demonstration' as const, label: 'Laser Pointer' },
                  { mode: 'magic' as const, label: 'Magic' },
                ]
              ).map((c) => (
                <button
                  key={c.mode}
                  type="button"
                  onClick={() => {
                    onChangeCursorMode(c.mode);
                    onSelectTool(c.mode === 'cross' ? 'crosshair' : 'cursor');
                    setOpenFlyout(null);
                  }}
                  className={`w-full text-left px-3 py-1.5 text-xs ${
                    cursorMode === c.mode
                      ? 'text-accent bg-accent/10 font-semibold'
                      : 'text-ink hover:bg-fill'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Quick Tool Search + Recent Tools */}
        <div className="relative">
          <button
            type="button"
            aria-label="Search drawing tools"
            title="Find Drawing Tool"
            onClick={(e) => {
              setToolSearch('');
              openFlyoutFromEl('search', e.currentTarget);
            }}
            className={`${btnBase} ${openFlyout === 'search' ? activeCls : idleCls}`}
          >
            <Search className="w-3.5 h-3.5" />
          </button>

          {openFlyout === 'search' && (
            <div
              style={{ top: `${flyoutTop}px` }}
              className="fixed left-[46px] lg:left-[50px] z-50 w-64 max-h-[70vh] flex flex-col rounded-md bg-elevated border border-line shadow-float overflow-hidden"
            >
              <div className="p-2 border-b border-line flex items-center gap-1.5">
                <Search className="w-3.5 h-3.5 text-ink-3 shrink-0" />
                <input
                  type="text"
                  autoFocus
                  value={toolSearch}
                  onChange={(e) => setToolSearch(e.target.value)}
                  placeholder="Search drawing tools..."
                  aria-label="Filter drawing tools"
                  className="flex-1 min-w-0 bg-transparent text-xs text-ink placeholder:text-ink-3 focus:outline-none"
                />
                {toolSearch && (
                  <button
                    type="button"
                    aria-label="Clear tool search"
                    onClick={() => setToolSearch('')}
                    className="p-0.5 text-ink-3 hover:text-ink"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              {!toolSearch.trim() && recentTools.length > 0 && (
                <div className="px-2.5 py-2 border-b border-line">
                  <div className="text-[10px] font-semibold text-ink-2 mb-1.5">Recent Tools</div>
                  <div className="flex flex-wrap gap-1">
                    {recentTools.slice(0, 6).map((rt) => {
                      const def = TOOL_MAP.get(rt);
                      if (!def) return null;
                      return (
                        <button
                          key={rt}
                          type="button"
                          title={def.label}
                          onClick={() => pickTool(rt)}
                          className={`p-1.5 rounded border transition-colors ${
                            activeTool === rt
                              ? 'border-accent bg-accent/15 text-accent'
                              : 'border-line bg-surface/60 text-ink hover:bg-fill'
                          }`}
                        >
                          <ToolIcon tool={rt} className="w-4 h-4" />
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="overflow-y-auto py-1 max-h-[52vh]">
                {searchResults.length === 0 ? (
                  <div className="px-3 py-5 text-center text-xs text-ink-3">
                    No matching drawing tools
                  </div>
                ) : (
                  searchResults.map((t) => renderToolRow(t, t.groupId))
                )}
              </div>
            </div>
          )}
        </div>

        <div className="w-5 h-px bg-fill my-0.5" />

        {GROUPS.map((grp) => {
          const groupActive = grp.tools.some((t) => t.id === activeTool);
          const primaryTool = lastToolPerGroup[grp.id] || grp.tools[0].id;
          const primaryDef = TOOL_MAP.get(primaryTool) ?? grp.tools[0];
          const primaryShortcut = TOOL_SHORTCUTS[primaryTool];
          return (
            <div key={grp.id} className="relative">
              <button
                type="button"
                aria-label={grp.label}
                title={`${grp.label} · ${primaryDef.label}${primaryShortcut ? ` (${primaryShortcut})` : ''}`}
                onClick={(e) => {
                  if (openFlyout === grp.id) {
                    setOpenFlyout(null);
                  } else {
                    onSelectTool(primaryTool);
                    openFlyoutFromEl(grp.id, e.currentTarget);
                  }
                }}
                className={`${btnBase} ${groupActive ? activeCls : idleCls}`}
              >
                <ToolIcon tool={primaryTool} className="w-[18px] h-[18px]" />
                <span className="absolute bottom-0.5 right-0.5 w-1 h-1 border-r border-b border-current opacity-70" />
              </button>

              {openFlyout === grp.id && (
                <div
                  style={{ top: `${Math.max(48, Math.min(window.innerHeight - 340, flyoutTop))}px` }}
                  className="fixed left-[46px] lg:left-[50px] z-50 w-64 max-h-[68vh] overflow-y-auto py-1.5 rounded-md bg-elevated border border-line shadow-float"
                >
                  <div className="px-3 py-1 text-[10px] font-semibold text-ink-2">
                    {grp.label}
                  </div>
                  {grp.tools.map((t) => renderToolRow(t, grp.id))}
                </div>
              )}
            </div>
          );
        })}

        <button
          type="button"
          aria-label="Measure"
          title="Measure (Price & Time Ruler — or Shift+Drag)"
          onClick={() => pickTool('ruler')}
          className={`${btnBase} ${activeTool === 'ruler' ? activeCls : idleCls}`}
        >
          <Ruler className="w-4 h-4" />
        </button>

        <button
          type="button"
          aria-label="Zoom In Box"
          title="Zoom In Box"
          onClick={() => pickTool('zoom_in')}
          className={`${btnBase} ${activeTool === 'zoom_in' ? activeCls : idleCls}`}
        >
          <ZoomIn className="w-4 h-4" />
        </button>

        <div className="w-5 h-px bg-fill my-0.5" />

        {/* Magnet Strength (Off -> Weak -> Strong) */}
        <div className="relative">
          <button
            type="button"
            aria-label={`Magnet mode (${magnetStrength})`}
            title={`Magnet: ${magnetStrength.toUpperCase()} (M to cycle, right-click for indicator snap)`}
            onClick={onCycleMagnet}
            onContextMenu={(e) => {
              e.preventDefault();
              openFlyoutFromEl('magnet', e.currentTarget);
            }}
            className={`${btnBase} ${
              magnetStrength !== 'off' ? 'text-accent bg-[var(--tv-active-bg)]' : idleCls
            }`}
          >
            <Magnet className="w-4 h-4" />
            {magnetStrength === 'strong' && (
              <span className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-accent" />
            )}
          </button>

          {openFlyout === 'magnet' && (
            <div
              style={{ top: `${flyoutTop}px` }}
              className="fixed left-[46px] lg:left-[50px] z-50 w-48 p-2.5 rounded-md bg-elevated border border-line shadow-float text-xs space-y-1.5"
            >
              <div className="font-semibold text-[10px] text-ink-3">Magnet Options</div>
              <label className="flex items-center justify-between cursor-pointer text-ink">
                <span>Snap to Indicators</span>
                <input
                  type="checkbox"
                  checked={snapToIndicators}
                  onChange={onToggleSnapToIndicators}
                  className="accent-accent"
                />
              </label>
            </div>
          )}
        </div>

        <button
          type="button"
          aria-label="Stay in Drawing Mode"
          title="Stay in Drawing Mode"
          onClick={onToggleStayInDrawing}
          className={`${btnBase} ${stayInDrawingMode ? 'text-accent bg-accent/15' : idleCls}`}
        >
          <Pin className="w-4 h-4" />
        </button>

        <button
          type="button"
          aria-label={drawingsLocked ? 'Unlock All Drawings' : 'Lock All Drawings'}
          title={drawingsLocked ? 'Unlock All Drawings' : 'Lock All Drawings'}
          onClick={onToggleLockAll}
          className={`${btnBase} ${drawingsLocked ? 'text-accent bg-accent/15' : idleCls}`}
        >
          {drawingsLocked ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
        </button>

        <button
          type="button"
          aria-label={drawingsHidden ? 'Show All Drawings' : 'Hide All Drawings'}
          title={drawingsHidden ? 'Show All Drawings' : 'Hide All Drawings'}
          onClick={onToggleHideAll}
          className={`${btnBase} ${drawingsHidden ? 'text-accent bg-accent/15' : idleCls}`}
        >
          {drawingsHidden ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>

        <button
          type="button"
          aria-label="Eraser"
          title="Eraser"
          onClick={() => pickTool('eraser')}
          className={`${btnBase} ${activeTool === 'eraser' ? activeCls : idleCls}`}
        >
          <Eraser className="w-4 h-4" />
        </button>

        <button
          type="button"
          aria-label="Remove All Drawings"
          title="Remove All Drawings"
          onClick={() => setConfirmClear(true)}
          className={`${btnBase} text-slate-500 hover:text-[#F23645] hover:bg-[#F23645]/10`}
        >
          <Trash2 className="w-4 h-4" />
        </button>

        <button
          type="button"
          aria-label="Toggle Floating Favorite Tools Strip"
          title="Toggle Floating Favorite Tools Strip"
          onClick={toggleFavBar}
          className={`${btnBase} mt-auto ${isFavBarShown ? 'text-accent bg-[var(--tv-active-bg)]' : idleCls}`}
        >
          <Star className="w-3.5 h-3.5" fill={isFavBarShown ? 'currentColor' : 'none'} />
        </button>
      </aside>

      {/* Mobile Drawings bottom sheet (<600px) */}
      <MobileDrawingsSheet
        open={!!mobileOpen}
        activeTool={activeTool}
        favoriteTools={favoriteTools}
        recentTools={recentTools}
        magnetStrength={magnetStrength}
        stayInDrawingMode={stayInDrawingMode}
        drawingsLocked={drawingsLocked}
        drawingsHidden={drawingsHidden}
        showFavoritesOnChart={isFavBarShown}
        onClose={() => onCloseMobile?.()}
        onSelectTool={onSelectTool}
        onToggleFavorite={onToggleFavoriteTool}
        onCycleMagnet={onCycleMagnet}
        onToggleStayInDrawing={onToggleStayInDrawing}
        onToggleLockAll={onToggleLockAll}
        onToggleHideAll={onToggleHideAll}
        onRequestRemoveAll={() => setConfirmClear(true)}
        onToggleShowFavorites={toggleFavBar}
        onZoomOut={() => onZoomOut?.()}
      />

      {/* Clear All Confirmation Modal */}
      {confirmClear && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Remove all drawings confirmation"
          className="ui-scrim ui-alert fixed inset-0 z-50 flex items-center justify-center p-3"
          onClick={() => setConfirmClear(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-80 p-5 rounded-[22px] bg-elevated shadow-float space-y-3 text-xs"
          >
            <div className="font-semibold text-sm text-ink">
              Remove All Drawings?
            </div>
            <p className="text-ink-2">
              This will clear all drawings on the active chart. You can restore them with Undo.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="px-3 py-1.5 text-slate-500"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onClearAllDrawings();
                  setConfirmClear(false);
                }}
                className="px-3.5 py-1.5 rounded bg-[#F23645] text-white font-semibold"
              >
                Remove All
              </button>
            </div>
          </div>
        </div>
      )}

      {openFlyout && (
        <div data-chrome-lock className="fixed inset-0 z-40" onClick={() => setOpenFlyout(null)} />
      )}
    </>
  );
};
