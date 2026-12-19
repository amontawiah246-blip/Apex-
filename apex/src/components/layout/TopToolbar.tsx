import { APEX_LOGO_DARK_BG_URI, APEX_LOGO_LIGHT_BG_URI } from '../../utils/apexLogo';
import { providerLabel } from '../../services/brokerApi';
import React, { useRef, useState } from 'react';
import { AiSparkle } from '../ai/AiSparkle';
import {
  Activity,
  Bell,
  BookmarkPlus,
  Calendar,
  Camera,
  CandlestickChart,
  ChevronDown,
  Download,
  Gauge,
  GitCompare,
  LayoutGrid,
  Moon,
  MoreHorizontal,
  Pin,
  PlayCircle,
  Redo2,
  Search,
  Settings,
  Star,
  Sun,
  Trash2,
  Undo2,
  Upload,
  Zap,
} from 'lucide-react';
import { setToolbarAutoHide, useToolbarAutoHide } from '../../ui/chromeAutoHide';
import type {
  ChartSlotConfig,
  ChartType,
  LayoutMode,
  NamedLayout,
  SyncOptions,
  Timeframe,
} from '../../types/trading';
import { tvTicker } from '../../utils/symbolNames';

interface TopToolbarProps {
  onOpenAi?: () => void;
  activeSlot: ChartSlotConfig;
  layout: LayoutMode;
  sync: SyncOptions;
  isDark: boolean;
  replayActive: boolean;
  showQuickTrade: boolean;
  favoriteTimeframes: Timeframe[];
  showTimeframePanel?: boolean;
  onToggleTimeframePanel?: () => void;
  namedLayouts: NamedLayout[];
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onOpenSymbolSearch: () => void;
  onChangeTimeframe: (tf: Timeframe) => void;
  onToggleFavoriteTimeframe: (tf: Timeframe) => void;
  onChangeChartType: (ct: ChartType) => void;
  onOpenIndicators: () => void;
  onOpenCompare: () => void;
  onOpenAlertModal: () => void;
  onToggleReplay: () => void;
  onToggleQuickTrade: () => void;
  onChangeLayout: (layout: LayoutMode) => void;
  onToggleSync: (key: keyof SyncOptions) => void;
  onSaveNamedLayout: (name: string) => void;
  onLoadNamedLayout: (id: string) => void;
  onDeleteNamedLayout: (id: string) => void;
  onGoToTime: (unixMs: number) => void;
  onOpenChartSettings: () => void;
  onTakeSnapshot: () => void;
  onToggleTheme: () => void;
  onExportWorkspace: () => void;
  onImportWorkspace: (file: File) => void;
  onOpenTechnicals: () => void;
  onOpenAnalysisHub: () => void;
  hiddenOnMobile?: boolean;
}

const ALL_TIMEFRAMES: { tf: Timeframe; label: string }[] = [
  { tf: '1s', label: '1 second' },
  { tf: '1m', label: '1 minute' },
  { tf: '3m', label: '3 minutes' },
  { tf: '5m', label: '5 minutes' },
  { tf: '15m', label: '15 minutes' },
  { tf: '30m', label: '30 minutes' },
  { tf: '45m', label: '45 minutes' },
  { tf: '1h', label: '1 hour' },
  { tf: '2h', label: '2 hours' },
  { tf: '4h', label: '4 hours' },
  { tf: '6h', label: '6 hours' },
  { tf: '8h', label: '8 hours' },
  { tf: '12h', label: '12 hours' },
  { tf: '1d', label: '1 day' },
  { tf: '3d', label: '3 days' },
  { tf: '1w', label: '1 week' },
  { tf: '1M', label: '1 month' },
];

