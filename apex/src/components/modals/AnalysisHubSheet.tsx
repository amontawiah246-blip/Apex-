import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  BarChart3,
  Bell,
  BookmarkPlus,
  Camera,
  CandlestickChart,
  Code2,
  Download,
  FileSpreadsheet,
  FolderOpen,
  Gauge,
  GitCompare,
  Grid,
  Info,
  Layers,
  LayoutGrid,
  PlayCircle,
  Send,
  Settings,
  Trash2,
  Wallet,
  X,
  Database,
} from 'lucide-react';
import { setToolbarAutoHide, useToolbarAutoHide } from '../../ui/chromeAutoHide';
import { Switch } from '../../ui/IndicatorSettingsSheet';
import type { ChartSlotConfig, ChartType, LayoutMode, NamedLayout, SyncOptions } from '../../types/trading';

interface AnalysisHubSheetProps {
  open: boolean;
  activeSlot: ChartSlotConfig;
  layout: LayoutMode;
  sync: SyncOptions;
  namedLayouts: NamedLayout[];
  replayActive: boolean;
  onClose: () => void;
  onChangeLayout: (layout: LayoutMode) => void;
  onToggleSync: (key: keyof SyncOptions) => void;
  onSaveNamedLayout: (name: string) => void;
  onLoadNamedLayout: (id: string) => void;
  onDeleteNamedLayout: (id: string) => void;
  onOpenSettings: () => void;
  onOpenPaperBroker: () => void;
  onOpenIndicators: () => void;
  onOpenCompare: () => void;
  onOpenAlerts: () => void;
  onToggleReplay: () => void;
  onChangeChartType: (ct: ChartType) => void;
  onOpenObjectTree: () => void;
  onOpenSymbolInfo: (tab?: 'overview' | 'technicals' | 'specs') => void;
  onOpenPineEditor: () => void;
  onOpenScreener: () => void;
  onOpenHeatmap: () => void;
  onTakeSnapshot: () => void;
  onExportCsv: () => void;
  onOpenHistory?: () => void;
  onPublishIdea: () => void;
  quickTrade: boolean;
  invertScale: boolean;
  onToggleQuickTrade: () => void;
  onUpdateSlot: (patch: Partial<ChartSlotConfig>) => void;
  onToggleInvert: () => void;
  onGoToTime: (timeMs: number) => void;
}

const CHART_TYPE_SHORT: { id: ChartType; label: string }[] = [
  { id: 'candles', label: 'Candles' },
  { id: 'hollow', label: 'Hollow Candles' },
  { id: 'heikin_ashi', label: 'Heikin Ashi' },
  { id: 'ohlc', label: 'Bars (OHLC)' },
  { id: 'line', label: 'Line' },
  { id: 'area', label: 'Area' },
  { id: 'baseline', label: 'Baseline' },
  { id: 'renko', label: 'Renko' },
  { id: 'kagi', label: 'Kagi' },
  { id: 'volume_footprint', label: 'Volume Footprint' },
  { id: 'session_vp', label: 'Session Volume Profile' },
  { id: 'tpo', label: 'TPO Profile' },
];

const LAYOUT_GRID_OPTIONS: LayoutMode[] = ['1x1', '1x2', '2x1', '1+2', '3x1', '2x2', '2x3', '4x2'];

