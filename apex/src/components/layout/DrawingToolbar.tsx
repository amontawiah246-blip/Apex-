import React, { useState } from 'react';
import {
  Activity,
  Crosshair,
  Eraser,
  Eye,
  EyeOff,
  GitFork,
  Lock,
  Magnet,
  MousePointer,
  Pin,
  Ruler,
  Shapes,
  SlidersHorizontal,
  Star,
  Trash2,
  TrendingUp,
  Unlock,
  ZoomIn,
} from 'lucide-react';
import type { CursorMode, DrawingToolType } from '../../types/trading';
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

interface ToolGroup {
  id: string;
  label: string;
  icon: React.ReactNode;
  tools: { id: DrawingToolType; label: string }[];
}

const GROUPS: ToolGroup[] = [
  {
    id: 'lines',
    label: 'Lines & Channels',
    icon: <TrendingUp className="w-4 h-4" />,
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
    icon: <SlidersHorizontal className="w-4 h-4" />,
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
    icon: <Activity className="w-4 h-4" />,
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
    icon: <GitFork className="w-4 h-4" />,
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
    icon: <Shapes className="w-4 h-4" />,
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

export const DrawingToolbar: React.FC<DrawingToolbarProps> = ({
  activeTool,
  cursorMode,
  magnetStrength,
  snapToIndicators,
  stayInDrawingMode,
  drawingsLocked,
  drawingsHidden,
  favoriteTools,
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
  const [confirmClear, setConfirmClear] = useState(false);
  const [localShowFavBar, setLocalShowFavBar] = useState(false);
  const isFavBarShown = showFavoritesFloatingBar ?? localShowFavBar;
  const toggleFavBar = () => {
    if (onToggleFavoritesFloatingBar) onToggleFavoritesFloatingBar();
    else setLocalShowFavBar((v) => !v);
  };
  const [lastToolPerGroup, setLastToolPerGroup] = useState<Record<string, DrawingToolType>>({
    lines: 'trendline',
    fib: 'fib_retracement',
    patterns: 'xabcd',
    forecast: 'long_position',
    shapes: 'rect',
  });

  const btnBase =
    'w-8 h-8 flex items-center justify-center rounded-full transition-colors relative shrink-0';
  const activeCls = 'bg-accent text-white';
  const idleCls =
    'text-ink-2 hover:text-ink hover:bg-fill';

  const pickTool = (tool: DrawingToolType) => {
    onSelectTool(tool);
    setOpenFlyout(null);
    onCloseMobile?.();
  };

  return (
    <>
      {/* Desktop Left Drawing Rail (>=600px) */}
      {/* An open flyout must sit above the click-away layer below, or its tools cannot be picked. */}
      <aside className={`glass draw-pill hidden min-[600px]:flex absolute left-2.5 top-[62px] ${openFlyout ? 'z-50' : 'z-20'} w-11 flex-col items-center py-2 gap-1 rounded-[22px] select-none`}>
        {/* Cursor & Mode Flyout */}
        <div className="relative">
          <button
            type="button"
            title={`Cursor (${cursorMode})`}
            onClick={() => {
              onSelectTool('cursor');
              setOpenFlyout(openFlyout === 'cursor' ? null : 'cursor');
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
            <div className="absolute left-10 top-0 z-50 w-44 py-1.5 rounded-lg bg-elevated border border-line shadow-xl">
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

        <div className="w-5 h-px bg-fill my-0.5" />

        {GROUPS.map((grp) => {
          const groupActive = grp.tools.some((t) => t.id === activeTool);
          const primaryTool = lastToolPerGroup[grp.id] || grp.tools[0].id;
          return (
            <div key={grp.id} className="relative">
              <button
                type="button"
                title={grp.label}
                onClick={() => {
                  if (openFlyout === grp.id) {
                    setOpenFlyout(null);
                  } else {
                    onSelectTool(primaryTool);
                    setOpenFlyout(grp.id);
                  }
                }}
                className={`${btnBase} ${groupActive ? activeCls : idleCls}`}
              >
                {grp.icon}
                <span className="absolute bottom-0.5 right-0.5 w-1 h-1 border-r border-b border-current opacity-70" />
              </button>

              {openFlyout === grp.id && (
                <div className="absolute left-10 top-0 z-50 w-56 max-h-[68vh] overflow-y-auto py-1.5 rounded-lg bg-elevated border border-line shadow-xl">
                  <div className="px-3 py-1 text-[10px] font-semibold text-ink-2">
                    {grp.label}
                  </div>
                  {grp.tools.map((t) => {
                    const isFav = favoriteTools.includes(t.id);
                    return (
                      <div
                        key={t.id}
                        className={`flex items-center justify-between px-3 py-1.5 text-xs transition-colors ${
                          activeTool === t.id
                            ? 'text-accent bg-accent/10 font-semibold'
                            : 'text-ink hover:bg-fill'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setLastToolPerGroup((prev) => ({ ...prev, [grp.id]: t.id }));
                            pickTool(t.id);
                          }}
                          className="flex-1 text-left truncate pr-2"
                        >
                          {t.label}
                        </button>
                        <button
                          type="button"
                          title={isFav ? 'Remove from Favorite Tools' : 'Star Favorite Tool'}
                          onClick={() => onToggleFavoriteTool(t.id)}
                          className={`p-0.5 ${isFav ? 'text-amber-400' : 'text-ink-3 hover:text-amber-400'}`}
                        >
                          <Star className="w-3 h-3" fill={isFav ? 'currentColor' : 'none'} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}

        <button
          type="button"
          title="Measure (Price & Time Ruler — or Shift+Drag)"
          onClick={() => pickTool('ruler')}
          className={`${btnBase} ${activeTool === 'ruler' ? activeCls : idleCls}`}
        >
          <Ruler className="w-4 h-4" />
        </button>

        <button
          type="button"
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
            title={`Magnet: ${magnetStrength.toUpperCase()} (Click to cycle, right-click for indicator snap)`}
            onClick={onCycleMagnet}
            onContextMenu={(e) => {
              e.preventDefault();
              setOpenFlyout(openFlyout === 'magnet' ? null : 'magnet');
            }}
            className={`${btnBase} ${
              magnetStrength !== 'off' ? 'text-accent bg-accent/15' : idleCls
            }`}
          >
            <Magnet className="w-4 h-4" />
            {magnetStrength === 'strong' && (
              <span className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-accent" />
            )}
          </button>

          {openFlyout === 'magnet' && (
            <div className="absolute left-10 top-0 z-50 w-48 p-2 rounded-lg bg-elevated border border-line shadow-xl text-xs space-y-1.5">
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
          title="Stay in Drawing Mode"
          onClick={onToggleStayInDrawing}
          className={`${btnBase} ${stayInDrawingMode ? 'text-accent bg-accent/15' : idleCls}`}
        >
          <Pin className="w-4 h-4" />
        </button>

        <button
          type="button"
          title={drawingsLocked ? 'Unlock All Drawings' : 'Lock All Drawings'}
          onClick={onToggleLockAll}
          className={`${btnBase} ${drawingsLocked ? 'text-accent bg-accent/15' : idleCls}`}
        >
          {drawingsLocked ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
        </button>

        <button
          type="button"
          title={drawingsHidden ? 'Show All Drawings' : 'Hide All Drawings'}
          onClick={onToggleHideAll}
          className={`${btnBase} ${drawingsHidden ? 'text-accent bg-accent/15' : idleCls}`}
        >
          {drawingsHidden ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>

        <button
          type="button"
          title="Eraser"
          onClick={() => pickTool('eraser')}
          className={`${btnBase} ${activeTool === 'eraser' ? activeCls : idleCls}`}
        >
          <Eraser className="w-4 h-4" />
        </button>

        <button
          type="button"
          title="Remove All Drawings"
          onClick={() => setConfirmClear(true)}
          className={`${btnBase} text-slate-500 hover:text-[#F23645] hover:bg-[#F23645]/10`}
        >
          <Trash2 className="w-4 h-4" />
        </button>

        <button
          type="button"
          title="Toggle Floating Favorite Tools Strip"
          onClick={toggleFavBar}
          className={`${btnBase} mt-auto ${isFavBarShown ? 'text-amber-400 bg-amber-400/10' : idleCls}`}
        >
          <Star className="w-3.5 h-3.5" fill={isFavBarShown ? 'currentColor' : 'none'} />
        </button>
      </aside>

      {/* Mobile Drawings bottom sheet (<600px) */}
      <MobileDrawingsSheet
        open={!!mobileOpen}
        activeTool={activeTool}
        favoriteTools={favoriteTools}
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