const CHART_TYPE_GROUPS: { group: string; items: { id: ChartType; label: string }[] }[] = [
  {
    group: 'Candles & Bars',
    items: [
      { id: 'candles', label: 'Candles' },
      { id: 'hollow', label: 'Hollow Candles' },
      { id: 'volume_candles', label: 'Volume Candles' },
      { id: 'ohlc', label: 'Bars (OHLC)' },
      { id: 'high_low', label: 'High-Low' },
    ],
  },
  {
    group: 'Lines & Area',
    items: [
      { id: 'line', label: 'Line' },
      { id: 'line_markers', label: 'Line with Markers' },
      { id: 'step', label: 'Step Line' },
      { id: 'area', label: 'Area' },
      { id: 'hlc_area', label: 'HLC Area' },
      { id: 'baseline', label: 'Baseline' },
      { id: 'columns', label: 'Columns' },
    ],
  },
  {
    group: 'Price Action & Range',
    items: [
      { id: 'heikin_ashi', label: 'Heikin Ashi' },
      { id: 'renko', label: 'Renko' },
      { id: 'kagi', label: 'Kagi' },
      { id: 'line_break', label: 'Line Break' },
      { id: 'point_figure', label: 'Point & Figure' },
      { id: 'range', label: 'Range Bars' },
    ],
  },
  {
    group: 'Volume & Orderflow',
    items: [
      { id: 'volume_footprint', label: 'Volume Footprint' },
      { id: 'session_vp', label: 'Session Volume Profile' },
      { id: 'tpo', label: 'Time Price Opportunity (TPO)' },
    ],
  },
];

const ALL_CHART_TYPES = CHART_TYPE_GROUPS.flatMap((g) => g.items);

const LAYOUT_OPTIONS: { id: LayoutMode; label: string }[] = [
  { id: '1x1', label: 'Single' },
  { id: '1x2', label: '2 Vertical' },
  { id: '2x1', label: '2 Horiz' },
  { id: '1+2', label: '1 + 2' },
  { id: '3x1', label: '3 Cols' },
  { id: '2x2', label: '4 Grid' },
  { id: '2x3', label: '6 Grid' },
  { id: '4x2', label: '8 Grid' },
];