export const AnalysisHubSheet: React.FC<AnalysisHubSheetProps> = ({
  open,
  activeSlot,
  layout,
  sync,
  namedLayouts,
  replayActive,
  onClose,
  onChangeLayout,
  onToggleSync,
  onSaveNamedLayout,
  onLoadNamedLayout,
  onDeleteNamedLayout,
  onOpenSettings,
  onOpenPaperBroker,
  onOpenIndicators,
  onOpenCompare,
  onOpenAlerts,
  onToggleReplay,
  onChangeChartType,
  onOpenObjectTree,
  onOpenSymbolInfo,
  onOpenPineEditor,
  onOpenScreener,
  onOpenHeatmap,
  onTakeSnapshot,
  onExportCsv,
  onOpenHistory,
  onPublishIdea,
  quickTrade,
  invertScale,
  onToggleQuickTrade,
  onUpdateSlot,
  onToggleInvert,
  onGoToTime,
}) => {
  const autoHide = useToolbarAutoHide();
  const [subPanel, setSubPanel] = useState<'main' | 'layouts' | 'chartTypes'>('main');
  const [layoutName, setLayoutName] = useState('');

  const closeAnd = (fn: () => void) => {
    onClose();
    fn();
  };

  const tileCls =
    'flex flex-col items-center justify-center gap-2 rounded-2xl p-3.5 min-h-[82px] bg-surface shadow-card text-ink hover:bg-fill text-center';

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="ui-scrim fixed inset-0 z-50 flex flex-col justify-end min-[600px]:items-center min-[600px]:justify-center min-[600px]:p-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
        >
          <motion.div
            onClick={(e) => e.stopPropagation()}
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            transition={{ type: 'spring', damping: 30, stiffness: 320 }}
            className="ui-sheet ui-sheet-auto flex flex-col w-full max-h-[84vh] min-[600px]:max-w-lg bg-sheet overflow-hidden"
          >
            {/* Header */}
            <div data-sheet-handle className="flex items-center justify-between px-5 pt-4 pb-3">
              <div className="flex items-center gap-2">
                {subPanel !== 'main' && (
                  <button
                    type="button"
                    onClick={() => setSubPanel('main')}
                    className="text-xs font-semibold text-accent px-2 py-1 rounded-lg bg-accent/10"
                  >
                    ← Back
                  </button>
                )}
                <h2 className="font-display text-lg font-bold text-ink">
                  {subPanel === 'layouts'
                    ? 'Layouts & Sync'
                    : subPanel === 'chartTypes'
                    ? 'Chart Type'
                    : 'Analysis hub'}
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                data-sheet-close
                className="ui-close"
              >
                <X className="w-4 h-4" strokeWidth={2.6} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto overscroll-contain p-5 space-y-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
              {subPanel === 'main' && (
                <>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoHide}
                    onClick={() => setToolbarAutoHide(!autoHide)}
                    className="flex w-full items-center justify-between gap-3 ui-card !rounded-2xl px-4 py-3.5 text-left text-[15px] text-ink"
                  >
                    Auto-hide toolbars while analysing
                    <Switch on={autoHide} />
                  </button>

                  {/* Top Layout & Settings Strip */}
                  <div className="grid grid-cols-3 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setSubPanel('layouts')}
                      className={tileCls}
                    >
                      <LayoutGrid className="w-5 h-5 text-accent" />
                      <span className="text-[12px] font-medium">Layouts ({layout})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => closeAnd(onOpenSettings)}
                      className={tileCls}
                    >
                      <Settings className="w-5 h-5 text-ink" />
                      <span className="text-[12px] font-medium">Chart settings</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => closeAnd(onTakeSnapshot)}
                      className={tileCls}
                    >
                      <Camera className="w-5 h-5 text-[#089981]" />
                      <span className="text-[12px] font-medium">Save PNG</span>
                    </button>
                  </div>

                  {/* Primary Broker / Paper Trade CTA */}
                  <button
                    type="button"
                    onClick={() => closeAnd(onOpenPaperBroker)}
                    className="w-full py-3 px-4 rounded-2xl bg-accent hover:bg-accent-strong text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-md shadow-accent/20"
                  >
                    <Wallet className="w-4 h-4" />
                    Trade on Paper Broker ({activeSlot.displayName})
                  </button>

                  {/* TOOLS Section */}
                  <div>
                    <div className="ui-section">
                      Tools
                    </div>
                    <div className="grid grid-cols-3 gap-2.5">
                      <button type="button" onClick={() => closeAnd(onOpenIndicators)} className={tileCls}>
                        <Activity className="w-5 h-5 text-accent" />
                        <span className="text-[12px] font-medium">Indicators</span>
                      </button>
                      <button type="button" onClick={() => closeAnd(onOpenCompare)} className={tileCls}>
                        <GitCompare className="w-5 h-5 text-purple-500" />
                        <span className="text-[12px] font-medium">Compare</span>
                      </button>
                      <button type="button" onClick={() => closeAnd(onOpenAlerts)} className={tileCls}>
                        <Bell className="w-5 h-5 text-amber-500" />
                        <span className="text-[12px] font-medium">Alerts</span>
                      </button>
                      <button type="button" onClick={() => closeAnd(onToggleReplay)} className={tileCls}>
                        <PlayCircle className={`w-5 h-5 ${replayActive ? 'text-[#089981]' : 'text-accent'}`} />
                        <span className="text-[12px] font-medium">{replayActive ? 'Exit Replay' : 'Bar Replay'}</span>
                      </button>
                      <button type="button" onClick={() => setSubPanel('chartTypes')} className={tileCls}>
                        <CandlestickChart className="w-5 h-5 text-[#089981]" />
                        <span className="text-[12px] font-medium">Chart type</span>
                      </button>
                      <button type="button" onClick={() => closeAnd(onOpenObjectTree)} className={tileCls}>
                        <Layers className="w-5 h-5 text-cyan-500" />
                        <span className="text-[12px] font-medium">Object Tree</span>
                      </button>
                    </div>
                  </div>

                  {/* CHART VIEW Section */}
                  <div>
                    <div className="ui-section">
                      Chart view
                    </div>
                    <div className="grid grid-cols-3 gap-2.5">
                      {[
                        {
                          label: 'Volume profile',
                          on: Boolean(activeSlot.showVPVR),
                          run: () => onUpdateSlot({ showVPVR: !activeSlot.showVPVR }),
                        },
                        {
                          label: 'Percent scale',
                          on: activeSlot.priceScaleMode === 'percent',
                          run: () =>
                            onUpdateSlot({
                              priceScaleMode: activeSlot.priceScaleMode === 'percent' ? 'normal' : 'percent',
                            }),
                        },
                        {
                          label: 'Indexed to 100',
                          on: activeSlot.priceScaleMode === 'indexed100',
                          run: () =>
                            onUpdateSlot({
                              priceScaleMode:
                                activeSlot.priceScaleMode === 'indexed100' ? 'normal' : 'indexed100',
                            }),
                        },
                        { label: 'Invert scale', on: invertScale, run: onToggleInvert },
                        { label: 'Quick trade', on: quickTrade, run: onToggleQuickTrade },
                      ].map((t) => (
                        <button
                          key={t.label}
                          type="button"
                          aria-pressed={t.on}
                          onClick={() => closeAnd(t.run)}
                          className={`${tileCls} ${t.on ? 'ring-2 ring-accent' : ''}`}
                        >
                          <span className="text-[12px] font-medium">{t.label}</span>
                        </button>
                      ))}
                      <label className={`${tileCls} ui-datetile col-span-3 !min-h-0 !flex-row !justify-between cursor-pointer`}>
                        <span className="text-[12px] font-medium">Go to date</span>
                        <input
                          type="date"
                          aria-label="Go to date"
                          className="rounded-lg border-0 bg-fill px-3 py-1.5 text-[10px] text-ink"
                          onChange={(e) => {
                            const ms = Date.parse(e.target.value);
                            if (Number.isFinite(ms)) closeAnd(() => onGoToTime(ms));
                          }}
                        />
                      </label>
                    </div>
                  </div>

                  {/* INFO Section */}
                  <div>
                    <div className="ui-section">
                      Info & Analysis
                    </div>
                    <div className="grid grid-cols-2 gap-2.5">
                      <button type="button" onClick={() => closeAnd(() => onOpenSymbolInfo('overview'))} className={tileCls}>
                        <Info className="w-5 h-5 text-accent" />
                        <span className="text-[12px] font-medium">Symbol details</span>
                      </button>
                      <button type="button" onClick={() => closeAnd(() => onOpenSymbolInfo('technicals'))} className={tileCls}>
                        <Gauge className="w-5 h-5 text-[#089981]" />
                        <span className="text-[12px] font-medium">Technicals rating</span>
                      </button>
                    </div>
                  </div>

                  {/* MORE Section */}
                  <div>
                    <div className="ui-section">
                      More
                    </div>
                    <div className="grid grid-cols-3 gap-2.5">
                      <button type="button" onClick={() => closeAnd(onOpenPineEditor)} className={tileCls}>
                        <Code2 className="w-5 h-5 text-purple-400" />
                        <span className="text-[12px] font-medium">Pine Editor</span>
                      </button>
                      <button type="button" onClick={() => closeAnd(onOpenScreener)} className={tileCls}>
                        <BarChart3 className="w-5 h-5 text-accent" />
                        <span className="text-[12px] font-medium">Screener</span>
                      </button>
                      <button type="button" onClick={() => closeAnd(onOpenHeatmap)} className={tileCls}>
                        <Grid className="w-5 h-5 text-[#089981]" />
                        <span className="text-[12px] font-medium">Heatmap</span>
                      </button>
                      <button type="button" onClick={() => closeAnd(onExportCsv)} className={tileCls}>
                        <FileSpreadsheet className="w-5 h-5 text-emerald-500" />
                        <span className="text-[12px] font-medium">Export CSV</span>
                      </button>
                      {onOpenHistory && (
                        <button type="button" onClick={() => closeAnd(onOpenHistory)} className={tileCls}>
                          <Database className="w-5 h-5 text-[#0a84ff]" />
                          <span className="text-[12px] font-medium">Historical data</span>
                        </button>
                      )}
                      <button type="button" onClick={() => closeAnd(onPublishIdea)} className={tileCls}>
                        <Send className="w-5 h-5 text-accent" />
                        <span className="text-[12px] font-medium">Save Idea</span>
                      </button>
                    </div>
                  </div>
                </>
              )}

              {subPanel === 'chartTypes' && (
                <div className="grid grid-cols-2 gap-2">
                  {CHART_TYPE_SHORT.map((ct) => (
                    <button
                      key={ct.id}
                      type="button"
                      onClick={() => {
                        onChangeChartType(ct.id);
                        onClose();
                      }}
                      className={`p-3 rounded-xl border text-left text-xs font-semibold transition-colors ${
                        activeSlot.chartType === ct.id
                          ? 'border-accent bg-accent/12 text-accent'
                          : 'border-line text-ink'
                      }`}
                    >
                      {ct.label}
                    </button>
                  ))}
                </div>
              )}

              {subPanel === 'layouts' && (
                <div className="space-y-4">
                  <div>
                    <div className="ui-section">Multi-Chart Grid</div>
                    <div className="grid grid-cols-4 gap-2">
                      {LAYOUT_GRID_OPTIONS.map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => onChangeLayout(m)}
                          className={`py-2.5 rounded-xl border font-mono-tabular text-xs font-semibold ${
                            layout === m
                              ? 'border-accent bg-accent/15 text-accent'
                              : 'border-line text-ink'
                          }`}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="ui-section">Sync Across Charts</div>
                    <div className="space-y-1">
                      {(
                        [
                          { key: 'symbol', label: 'Symbol' },
                          { key: 'interval', label: 'Interval (Timeframe)' },
                          { key: 'crosshair', label: 'Crosshair' },
                          { key: 'time', label: 'Time' },
                          { key: 'drawings', label: 'Drawings (Same Symbol)' },
                        ] as const
                      ).map((item) => (
                        <label
                          key={item.key}
                          className="flex items-center justify-between py-2 px-3 rounded-xl bg-fill text-xs font-medium cursor-pointer"
                        >
                          <span>{item.label}</span>
                          <input
                            type="checkbox"
                            checked={sync[item.key]}
                            onChange={() => onToggleSync(item.key)}
                            className="accent-accent w-4 h-4"
                          />
                        </label>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="ui-section">Saved Named Layouts</div>
                    <div className="flex gap-2 mb-2">
                      <input
                        type="text"
                        value={layoutName}
                        onChange={(e) => setLayoutName(e.target.value)}
                        placeholder="Layout name..."
                        className="flex-1 px-3 py-2 rounded-xl border border-line bg-fill text-xs"
                      />
                      <button
                        type="button"
                        disabled={!layoutName.trim()}
                        onClick={() => {
                          onSaveNamedLayout(layoutName.trim());
                          setLayoutName('');
                        }}
                        className="px-3 py-2 rounded-xl bg-accent text-white text-xs font-semibold disabled:opacity-40 flex items-center gap-1"
                      >
                        <BookmarkPlus className="w-3.5 h-3.5" /> Save
                      </button>
                    </div>
                    <div className="space-y-1.5">
                      {namedLayouts.map((nl) => (
                        <div
                          key={nl.id}
                          className="flex items-center justify-between px-3 py-2 rounded-xl bg-fill text-xs"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              onLoadNamedLayout(nl.id);
                              onClose();
                            }}
                            className="flex-1 text-left font-medium text-ink flex items-center gap-2"
                          >
                            <FolderOpen className="w-3.5 h-3.5 text-accent" />
                            {nl.name} ({nl.layout})
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteNamedLayout(nl.id)}
                            className="p-1 text-ink-3 hover:text-[#F23645]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
