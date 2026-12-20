import React, { useRef, useState } from 'react';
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
  LayoutGrid,
  Maximize2,
  Menu,
  Moon,
  MoreHorizontal,
  PlayCircle,
  Plus,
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
import { APEX_LOGO_DARK_BG_URI, APEX_LOGO_LIGHT_BG_URI } from '../../utils/apexLogo';
import { providerLabel } from '../../services/brokerApi';
import { AiSparkle } from '../ai/AiSparkle';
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
  const [openMenu, setOpenMenu] = useState<'brand' | 'tf' | 'type' | 'layout' | 'goto' | 'more' | null>(null);
  const [customTfNum, setCustomTfNum] = useState('45');
  const [customTfUnit, setCustomTfUnit] = useState<'m' | 'h' | 'd'>('m');
  const [layoutName, setLayoutName] = useState('');
  const [gotoDate, setGotoDate] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const btnCls =
    'inline-flex h-[34px] items-center gap-1 px-2 text-[12.5px] font-medium rounded text-ink hover:bg-fill transition-colors whitespace-nowrap shrink-0';
  const iconBtnCls =
    'inline-flex h-[34px] w-[34px] items-center justify-center rounded text-ink-2 hover:text-ink hover:bg-fill transition-colors shrink-0 disabled:opacity-30';

  const quickTfs = favoriteTimeframes.includes(activeSlot.timeframe)
    ? favoriteTimeframes
    : [...favoriteTimeframes, activeSlot.timeframe];

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen?.();
    else void document.documentElement.requestFullscreen?.().catch(() => {});
  };

  return (
    <header
      data-testid="top-toolbar"
      className={`relative z-30 h-[44px] w-full shrink-0 flex items-center justify-between gap-1 border-b border-line bg-surface px-1.5 select-none ${
        hiddenOnMobile ? 'max-[599px]:hidden' : ''
      }`}
    >
      {/* Left TradingView Chart Controls Strip */}
      <div className="flex items-center gap-0.5 min-w-0 flex-1 overflow-x-auto no-scrollbar">
        {/* ApexChart Logo & Workspace Menu */}
        <button
          type="button"
          aria-label="ApexChart workspace menu"
          title="Workspace Menu"
          onClick={() => setOpenMenu(openMenu === 'brand' ? null : 'brand')}
          className="inline-flex h-[34px] items-center gap-1.5 px-2 rounded hover:bg-fill shrink-0"
        >
          <img
            src={isDark ? APEX_LOGO_DARK_BG_URI : APEX_LOGO_LIGHT_BG_URI}
            alt="ApexChart"
            className="h-5 w-auto"
          />
          <span className="hidden min-[1600px]:inline font-display font-bold text-[13px] tracking-tight text-ink whitespace-nowrap">
            ApexChart
          </span>
          <Menu className="w-3.5 h-3.5 text-ink-2" />
        </button>

        <div className="tv-sep mx-1" />

        {/* Symbol Search Trigger */}
        <button
          type="button"
          data-testid="symbol-search-trigger"
          onClick={onOpenSymbolSearch}
          title="Search Symbols (Ctrl+K)"
          className="inline-flex h-[34px] items-center gap-1.5 px-2.5 text-[13px] font-bold rounded hover:bg-fill text-ink transition-colors whitespace-nowrap shrink-0"
        >
          <Search className="w-3.5 h-3.5 text-ink-2 shrink-0" />
          <span>{tvTicker(activeSlot.symbol)}</span>
          <span className="hidden xl:inline text-[11px] font-normal text-ink-2">
            {providerLabel(activeSlot.provider)}
          </span>
        </button>

        {/* Compare Symbol (+) */}
        <button
          type="button"
          onClick={onOpenCompare}
          title="Compare or Add Symbol"
          aria-label="Compare or add symbol"
          className={iconBtnCls}
        >
          <Plus className="w-4 h-4" />
        </button>

        <div className="tv-sep mx-1" />

        {/* Timeframe Quick Strip + All Timeframes Menu */}
        <div className="flex items-center gap-0.5 shrink-0">
          {quickTfs.slice(0, 7).map((tf, idx) => (
            <button
              key={tf}
              type="button"
              onClick={() => onChangeTimeframe(tf)}
              className={`h-[34px] px-2 text-[12.5px] font-mono-tabular rounded transition-colors whitespace-nowrap shrink-0 ${
                tf === activeSlot.timeframe
                  ? 'inline-flex items-center'
                  : idx > 3
                  ? 'hidden xl:inline-flex items-center'
                  : idx > 1
                  ? 'hidden lg:inline-flex items-center'
                  : 'inline-flex items-center'
              } ${
                activeSlot.timeframe === tf
                  ? 'text-accent bg-[var(--tv-active-bg)] font-semibold'
                  : 'text-ink hover:bg-fill'
              }`}
            >
              {tf}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setOpenMenu(openMenu === 'tf' ? null : 'tf')}
            title="All & Custom Timeframes"
            aria-label="More timeframes"
            className="inline-flex h-[34px] w-[28px] items-center justify-center rounded text-ink-2 hover:text-ink hover:bg-fill shrink-0"
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="tv-sep mx-1" />

        {/* Chart Type Selector */}
        <button
          type="button"
          onClick={() => setOpenMenu(openMenu === 'type' ? null : 'type')}
          className={btnCls}
          title="Chart Style"
          aria-label="Chart style"
        >
          <CandlestickChart className="w-4 h-4 text-ink" />
          <span className="hidden min-[1520px]:inline">
            {ALL_CHART_TYPES.find((c) => c.id === activeSlot.chartType)?.label || 'Candles'}
          </span>
          <ChevronDown className="w-3 h-3 text-ink-2" />
        </button>

        <div className="tv-sep mx-1 hidden lg:block" />

        {/* Indicators */}
        <button type="button" onClick={onOpenIndicators} className={`hidden sm:inline-flex ${btnCls}`} title="Indicators, Metrics & Strategies" aria-label="Indicators">
          <Activity className="w-4 h-4 text-ink-2" />
          <span className="hidden xl:inline">Indicators</span>
        </button>

        {/* Alerts */}
        <button type="button" onClick={onOpenAlertModal} className={`hidden lg:inline-flex ${btnCls}`} title="Create Alert" aria-label="Create Alert">
          <Bell className="w-4 h-4 text-ink-2" />
          <span className="hidden xl:inline">Alert</span>
        </button>

        {/* Bar Replay */}
        <button
          type="button"
          data-testid="replay-toggle"
          onClick={onToggleReplay}
          className={`hidden lg:inline-flex h-[34px] items-center gap-1.5 px-2 text-[12.5px] font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
            replayActive
              ? 'bg-accent text-white hover:bg-accent-strong'
              : 'hover:bg-fill text-ink'
          }`}
          title="Bar Replay"
          aria-label="Bar Replay"
        >
          <PlayCircle className="w-4 h-4" />
          <span className="hidden xl:inline">Replay</span>
        </button>

        <div className="tv-sep mx-1 hidden xl:block" />

        {/* Technicals & Quick Trade */}
        <button
          type="button"
          onClick={onOpenTechnicals}
          className={`hidden xl:inline-flex ${btnCls}`}
          title="Technicals, Gauges & Pivot Levels"
        >
          <Gauge className="w-4 h-4 text-[#089981]" />
          <span className="hidden min-[1680px]:inline">Technicals</span>
        </button>

        <button
          type="button"
          onClick={onToggleQuickTrade}
          className={`hidden xl:inline-flex h-[34px] items-center gap-1 px-2 text-[12.5px] font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
            showQuickTrade
              ? 'text-[#089981] bg-[#089981]/12'
              : 'text-ink-2 hover:text-ink hover:bg-fill'
          }`}
          title="Toggle Quick One-Click Paper Buy/Sell Buttons"
        >
          <Zap className="w-4 h-4" />
          <span className="hidden min-[1680px]:inline">Trade</span>
        </button>

        {onOpenAi && <AiSparkle onClick={onOpenAi} size={28} className="hidden lg:inline-flex ml-1 shrink-0" />}
      </div>

      {/* Right TradingView Controls Zone */}
      <div className="flex items-center gap-0.5 shrink-0">
        <button
          type="button"
          disabled={!canUndo}
          onClick={onUndo}
          title="Undo (Ctrl+Z)"
          aria-label="Undo"
          className={iconBtnCls}
        >
          <Undo2 className="w-4 h-4" />
        </button>
        <button
          type="button"
          disabled={!canRedo}
          onClick={onRedo}
          title="Redo (Ctrl+Y)"
          aria-label="Redo"
          className={iconBtnCls}
        >
          <Redo2 className="w-4 h-4" />
        </button>

        <div className="tv-sep mx-1" />

        {/* Multi-Chart Layout & Named Layouts */}
        <button
          type="button"
          data-testid="layout-menu-trigger"
          onClick={() => setOpenMenu(openMenu === 'layout' ? null : 'layout')}
          className={btnCls}
          title="Multi-Chart Layout & Sync"
        >
          <LayoutGrid className="w-4 h-4 text-ink" />
          <span className="hidden sm:inline font-mono-tabular text-[12px]">{layout}</span>
          <ChevronDown className="w-3 h-3 text-ink-2" />
        </button>

        <button
          type="button"
          onClick={() => setOpenMenu(openMenu === 'goto' ? null : 'goto')}
          className={`hidden xl:inline-flex ${iconBtnCls}`}
          title="Go to Date / Time"
          aria-label="Go to date"
        >
          <Calendar className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onOpenChartSettings}
          className={iconBtnCls}
          title="Chart Settings"
          aria-label="Chart settings"
        >
          <Settings className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={toggleFullscreen}
          className={`hidden lg:inline-flex ${iconBtnCls}`}
          title="Fullscreen"
          aria-label="Fullscreen"
        >
          <Maximize2 className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onTakeSnapshot}
          className={`hidden lg:inline-flex ${iconBtnCls}`}
          title="Take Chart Snapshot (PNG)"
          aria-label="Take snapshot"
        >
          <Camera className="w-4 h-4" />
        </button>

        <button
          type="button"
          data-testid="theme-toggle"
          onClick={onToggleTheme}
          className={iconBtnCls}
          title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          aria-label={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
        >
          {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>

        <button
          type="button"
          onClick={() => setOpenMenu(openMenu === 'more' ? null : 'more')}
          className={iconBtnCls}
          title="More Actions"
          aria-label="More actions"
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
        <div className="fixed inset-0 z-40" onClick={() => setOpenMenu(null)}>
          {openMenu === 'brand' && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute top-[46px] left-1.5 w-60 py-1.5 rounded-md bg-elevated border border-line shadow-float text-xs"
            >
              <div className="px-3 py-1.5 border-b border-line">
                <div className="font-display font-bold text-sm text-ink">ApexChart</div>
                <div className="text-[11px] text-ink-2">TradingView-style Charting Terminal</div>
              </div>
              <button
                type="button"
                onClick={() => {
                  onOpenAnalysisHub();
                  setOpenMenu(null);
                }}
                className="w-full flex items-center gap-2 px-3 py-2 text-ink hover:bg-fill"
              >
                <LayoutGrid className="w-3.5 h-3.5 text-accent" />
                Analysis Hub (All Tools)
              </button>
              <button
                type="button"
                onClick={() => {
                  onOpenChartSettings();
                  setOpenMenu(null);
                }}
                className="w-full flex items-center gap-2 px-3 py-2 text-ink hover:bg-fill"
              >
                <Settings className="w-3.5 h-3.5 text-ink-2" />
                Chart Settings
              </button>
              <button
                type="button"
                onClick={() => {
                  onToggleTheme();
                  setOpenMenu(null);
                }}
                className="w-full flex items-center gap-2 px-3 py-2 text-ink hover:bg-fill"
              >
                {isDark ? <Sun className="w-3.5 h-3.5 text-ink-2" /> : <Moon className="w-3.5 h-3.5 text-ink-2" />}
                {isDark ? 'Light Theme' : 'Dark Theme'}
              </button>
              <div className="my-1 border-t border-line" />
              <button
                type="button"
                onClick={() => {
                  onExportWorkspace();
                  setOpenMenu(null);
                }}
                className="w-full flex items-center gap-2 px-3 py-2 text-ink hover:bg-fill"
              >
                <Download className="w-3.5 h-3.5 text-ink-2" />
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
                <Upload className="w-3.5 h-3.5 text-ink-2" />
                Import Workspace JSON
              </button>
              <div className="my-1 border-t border-line px-3 py-1.5 text-[10.5px] text-ink-3 leading-snug">
                Charts powered by TradingView Lightweight Charts (Apache-2.0).
              </div>
            </div>
          )}

          {openMenu === 'tf' && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute top-[46px] left-12 sm:left-44 w-64 py-2 rounded-md bg-elevated border border-line shadow-float max-h-[75vh] overflow-y-auto"
            >
              <div className="px-3 pb-2 border-b border-line flex items-center gap-1.5">
                <input
                  type="number"
                  min={1}
                  max={999}
                  value={customTfNum}
                  onChange={(e) => setCustomTfNum(e.target.value)}
                  className="w-16 px-2 py-1 text-xs font-mono-tabular rounded border border-line bg-surface text-ink"
                />
                <select
                  value={customTfUnit}
                  onChange={(e) => setCustomTfUnit(e.target.value as 'm' | 'h' | 'd')}
                  className="px-2 py-1 text-xs rounded border border-line bg-surface text-ink"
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
                  className="px-2.5 py-1 rounded bg-accent hover:bg-accent-strong text-white text-xs font-semibold"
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
                  <span>Show favourites strip on chart</span>
                  <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${showTimeframePanel ? 'bg-accent text-white' : 'bg-fill text-ink-2'}`}>
                    {showTimeframePanel ? 'ON' : 'OFF'}
                  </span>
                </button>
              )}
              {ALL_TIMEFRAMES.map((item) => {
                const isFav = favoriteTimeframes.includes(item.tf);
                return (
                  <div
                    key={item.tf}
                    className={`flex items-center justify-between px-3 py-1.5 text-xs ${
                      activeSlot.timeframe === item.tf
                        ? 'text-accent bg-[var(--tv-active-bg)] font-semibold'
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
                      className={`p-0.5 ${isFav ? 'text-accent' : 'text-ink-3 hover:text-accent'}`}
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
              className="absolute top-[46px] left-16 sm:left-80 w-60 py-2 rounded-md bg-elevated border border-line shadow-float max-h-[75vh] overflow-y-auto"
            >
              {CHART_TYPE_GROUPS.map((grp) => (
                <div key={grp.group} className="mb-1.5 last:mb-0">
                  <div className="px-3 py-1 text-[10.5px] font-semibold uppercase tracking-wide text-ink-3">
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
                          ? 'text-accent bg-[var(--tv-active-bg)] font-semibold'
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
              className="absolute top-[46px] right-2 w-72 p-3 rounded-md bg-elevated border border-line shadow-float max-h-[80vh] overflow-y-auto"
            >
              <div className="text-[11px] font-semibold text-ink-2 mb-2">Chart Grid Layout</div>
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
                    className={`flex flex-col items-center justify-center h-9 rounded border text-[11px] font-mono-tabular transition-colors ${
                      layout === opt.id
                        ? 'border-accent bg-[var(--tv-active-bg)] text-accent font-semibold'
                        : 'border-line text-ink hover:border-ink-3'
                    }`}
                  >
                    {opt.id}
                  </button>
                ))}
              </div>

              <div className="border-t border-line pt-2.5 mb-2.5">
                <div className="text-[11px] font-semibold text-ink-2 mb-1.5">Sync Across Charts</div>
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
                    />
                  </label>
                ))}
              </div>

              <div className="border-t border-line pt-2.5 space-y-2">
                <div className="text-[11px] font-semibold text-ink-2">Named Layouts</div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={layoutName}
                    onChange={(e) => setLayoutName(e.target.value)}
                    placeholder="Layout name..."
                    className="flex-1 px-2 py-1 text-xs rounded border border-line bg-surface text-ink"
                  />
                  <button
                    type="button"
                    disabled={!layoutName.trim()}
                    onClick={() => {
                      onSaveNamedLayout(layoutName.trim());
                      setLayoutName('');
                    }}
                    className="p-1.5 rounded bg-accent hover:bg-accent-strong text-white disabled:opacity-40"
                    title="Save Named Layout"
                  >
                    <BookmarkPlus className="w-3.5 h-3.5" />
                  </button>
                </div>
                {namedLayouts.map((nl) => (
                  <div
                    key={nl.id}
                    className="flex items-center justify-between px-2 py-1.5 rounded bg-fill text-xs"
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
              className="absolute top-[46px] right-12 w-64 p-3 rounded-md bg-elevated border border-line shadow-float space-y-2"
            >
              <div className="text-xs font-semibold text-ink">Go to Date & Time</div>
              <input
                type="datetime-local"
                value={gotoDate}
                onChange={(e) => setGotoDate(e.target.value)}
                className="w-full px-2 py-1.5 text-xs rounded border border-line bg-surface text-ink"
              />
              <button
                type="submit"
                className="w-full py-1.5 rounded bg-accent hover:bg-accent-strong text-white text-xs font-semibold"
              >
                Jump Chart
              </button>
            </form>
          )}

          {openMenu === 'more' && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute top-[46px] right-1.5 w-56 py-1.5 rounded-md bg-elevated border border-line shadow-float text-xs"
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
                Analysis Hub (All Tools)
              </button>
              <button
                type="button"
                onClick={() => {
                  onOpenTechnicals();
                  setOpenMenu(null);
                }}
                className="w-full flex items-center gap-2 px-3 py-2 text-ink hover:bg-fill xl:hidden"
              >
                <Gauge className="w-3.5 h-3.5 text-[#089981]" />
                Technicals & Pivots
              </button>
              <button
                type="button"
                onClick={() => {
                  onToggleQuickTrade();
                  setOpenMenu(null);
                }}
                className="w-full flex items-center gap-2 px-3 py-2 text-ink hover:bg-fill lg:hidden"
              >
                <Zap className="w-3.5 h-3.5" />
                {showQuickTrade ? 'Hide Quick Trade' : 'Show Quick Trade'}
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
                  toggleFullscreen();
                  setOpenMenu(null);
                }}
                className="w-full flex items-center gap-2 px-3 py-2 text-ink hover:bg-fill lg:hidden"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                Toggle Fullscreen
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
            </div>
          )}
        </div>
      )}
    </header>
  );
};