export const TopToolbar: React.FC<TopToolbarProps> = ({
  onOpenAi,
  activeSlot,
  layout,
  sync,
  isDark,
  replayActive,
  showQuickTrade,
  favoriteTimeframes,
  showTimeframePanel,
  onToggleTimeframePanel,
  namedLayouts,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onOpenSymbolSearch,
  onChangeTimeframe,
  onToggleFavoriteTimeframe,
  onChangeChartType,
  onOpenIndicators,
  onOpenCompare,
  onOpenAlertModal,
  onToggleReplay,
  onToggleQuickTrade,
  onChangeLayout,
  onToggleSync,
  onSaveNamedLayout,
  onLoadNamedLayout,
  onDeleteNamedLayout,
  onGoToTime,
  onOpenChartSettings,
  onTakeSnapshot,
  onToggleTheme,
  onExportWorkspace,
  onImportWorkspace,
  onOpenTechnicals,
  onOpenAnalysisHub,
  hiddenOnMobile = false,
}) => {
  const [openMenu, setOpenMenu] = useState<'tf' | 'type' | 'layout' | 'goto' | 'more' | null>(null);
  const autoHide = useToolbarAutoHide();
  const [customTfNum, setCustomTfNum] = useState('45');
  const [customTfUnit, setCustomTfUnit] = useState<'m' | 'h' | 'd'>('m');
  const [layoutName, setLayoutName] = useState('');
  const [gotoDate, setGotoDate] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const btnCls =
    'flex items-center gap-1 px-2 py-1 text-xs font-medium rounded hover:bg-fill text-ink transition-colors whitespace-nowrap shrink-0';

  const quickTfs = favoriteTimeframes.includes(activeSlot.timeframe)
    ? favoriteTimeframes
    : [...favoriteTimeframes, activeSlot.timeframe];

  return (
    <header className={`relative z-30 flex items-start justify-between gap-2 px-2.5 pt-2.5 pointer-events-none select-none [&>*]:pointer-events-auto ${hiddenOnMobile ? 'max-[599px]:hidden' : ''}`}>
      {/* Left Zone: Brand + Symbol + Timeframes + Chart Type + Studies */}
      <div className="glass relative flex h-11 items-center gap-1 min-w-0 rounded-full px-2"><div className="flex items-center gap-1 min-w-0 overflow-x-auto no-scrollbar rounded-full">
        <div className="flex items-center gap-1.5 pr-1.5 border-r border-line shrink-0">
          <img src={isDark ? APEX_LOGO_DARK_BG_URI : APEX_LOGO_LIGHT_BG_URI} alt="ApexChart" className="h-5 w-auto" />
          <span className="hidden min-[1800px]:inline font-display font-bold text-sm tracking-tight text-ink whitespace-nowrap shrink-0">
            ApexChart
          </span>
        </div>

        {/* Symbol Search Trigger (never truncated on mobile) */}
        <button
          type="button"
          onClick={onOpenSymbolSearch}
          title="Search Symbols (Ctrl+K)"
          className="flex items-center gap-1 px-2 py-1 text-xs font-semibold rounded hover:bg-fill text-ink transition-colors whitespace-nowrap shrink-0"
        >
          <Search className="w-3.5 h-3.5 text-ink-2 shrink-0" />
          <span>{tvTicker(activeSlot.symbol)}</span>
          <span className="hidden md:inline text-[10px] font-normal text-ink-2">
            {providerLabel(activeSlot.provider)}
          </span>
        </button>

        <div className="w-px h-5 bg-fill shrink-0" />

        {/* Timeframe Quick Strip + Dropdown */}
        <div className="flex items-center gap-0.5 shrink-0">
          {quickTfs.slice(0, 7).map((tf, idx) => (
            <button
              key={tf}
              type="button"
              onClick={() => onChangeTimeframe(tf)}
              className={`px-1.5 py-1 text-xs font-mono-tabular rounded transition-colors whitespace-nowrap shrink-0 ${
                idx > 2 && tf !== activeSlot.timeframe ? 'hidden md:inline-flex' : ''
              } ${
                activeSlot.timeframe === tf
                  ? 'text-accent bg-accent/10 font-semibold'
                  : 'text-ink-2 hover:text-ink hover:bg-fill'
              }`}
            >
              {tf}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setOpenMenu(openMenu === 'tf' ? null : 'tf')}
            title="All & Custom Timeframes"
            className="p-1 text-ink-2 hover:text-ink rounded hover:bg-fill shrink-0"
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="w-px h-5 bg-fill shrink-0" />

        {/* Chart Type Selector (all 21 types) */}
        <button
          type="button"
          onClick={() => setOpenMenu(openMenu === 'type' ? null : 'type')}
          className={btnCls}
          title="Chart Style (21 Types)"
        >
          <CandlestickChart className="w-3.5 h-3.5 text-accent" />
          <span className="hidden min-[1500px]:inline">
            {ALL_CHART_TYPES.find((c) => c.id === activeSlot.chartType)?.label || 'Candles'}
          </span>
          <ChevronDown className="w-3 h-3 text-ink-3" />
        </button>

        <div className="w-px h-5 bg-fill shrink-0" />

        {onOpenAi && <AiSparkle onClick={onOpenAi} size={30} className="mx-1" />}
        {/* Indicators, Compare, Alert, Replay */}
        <button type="button" onClick={onOpenIndicators} className={btnCls} title="Indicators">
          <Activity className="w-3.5 h-3.5 text-ink-2" />
          <span className="hidden lg:inline">Indicators</span>
        </button>

        <button type="button" onClick={onOpenCompare} className={btnCls} title="Compare Symbol">
          <GitCompare className="w-3.5 h-3.5 text-ink-2" />
          <span className="hidden min-[1800px]:inline">Compare</span>
        </button>

        <button type="button" onClick={onOpenAlertModal} className={btnCls} title="Create Alert">
          <Bell className="w-3.5 h-3.5 text-ink-2" />
          <span className="hidden min-[1800px]:inline">Alert</span>
        </button>

        <button
          type="button"
          onClick={onOpenTechnicals}
          className={btnCls}
          title="26-Indicator Technicals, Gauges & Pivot Levels"
        >
          <Gauge className="w-3.5 h-3.5 text-[#089981]" />
          <span className="hidden min-[1800px]:inline">Technicals</span>
        </button>

        <button
          type="button"
          onClick={onToggleReplay}
          className={`flex items-center gap-1 px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
            replayActive
              ? 'bg-accent text-white'
              : 'hover:bg-fill text-ink'
          }`}
          title="Bar Replay Simulator"
        >
          <PlayCircle className="w-3.5 h-3.5" />
          <span className="hidden min-[1800px]:inline">Replay</span>
        </button>

        <button
          type="button"
          onClick={onToggleQuickTrade}
          className={`hidden md:flex items-center gap-1 px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
            showQuickTrade
              ? 'text-[#089981] bg-[#089981]/10'
              : 'text-ink-2 hover:bg-fill'
          }`}
          title="Toggle Quick One-Click Paper Trade Buttons"
        >
          <Zap className="w-3.5 h-3.5" />
          <span className="hidden min-[1800px]:inline">Quick Trade</span>
        </button>
      </div></div>

      {/* Right Zone: Undo/Redo, Layout, Go-to-Date, Settings, Theme, More */}
      <div className="glass relative flex h-11 items-center gap-0.5 shrink-0 rounded-full px-2">
        <button
          type="button"
          aria-pressed={!autoHide}
          title={autoHide ? 'Toolbars auto-hide while you analyse. Click to pin them.' : 'Toolbars are pinned. Click to auto-hide.'}
          onClick={() => setToolbarAutoHide(!autoHide)}
          className={`p-1.5 rounded-full ${autoHide ? 'text-ink-2' : 'text-accent bg-accent/10'}`}
        >
          <Pin className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          disabled={!canUndo}
          onClick={onUndo}
          title="Undo Drawing (Ctrl+Z)"
          className="hidden sm:inline-flex p-1.5 rounded text-ink-2 hover:text-ink disabled:opacity-30"
        >
          <Undo2 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          disabled={!canRedo}
          onClick={onRedo}
          title="Redo Drawing (Ctrl+Y)"
          className="hidden sm:inline-flex p-1.5 rounded text-ink-2 hover:text-ink disabled:opacity-30"
        >
          <Redo2 className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => setOpenMenu(openMenu === 'layout' ? null : 'layout')}
          className={btnCls}
          title="Multi-Chart Layout & Named Layouts"
        >
          <LayoutGrid className="w-3.5 h-3.5 text-accent" />
          <span className="hidden sm:inline">{layout}</span>
          <ChevronDown className="w-3 h-3 text-ink-3" />
        </button>

        <button
          type="button"
          onClick={() => setOpenMenu(openMenu === 'goto' ? null : 'goto')}
          className="hidden md:inline-flex p-1.5 rounded text-ink-2 hover:text-ink hover:bg-fill"
          title="Go to Date / Time"
        >
          <Calendar className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onOpenChartSettings}
          className="p-1.5 rounded text-ink-2 hover:text-ink hover:bg-fill"
          title="Chart Settings"
        >
          <Settings className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          className="hidden sm:inline-flex p-1.5 rounded text-ink-2 hover:text-ink hover:bg-fill"
          title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
        >
          {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>

        <button
          type="button"
          onClick={() => setOpenMenu(openMenu === 'more' ? null : 'more')}
          className="p-1.5 rounded text-ink-2 hover:text-ink hover:bg-fill"
          title="Snapshot, Export/Import & Options"
        >
          <MoreHorizontal className="w-4 h-4" />
        </button>

        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onImportWorkspace(f);
            e.target.value = '';
          }}
        />
      </div>

      {/* Dropdown Menus */}
      {openMenu && (
        <div data-chrome-lock className="fixed inset-0 z-40" onClick={() => setOpenMenu(null)}>
          {openMenu === 'tf' && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute top-14 left-12 sm:left-48 w-64 py-2 rounded-lg bg-elevated border border-line shadow-xl max-h-[75vh] overflow-y-auto"
            >
              <div className="px-3 pb-2 border-b border-line flex items-center gap-1.5">
                <input
                  type="number"
                  min={1}
                  max={999}
                  value={customTfNum}
                  onChange={(e) => setCustomTfNum(e.target.value)}
                  className="w-16 px-2 py-1 text-xs font-mono-tabular rounded border border-line bg-fill text-ink"
                />
                <select
                  value={customTfUnit}
                  onChange={(e) => setCustomTfUnit(e.target.value as 'm' | 'h' | 'd')}
                  className="px-2 py-1 text-xs rounded border border-line bg-fill text-ink"
                >
                  <option value="m">Minutes</option>
                  <option value="h">Hours</option>
                  <option value="d">Days</option>
                </select>
                <button
                  type="button"
                  onClick={() => {
                    const n = parseInt(customTfNum, 10);
                    if (n > 0) {
                      onChangeTimeframe(`${n}${customTfUnit}`);
                      setOpenMenu(null);
                    }
                  }}
                  className="px-2 py-1 rounded bg-accent text-white text-xs font-semibold"
                >
                  Add
                </button>
              </div>
              {onToggleTimeframePanel && (
                <button
                  type="button"
                  onClick={onToggleTimeframePanel}
                  className="flex w-full items-center justify-between border-b border-line px-3 py-2 text-left text-xs text-ink hover:bg-fill"
                >
                  <span>Show favourites on the chart</span>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${showTimeframePanel ? 'bg-accent text-white' : 'bg-fill text-ink-3'}`}>{showTimeframePanel ? 'ON' : 'OFF'}</span>
                </button>
              )}
              {ALL_TIMEFRAMES.map((item) => {
                const isFav = favoriteTimeframes.includes(item.tf);
                return (
                  <div
                    key={item.tf}
                    className={`flex items-center justify-between px-3 py-1.5 text-xs ${
                      activeSlot.timeframe === item.tf
                        ? 'text-accent bg-accent/10 font-semibold'
                        : 'text-ink hover:bg-fill'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onChangeTimeframe(item.tf);
                        setOpenMenu(null);
                      }}
                      className="flex-1 flex items-center justify-between text-left pr-2"
                    >
                      <span>{item.label}</span>
                      <span className="font-mono-tabular text-[11px] opacity-70">{item.tf}</span>
                    </button>
                    <button
                      type="button"
                      title={isFav ? 'Remove from favorites' : 'Pin to top bar'}
                      onClick={() => onToggleFavoriteTimeframe(item.tf)}
                      className={`p-0.5 ${isFav ? 'text-amber-400' : 'text-ink-3 hover:text-amber-400'}`}
                    >
                      <Star className="w-3.5 h-3.5" fill={isFav ? 'currentColor' : 'none'} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {openMenu === 'type' && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute top-14 left-16 sm:left-72 w-60 py-2 rounded-lg bg-elevated border border-line shadow-xl max-h-[75vh] overflow-y-auto"
            >
              {CHART_TYPE_GROUPS.map((grp) => (
                <div key={grp.group} className="mb-1.5 last:mb-0">
                  <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wide text-ink-2">
                    {grp.group}
                  </div>
                  {grp.items.map((ct) => (
                    <button
                      key={ct.id}
                      type="button"
                      onClick={() => {
                        onChangeChartType(ct.id);
                        setOpenMenu(null);
                      }}
                      className={`w-full flex items-center justify-between px-3 py-1.5 text-xs ${
                        activeSlot.chartType === ct.id
                          ? 'text-accent bg-accent/10 font-semibold'
                          : 'text-ink hover:bg-fill'
                      }`}
                    >
                      <span>{ct.label}</span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          )}

          {openMenu === 'layout' && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute top-14 right-4 w-72 p-3 rounded-lg bg-elevated border border-line shadow-xl max-h-[80vh] overflow-y-auto"
            >
              <div className="text-[11px] font-semibold text-ink-2 mb-2">
                Chart Grid Layout
              </div>
              <div className="grid grid-cols-4 gap-1.5 mb-3">
                {LAYOUT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    title={opt.label}
                    onClick={() => {
                      onChangeLayout(opt.id);
                      setOpenMenu(null);
                    }}
                    className={`flex flex-col items-center justify-center p-1.5 rounded border text-[10px] font-mono-tabular transition-colors ${
                      layout === opt.id
                        ? 'border-accent bg-accent/15 text-accent font-semibold'
                        : 'border-line text-ink hover:border-slate-400'
                    }`}
                  >
                    {opt.id}
                  </button>
                ))}
              </div>

              <div className="border-t border-line pt-2.5 mb-2.5">
                <div className="text-[11px] font-semibold text-ink-2 mb-1.5">
                  Sync Across Charts
                </div>
                {(
                  [
                    { key: 'symbol', label: 'Sync Symbol' },
                    { key: 'interval', label: 'Sync Timeframe' },
                    { key: 'crosshair', label: 'Sync Crosshair' },
                    { key: 'time', label: 'Sync Time Range' },
                    { key: 'drawings', label: 'Sync Drawings (Same Symbol)' },
                  ] as const
                ).map((item) => (
                  <label
                    key={item.key}
                    className="flex items-center justify-between py-1 text-xs text-ink cursor-pointer"
                  >
                    <span>{item.label}</span>
                    <input
                      type="checkbox"
                      checked={sync[item.key]}
                      onChange={() => onToggleSync(item.key)}
                      className="accent-accent rounded"
                    />
                  </label>
                ))}
              </div>

              <div className="border-t border-line pt-2.5 space-y-2">
                <div className="text-[11px] font-semibold text-ink-2">
                  Named Layouts
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={layoutName}
                    onChange={(e) => setLayoutName(e.target.value)}
                    placeholder="Layout name..."
                    className="flex-1 px-2 py-1 text-xs rounded border border-line bg-fill text-ink"
                  />
                  <button
                    type="button"
                    disabled={!layoutName.trim()}
                    onClick={() => {
                      onSaveNamedLayout(layoutName.trim());
                      setLayoutName('');
                    }}
                    className="p-1.5 rounded bg-accent text-white disabled:opacity-40"
                    title="Save Named Layout"
                  >
                    <BookmarkPlus className="w-3.5 h-3.5" />
                  </button>
                </div>
                {namedLayouts.map((nl) => (
                  <div
                    key={nl.id}
                    className="flex items-center justify-between px-2 py-1 rounded bg-fill text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onLoadNamedLayout(nl.id);
                        setOpenMenu(null);
                      }}
                      className="flex-1 text-left truncate text-ink hover:text-accent"
                    >
                      {nl.name} ({nl.layout})
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteNamedLayout(nl.id)}
                      className="p-0.5 text-ink-3 hover:text-[#F23645]"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {openMenu === 'goto' && (
            <form
              onClick={(e) => e.stopPropagation()}
              onSubmit={(e) => {
                e.preventDefault();
                if (gotoDate) {
                  onGoToTime(new Date(gotoDate).getTime());
                  setOpenMenu(null);
                }
              }}
              className="absolute top-14 right-16 w-64 p-3 rounded-lg bg-elevated border border-line shadow-xl space-y-2"
            >
              <div className="text-xs font-semibold text-ink">
                Go to Date & Time
              </div>
              <input
                type="datetime-local"
                value={gotoDate}
                onChange={(e) => setGotoDate(e.target.value)}
                className="w-full px-2 py-1.5 text-xs rounded border border-line bg-fill text-ink"
              />
              <button
                type="submit"
                className="w-full py-1.5 rounded bg-accent text-white text-xs font-semibold"
              >
                Jump Chart
              </button>
            </form>
          )}

          {openMenu === 'more' && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute top-14 right-2 w-56 py-1.5 rounded-lg bg-elevated border border-line shadow-xl text-xs"
            >
              <button
                type="button"
                onClick={() => {
                  onOpenAnalysisHub();
                  setOpenMenu(null);
                }}
                className="w-full flex items-center gap-2 px-3 py-2 text-accent font-semibold hover:bg-fill"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                Open Chart Hub (All Tools)
              </button>
              <button
                type="button"
                onClick={() => {
                  onTakeSnapshot();
                  setOpenMenu(null);
                }}
                className="w-full flex items-center gap-2 px-3 py-2 text-ink hover:bg-fill"
              >
                <Camera className="w-3.5 h-3.5" />
                Save Chart PNG Snapshot
              </button>
              <button
                type="button"
                onClick={() => {
                  onExportWorkspace();
                  setOpenMenu(null);
                }}
                className="w-full flex items-center gap-2 px-3 py-2 text-ink hover:bg-fill"
              >
                <Download className="w-3.5 h-3.5" />
                Export Workspace JSON
              </button>
              <button
                type="button"
                onClick={() => {
                  fileInputRef.current?.click();
                  setOpenMenu(null);
                }}
                className="w-full flex items-center gap-2 px-3 py-2 text-ink hover:bg-fill"
              >
                <Upload className="w-3.5 h-3.5" />
                Import Workspace JSON
              </button>
              <button
                type="button"
                onClick={() => {
                  onToggleQuickTrade();
                  setOpenMenu(null);
                }}
                className="w-full flex items-center gap-2 px-3 py-2 text-ink hover:bg-fill md:hidden"
              >
                <Zap className="w-3.5 h-3.5" />
                {showQuickTrade ? 'Hide Quick Trade' : 'Show Quick Trade'}
              </button>
              <button
                type="button"
                onClick={() => {
                  onToggleTheme();
                  setOpenMenu(null);
                }}
                className="w-full flex items-center gap-2 px-3 py-2 text-ink hover:bg-fill sm:hidden"
              >
                {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                {isDark ? 'Light Theme' : 'Dark Theme'}
              </button>
            </div>
          )}
        </div>
      )}
    </header>
  );
};
