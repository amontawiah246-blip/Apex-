import React, { useEffect, useMemo, useRef, useState } from 'react';
import { providerLabel } from '../../services/brokerApi';
import {
  BarChart2,
  ChevronDown,
  ChevronUp,
  ChevronsRight,
  Copy,
  Layers,
  MoreHorizontal,
  Trash2,
  Eye,
  EyeOff,
  RotateCcw,
  Settings2,
  SlidersHorizontal,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { BottomSheet, SheetButton } from '../../ui/BottomSheet';
import { getDataSource } from '../../services/marketDataAdapter';
import { timeframeToMs } from '../../utils/format';
import { buildReplayBars, intrabarSupported, lastIndexAtOrBefore } from '../../utils/replay';
import { IndicatorSettingsSheet } from '../../ui/IndicatorSettingsSheet';
import type {
  AnchorPoint,
  Bar,
  ChartSettings,
  ChartSlotConfig,
  ConnectionStatus,
  CursorMode,
  CustomScript,
  DrawingObject,
  DrawingTemplate,
  DrawingToolType,
  IndicatorInstance,
  PaperOrder,
  PaperPosition,
  PineExecutionResult,
  PriceAlert,
} from '../../types/trading';
import { useChartData } from '../../hooks/useChartData';
import { runPine } from '../../engine/pineRun';
import { DrawingEditor } from './DrawingEditor';
import { getDefaultStyle, rememberLook } from './drawingDefaults';
import { formatCompactNumber, formatPrice, formatSignedPercent } from '../../utils/format';
import type {
  SubPaneLayoutInfo,
  ChartCanvasHandle,
  SyncedCrosshairPayload,
} from './chartTypes';
import { LightweightChartCanvas } from './LightweightChartCanvas';
import { chartCapabilities } from './chartCapabilities';
import { tvDescription, tvTicker } from '../../utils/symbolNames';

interface ChartPaneProps {
  slot: ChartSlotConfig;
  isActive: boolean;
  isDark: boolean;
  activeTool: DrawingToolType;
  cursorMode: CursorMode;
  magnetStrength: 'off' | 'weak' | 'strong';
  snapToIndicators: boolean;
  stayInDrawingMode: boolean;
  drawingsLocked: boolean;
  drawingsHidden: boolean;
  chartSettings: ChartSettings;
  customScripts: CustomScript[];
  onToggleScript?: (scriptId: string) => void;
  onEditScript?: (scriptId: string) => void;
  onOpenScriptSettings?: (scriptId: string) => void;
  onDeleteScript?: (scriptId: string) => void;
  /** Double tap on a long/short position drawing: open its trade setup. */
  onOpenPositionTrade?: (drawingId: string) => void;
  /** Asks the pane to open the normal style window of a drawing. */
  styleRequest?: { id: string; count: number } | null;
  onPineResults?: (slotId: string, results: PineExecutionResult[]) => void;
  positions: PaperPosition[];
  orders: PaperOrder[];
  alerts: PriceAlert[];
  syncedCrosshair: SyncedCrosshairPayload | null;
  syncedTimeWindow?: { sourceSlotId: string; barWidth: number; rightOffset: number } | null;
  replayPickingStart: boolean;
  replayCutoffTime: number | null;
  replayPlaying?: boolean;
  /** Intrabar replay: the newest candle grows from 1-minute data instead of appearing whole. */
  replayIntrabar?: boolean;
  showQuickTrade: boolean;
  onActivate: () => void;
  onUpdateSlot: (patch: Partial<ChartSlotConfig>) => void;
  onUpdateChartSettings: (next: ChartSettings) => void;
  onAddDrawing: (d: DrawingObject) => void;
  onUpdateDrawing: (d: DrawingObject) => void;
  onDeleteDrawing: (id: string) => void;
  onToolUsed: () => void;
  onQuickAlertAtPrice: (price: number) => void;
  onQuickPaperTrade: (side: 'buy' | 'sell', price: number) => void;
  onUpdatePositionSLTP: (posId: string, sl?: number, tp?: number) => void;
  onCrosshairMove: (payload: SyncedCrosshairPayload) => void;
  onTimeWindowChange?: (barWidth: number, rightOffset: number) => void;
  onLiveBarTick: (slotId: string, bar: Bar, bars: Bar[]) => void;
  onHoverSnapshot?: (
    bar: Bar | null,
    vals: Record<string, { label: string; color: string; value: number | null }[]>
  ) => void;
  onSelectReplayStart: (time: number) => void;
  onOpenSymbolSearch: () => void;
  onOpenSymbolDetails?: () => void;
  registerCanvasHandle: (slotId: string, handle: ChartCanvasHandle | null) => void;
  onStatusChange?: (slotId: string, status: ConnectionStatus) => void;
  onBarsLoaded?: (slotId: string, bars: Bar[]) => void;
  /** Reports 1-minute intrabar replay sub-candles so order execution uses the exact same forming bar shown on screen. */
  onSubBarsLoaded?: (slotId: string, subBars: Bar[], failed: boolean) => void;
  /** Lets the app ask this chart to load history back to a date (Bar Replay date jump). */
  onRegisterHistoryLoader?: (slotId: string, loader: ((target: number) => Promise<number | null>) | null) => void;
  drawingTemplates?: DrawingTemplate[];
  onSaveDrawingTemplate?: (template: DrawingTemplate) => void;
  onDeleteDrawingTemplate?: (id: string) => void;
  onOpenObjectTree?: () => void;
  onOpenChartSettings?: () => void;
  /** Tells the app which tool's drawing is selected, so the mobile bar can switch modes. */
  onSelectionChange?: (slotId: string, type: DrawingObject['type'] | null) => void;
}

const EMOJI_PRESETS = ['🚀', '🔥', '🎯', '⚠️', '💎', '📉', '📈', '✅', '❌'];

export const ChartPane: React.FC<ChartPaneProps> = ({
  slot,
  isActive,
  isDark,
  activeTool,
  cursorMode,
  magnetStrength,
  snapToIndicators,
  stayInDrawingMode,
  drawingsLocked,
  drawingsHidden,
  chartSettings,
  customScripts,
  onToggleScript,
  onEditScript,
  onOpenScriptSettings,
  onDeleteScript,
  onOpenPositionTrade,
  styleRequest,
  onPineResults,
  positions,
  orders,
  alerts,
  syncedCrosshair,
  syncedTimeWindow,
  replayPickingStart,
  replayCutoffTime,
  replayIntrabar = false,
  showQuickTrade,
  onActivate,
  onUpdateSlot,
  onUpdateChartSettings,
  onAddDrawing,
  onUpdateDrawing,
  onDeleteDrawing,
  onToolUsed,
  onQuickAlertAtPrice,
  onQuickPaperTrade,
  onUpdatePositionSLTP,
  onCrosshairMove,
  onTimeWindowChange,
  onLiveBarTick,
  onHoverSnapshot,
  onSelectReplayStart,
  onOpenSymbolSearch,
  onOpenSymbolDetails,
  registerCanvasHandle,
  onStatusChange,
  onBarsLoaded,
  onSubBarsLoaded,
  onRegisterHistoryLoader,
  drawingTemplates = [],
  onSaveDrawingTemplate,
  onDeleteDrawingTemplate,
  onOpenObjectTree,
  onOpenChartSettings,
  onSelectionChange,
}) => {
  const canvasRef = useRef<ChartCanvasHandle>(null);
  const [selectedDrawingId, setSelectedDrawingId] = useState<string | null>(null);
  const [settingsRequest, setSettingsRequest] = useState<{ id: string; count: number } | null>(null);
  useEffect(() => {
    if (styleRequest) setSettingsRequest((r) => ({ id: styleRequest.id, count: (r?.count ?? 0) + 1 }));
  }, [styleRequest]);
  const [hoverBar, setHoverBar] = useState<Bar | null>(null);
  const [replayHold, setReplayHold] = useState<number | null>(null);
  useEffect(() => { if (!replayPickingStart) setReplayHold(null); }, [replayPickingStart]);
  const [hoverIndVals, setHoverIndVals] = useState<
    Record<string, { label: string; color: string; value: number | null }[]>
  >({});
  const [subPanes, setSubPanes] = useState<SubPaneLayoutInfo[]>([]);
  const [legendExpanded, setLegendExpanded] = useState(true);
  const [legendSelected, setLegendSelected] = useState<string | null>(null);
  const [legendMenu, setLegendMenu] = useState<string | null>(null);
  const [latestHidden, setLatestHidden] = useState(false);
  const [scaleButtons, setScaleButtons] = useState(false);
  const scaleTimerRef = useRef<number | null>(null);
  const showScaleButtons = () => {
    setScaleButtons(true);
    if (scaleTimerRef.current) window.clearTimeout(scaleTimerRef.current);
    scaleTimerRef.current = window.setTimeout(() => setScaleButtons(false), 5000);
  };
  const [editingIndicator, setEditingIndicator] = useState<IndicatorInstance | null>(null);
  const [editingDrawingText, setEditingDrawingText] = useState<DrawingObject | null>(null);
  const [textModal, setTextModal] = useState<{
    point: AnchorPoint;
    type: DrawingObject['type'];
    paneId?: string;
  } | null>(null);
  const [textInput, setTextInput] = useState('');
  const [showMobileControls, setShowMobileControls] = useState(false);
  const mobileTimerRef = useRef<number | null>(null);

  // ── Connectivity: detect offline, auto-retry with back-off, and retry the moment the network returns ──
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  const [retryIn, setRetryIn] = useState<number | null>(null);
  const attemptRef = useRef(0);
  const retryRef = useRef<() => void>(() => {});

  const barsHistoryRef = useRef<Bar[]>([]);
  const effectivePrecision =
    chartSettings.precisionMode === 'auto' ? slot.precision : chartSettings.precisionMode;

  const { bars, loading, error, status, marketClosed, compareSeries, aggTrades, loadOlderBars, loadHistoryUntil, retry } = useChartData(
    slot.provider,
    slot.symbol,
    slot.timeframe,
    slot.compares,
    (liveBar) => {
      onLiveBarTick(slot.id, liveBar, barsHistoryRef.current);
    },
    slot.chartType === 'volume_footprint'
  );
  barsHistoryRef.current = bars;
  const statusRef = useRef(status);
  statusRef.current = status;

  useEffect(() => {
    onBarsLoaded?.(slot.id, bars);
  }, [slot.id, bars, onBarsLoaded]);

  useEffect(() => {
    onRegisterHistoryLoader?.(slot.id, (target) => loadHistoryUntil(target));
    return () => onRegisterHistoryLoader?.(slot.id, null);
  }, [slot.id, loadHistoryUntil, onRegisterHistoryLoader]);

  useEffect(() => {
    onStatusChange?.(slot.id, status);
  }, [slot.id, status, onStatusChange]);

  useEffect(() => {
    registerCanvasHandle(slot.id, canvasRef.current);
    return () => registerCanvasHandle(slot.id, null);
  }, [slot.id, registerCanvasHandle]);

  useEffect(() => {
    return () => {
      if (mobileTimerRef.current) window.clearTimeout(mobileTimerRef.current);
      if (scaleTimerRef.current) window.clearTimeout(scaleTimerRef.current);
    };
  }, []);

  const triggerMobileControls = () => {
    setShowMobileControls(true);
    if (mobileTimerRef.current) window.clearTimeout(mobileTimerRef.current);
    mobileTimerRef.current = window.setTimeout(() => setShowMobileControls(false), 3000);
  };

  useEffect(() => {
    retryRef.current = retry;
  }, [retry]);

  useEffect(() => {
    // Reload the data only when it is actually missing or the live feed is down, so coming back to the
    // app never wipes a healthy chart or moves what the user was looking at.
    const needsReload = () => barsHistoryRef.current.length === 0 || statusRef.current !== 'connected';
    const goOnline = () => {
      setOnline(true);
      attemptRef.current = 0;
      if (needsReload()) retryRef.current();
    };
    const goOffline = () => setOnline(false);
    const goVisible = () => {
      if (document.visibilityState === 'visible' && navigator.onLine && needsReload()) { attemptRef.current = 0; retryRef.current(); }
    };
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    document.addEventListener('visibilitychange', goVisible);
    return () => {
      document.removeEventListener('visibilitychange', goVisible);
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  // Failed to load? Count down and try again by itself (3s, 6s, 12s … max 30s).
  useEffect(() => {
    if (!error || loading) {
      if (!error) attemptRef.current = 0;
      setRetryIn(null);
      return;
    }
    let left = Math.min(8, 2 * 2 ** attemptRef.current);
    setRetryIn(left);
    const t = window.setInterval(() => {
      left -= 1;
      setRetryIn(left);
      if (left <= 0) {
        window.clearInterval(t);
        attemptRef.current += 1;
        retryRef.current();
      }
    }, 1000);
    return () => window.clearInterval(t);
  }, [error, loading]);

  // Intrabar replay: 1-minute candles covering the candle being replayed (and the next one, so the
  // switch to the next candle is seamless). Without them the forming candle is shown flat at its open.
  const replayTfMs = timeframeToMs(slot.timeframe);
  const intrabarOn = replayIntrabar && intrabarSupported(replayTfMs);
  const [subBars, setSubBars] = useState<typeof bars>([]);
  const [subFailed, setSubFailed] = useState(false);
  const subCover = useRef<{ key: string; start: number; end: number }>({ key: '', start: 0, end: 0 });
  useEffect(() => {
    if (!intrabarOn || replayPickingStart || replayCutoffTime === null) return;
    const i = lastIndexAtOrBefore(bars, replayCutoffTime);
    if (i < 0) return;
    const start = bars[i].time;
    const key = `${slot.provider}:${slot.symbol}`;
    const c = subCover.current;
    if (c.key === key && c.start <= start && c.end >= start + replayTfMs) return;
    let cancelled = false;
    const end = start + 2 * replayTfMs;
    const limit = Math.min(1000, Math.ceil((2 * replayTfMs) / 60_000) + 2);
    getDataSource(slot.provider)
      .history(slot.symbol, '1m', end, limit)
      .then((rows) => {
        if (cancelled) return;
        const failed = rows.length === 0;
        setSubFailed(failed);
        subCover.current = { key, start, end };
        setSubBars(rows);
        onSubBarsLoaded?.(slot.id, rows, failed);
      })
      .catch(() => {
        if (!cancelled) {
          setSubFailed(true);
          onSubBarsLoaded?.(slot.id, [], true);
        }
      });
    return () => { cancelled = true; };
  }, [intrabarOn, replayPickingStart, replayCutoffTime, bars, slot.provider, slot.symbol, replayTfMs, slot.id, onSubBarsLoaded]);
  useEffect(() => {
    subCover.current = { key: '', start: 0, end: 0 };
    setSubFailed(false);
    setSubBars([]);
    onSubBarsLoaded?.(slot.id, [], false);
  }, [slot.provider, slot.symbol, slot.timeframe, slot.id, onSubBarsLoaded]);

  const effectiveBars = useMemo(() => {
    if (replayCutoffTime !== null) { // cut candles stay hidden while Select bar is open too
      return buildReplayBars(bars, replayCutoffTime, replayTfMs, intrabarOn && !subFailed, subBars);
    }
    return bars;
  }, [bars, replayPickingStart, replayCutoffTime, replayTfMs, intrabarOn, subFailed, subBars]);
  const latestEffectiveBar = effectiveBars.length > 0 ? effectiveBars[effectiveBars.length - 1] : null;

  const [pineResults, setPineResults] = useState<PineExecutionResult[]>([]);
  useEffect(() => {
    const enabled = customScripts.filter((s) => s.enabledOnSlots.includes(slot.id));
    if (enabled.length === 0 || effectiveBars.length === 0) { setPineResults((p) => (p.length ? [] : p)); return; }
    let stale = false;
    // Debounce so typing / live ticks do not start a run per keystroke or tick.
    const t = window.setTimeout(() => {
      Promise.all(enabled.map((sc) => runPine(sc.id, sc.name, sc.code, effectiveBars, { timeframe: slot.timeframe, symbol: slot.symbol, inputs: sc.inputs })))
        .then((r) => { if (!stale) setPineResults(r); });
    }, 150);
    return () => { stale = true; window.clearTimeout(t); };
  }, [customScripts, slot.id, slot.timeframe, slot.symbol, effectiveBars]);

  useEffect(() => {
    if (isActive) onPineResults?.(slot.id, pineResults);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pineResults, isActive, slot.id]);

  const enabledScripts = useMemo(
    () => customScripts.filter((sc) => sc.enabledOnSlots.includes(slot.id)),
    [customScripts, slot.id]
  );

  const displayBar =
    hoverBar || (effectiveBars.length > 0 ? effectiveBars[effectiveBars.length - 1] : null);
  const changeAbs = displayBar ? displayBar.close - displayBar.open : 0;
  const changePct =
    displayBar && displayBar.open > 0
      ? ((displayBar.close - displayBar.open) / displayBar.open) * 100
      : 0;
  const isUp = displayBar ? displayBar.close >= displayBar.open : true;

  const slotPositions = useMemo(
    () => positions.filter((p) => p.provider === slot.provider && p.symbol === slot.symbol),
    [positions, slot.provider, slot.symbol]
  );
  const slotOrders = useMemo(
    () => orders.filter((o) => o.provider === slot.provider && o.symbol === slot.symbol),
    [orders, slot.provider, slot.symbol]
  );
  const slotAlerts = useMemo(
    () => alerts.filter((a) => a.provider === slot.provider && a.symbol === slot.symbol),
    [alerts, slot.provider, slot.symbol]
  );

  const selectedDrawing = useMemo(
    () => slot.drawings.find((d) => d.id === selectedDrawingId) || null,
    [slot.drawings, selectedDrawingId]
  );

  // Delete / Backspace removes the selected drawing.
  useEffect(() => {
    if (!selectedDrawing || selectedDrawing.locked) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Delete' && e.key !== 'Backspace') return;
      const target = e.target as HTMLElement | null;
      if (target?.closest?.('input, textarea, select, [contenteditable="true"], [role="dialog"]')) return;
      e.preventDefault();
      onDeleteDrawing(selectedDrawing.id);
      setSelectedDrawingId(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedDrawing, onDeleteDrawing]);

  const selectedType = selectedDrawing?.type ?? null;
  useEffect(() => {
    onSelectionChange?.(slot.id, selectedType);
  }, [slot.id, selectedType]);

  // Hidden sub-pane indicators have no pane, so they stay listed here to be switched back on.
  const mainIndicators = useMemo(
    () => slot.indicators.filter((i) => i.pane === 'main' || !i.visible),
    [slot.indicators]
  );

  const handleConfirmText = (e: React.FormEvent) => {
    e.preventDefault();
    if (!textModal) return;
    if (editingDrawingText) {
      onUpdateDrawing({ ...editingDrawingText, text: textInput.trim() || editingDrawingText.text });
      setEditingDrawingText(null);
      setTextModal(null);
      setTextInput('');
      return;
    }
    if (!textInput.trim() && textModal.type !== 'emoji') {
      setTextModal(null);
      return;
    }
    const newObj: DrawingObject = {
      id: `drw_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      type: textModal.type,
      points: [textModal.point],
      paneId: textModal.paneId || 'main',
      text: textModal.type === 'emoji' ? textInput || '🚀' : textInput.trim(),
      emoji: textModal.type === 'emoji' ? textInput || '🚀' : undefined,
      tableData:
        textModal.type === 'table'
          ? [
              ['Level', 'Bias', 'Note'],
              [formatPrice(textModal.point.price, effectivePrecision), 'Key', textInput.trim() || 'Zone'],
            ]
          : undefined,
      style: getDefaultStyle(textModal.type),
    };
    onAddDrawing(newObj);
    setSelectedDrawingId(newObj.id);
    setTextModal(null);
    setTextInput('');
  };

  // "Visible on tap": a tap shows them on phones, pointing at them shows them with a mouse.
  const paneButtonsMode = chartSettings.canvas.paneButtonsMode ?? 'hover';
  const paneButtonsClass =
    paneButtonsMode === 'never'
      ? 'hidden'
      : paneButtonsMode === 'always'
      ? 'flex opacity-80'
      : `flex min-[600px]:opacity-0 min-[600px]:group-hover:opacity-100 ${
          showMobileControls
            ? 'max-[599px]:opacity-80'
            : 'max-[599px]:opacity-0 max-[599px]:pointer-events-none'
        }`;
  const navButtonsMode = chartSettings.canvas.navButtonsMode ?? 'hover';

  const toggleIndicator = (id: string) =>
    onUpdateSlot({
      indicators: slot.indicators.map((x) => (x.id === id ? { ...x, visible: !x.visible } : x)),
    });
  const removeIndicator = (id: string) => {
    onUpdateSlot({ indicators: slot.indicators.filter((x) => x.id !== id) });
    setLegendSelected(null);
  };
  const duplicateIndicator = (ind: IndicatorInstance) =>
    onUpdateSlot({
      indicators: [...slot.indicators, { ...ind, id: `${slot.id}_${ind.indicatorId}_${Date.now()}` }],
    });
  /** Later indicators are drawn on top. */
  const reorderIndicator = (ind: IndicatorInstance, toFront: boolean) => {
    const rest = slot.indicators.filter((x) => x.id !== ind.id);
    onUpdateSlot({ indicators: toFront ? [...rest, ind] : [ind, ...rest] });
  };

  const legendIconCls =
    'flex h-8 w-9 items-center justify-center rounded text-ink active:bg-fill hover:text-accent';

  const renderIndicatorRow = (ind: IndicatorInstance) => {
    const paramSummary = Object.values(ind.params).join(', ');
    const vals = hoverIndVals[ind.id] || [];
    const selected = legendSelected === ind.id && paneButtonsMode !== 'never';
    return (
      <div
        key={ind.id}
        onClick={(e) => {
          e.stopPropagation();
          setLegendSelected(selected ? null : ind.id);
        }}
        className={`pointer-events-auto flex min-h-[28px] max-w-full cursor-pointer items-center gap-1.5 rounded border px-1.5 text-[11px] text-ink-2 w-fit backdrop-blur-xs ${
          selected
            ? 'border-accent bg-surface'
            : 'border-transparent bg-surface'
        }`}
      >
        <span
          className={`truncate font-medium ${selected ? 'max-w-[110px]' : ''} ${
            ind.visible ? 'text-ink' : 'opacity-45 line-through'
          }`}
        >
          {ind.name}
          {paramSummary ? ` (${paramSummary})` : ''}
        </span>
        {!selected &&
          vals.map((v, idx) =>
            v.value !== null ? (
              <span key={idx} className="font-mono-tabular" style={{ color: v.color }}>
                {Math.abs(v.value) > 1000 ? formatCompactNumber(v.value) : v.value.toFixed(2)}
              </span>
            ) : null
          )}
        {selected && (
          <div className="flex shrink-0 items-center" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              title={ind.visible ? 'Hide indicator' : 'Show indicator'}
              onClick={() => toggleIndicator(ind.id)}
              className={legendIconCls}
            >
              {ind.visible ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
            </button>
            <button
              type="button"
              title="Indicator Settings"
              onClick={() => setEditingIndicator(ind)}
              className={legendIconCls}
            >
              <Settings2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              title="Remove indicator"
              onClick={() => removeIndicator(ind.id)}
              className={legendIconCls}
            >
              <Trash2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              title="More indicator options"
              onClick={() => setLegendMenu(ind.id)}
              className={legendIconCls}
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    );
  };

  const menuIndicator = slot.indicators.find((x) => x.id === legendMenu) ?? null;
  const legendCount = mainIndicators.length + enabledScripts.length + slot.compares.length;

  const scaleLeft = chartSettings.scales.side === 'left';

  return (
    <div
      onPointerDownCapture={onActivate}
      className={`group/pane relative w-full h-full overflow-hidden bg-surface transition-colors ${
        isActive
          ? 'ring-1 ring-inset ring-accent/70'
          : 'ring-1 ring-inset ring-slate-200 dark:ring-[#38383A]'
      }`}
    >
      {/* Top-Left OHLCV & Main-Pane Indicator Legend */}
      <div
        style={{
          left: `calc(var(--chrome-left, 0px) + ${scaleLeft ? 80 : 10}px)`,
          top: 'calc(var(--chrome-top, 0px) + 8px)',
        }}
        className="absolute z-10 pointer-events-none flex flex-col gap-1 max-w-[calc(100%-96px-var(--chrome-left,0px))]"
      >
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 pointer-events-auto bg-surface backdrop-blur-xs rounded px-1.5 py-0.5 w-fit">
          {chartSettings.statusLine.showSymbol && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenSymbolSearch();
                }}
                className="flex items-center gap-1.5 text-xs font-semibold text-ink hover:text-accent transition-colors whitespace-nowrap"
              >
                <span className="font-display">
                  {chartSettings.statusLine.showTitleMode === 'ticker' ? tvTicker(slot.symbol) : tvDescription(slot.symbol, slot.displayName)}
                </span>
                <span className="text-[11px] text-ink-2 font-normal">
                  {slot.timeframe} · {providerLabel(slot.provider)}
                </span>
              </button>

              {chartSettings.statusLine.showMarketStatus !== false && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenSymbolDetails?.();
                  }}
                  title={marketClosed ? 'Market presently closed — showing historical bars' : 'Click for Symbol Overview & Technicals'}
                  className={`inline-flex items-center gap-1 text-[11px] font-medium px-1 rounded hover:bg-fill ${
                    marketClosed
                      ? 'text-amber-500'
                      : status === 'connected'
                      ? 'text-[#089981]'
                      : status === 'error'
                      ? 'text-[#F23645]'
                      : 'text-amber-500'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      marketClosed
                        ? 'bg-amber-500'
                        : status === 'connected'
                        ? 'bg-[#089981]'
                        : status === 'error'
                        ? 'bg-[#F23645]'
                        : 'bg-amber-500 animate-pulse'
                    }`}
                  />
                  {marketClosed
                    ? 'Closed'
                    : status === 'connected'
                    ? 'Live'
                    : status === 'reconnecting'
                    ? 'Reconnecting'
                    : status === 'error'
                    ? 'Offline'
                    : 'Connecting'}
                </button>
              )}
            </>
          )}

          {displayBar && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono-tabular">
              {chartSettings.statusLine.showOHLC && (
                <>
                  <span className="text-ink-2">
                    O <span className={isUp ? 'text-[#089981]' : 'text-[#F23645]'}>{formatPrice(displayBar.open, effectivePrecision)}</span>
                  </span>
                  <span className="text-ink-2">
                    H <span className={isUp ? 'text-[#089981]' : 'text-[#F23645]'}>{formatPrice(displayBar.high, effectivePrecision)}</span>
                  </span>
                  <span className="text-ink-2">
                    L <span className={isUp ? 'text-[#089981]' : 'text-[#F23645]'}>{formatPrice(displayBar.low, effectivePrecision)}</span>
                  </span>
                  <span className="text-ink-2">
                    C <span className={isUp ? 'text-[#089981]' : 'text-[#F23645]'}>{formatPrice(displayBar.close, effectivePrecision)}</span>
                  </span>
                </>
              )}
              {chartSettings.statusLine.showChange && (
                <span className={isUp ? 'text-[#089981]' : 'text-[#F23645]'}>
                  {changeAbs >= 0 ? '+' : ''}
                  {formatPrice(changeAbs, effectivePrecision)} ({formatSignedPercent(changePct)})
                </span>
              )}
              {chartSettings.statusLine.showVolume && (
                <span className="text-ink-2">
                  {displayBar.isTickVolume ? 'Ticks' : 'Vol'} {formatCompactNumber(displayBar.volume)}
                </span>
              )}
            </div>
          )}

        </div>

        {/* Quick One-Click Paper Buy/Sell Bar (always uses latestEffectiveBar, never hoverBar) */}
        {(showQuickTrade && chartSettings.trading?.showBuySellButtons !== false) && latestEffectiveBar && (
          <div className="flex items-center gap-1.5 pointer-events-auto mt-0.5">
            <button
              type="button"
              onClick={() => onQuickPaperTrade('sell', latestEffectiveBar.close)}
              className="px-2 py-0.5 rounded border border-[#F23645]/50 bg-[#F23645]/10 hover:bg-[#F23645] text-[#F23645] hover:text-white text-[11px] font-mono-tabular font-semibold transition-colors whitespace-nowrap"
            >
              SELL {formatPrice(latestEffectiveBar.close, effectivePrecision)}
            </button>
            <button
              type="button"
              onClick={() => onQuickPaperTrade('buy', latestEffectiveBar.close)}
              className="px-2 py-0.5 rounded border border-accent/50 bg-accent/10 hover:bg-accent text-accent hover:text-white text-[11px] font-mono-tabular font-semibold transition-colors whitespace-nowrap"
            >
              BUY {formatPrice(latestEffectiveBar.close, effectivePrecision)}
            </button>
          </div>
        )}

        {/* Main-Pane Overlay Indicators Only (Never duplicates sub-pane headers) */}
        {chartSettings.statusLine.showIndicators && legendExpanded && (
          <div className="flex flex-col items-start gap-0.5 [&>*]:pointer-events-auto">
            {mainIndicators.map((ind) => renderIndicatorRow(ind))}

            {enabledScripts.map((sc) => {
              const res = pineResults.find((r) => r.scriptId === sc.id);
              const selected = legendSelected === sc.id && paneButtonsMode !== 'never';
              return (
                <div
                  key={sc.id}
                  onClick={(e) => {
                    e.stopPropagation();
                    setLegendSelected(selected ? null : sc.id);
                  }}
                  className={`pointer-events-auto flex min-h-[28px] max-w-full w-fit cursor-pointer items-center gap-1.5 rounded border px-1.5 text-[11px] text-ink-2 backdrop-blur-xs ${
                    selected ? 'border-accent bg-surface' : 'border-transparent bg-surface'
                  }`}
                >
                  <span className="inline-flex gap-0.5">
                    {(res?.plots ?? []).slice(0, 3).map((pl, i) => (
                      <span key={i} className="inline-block h-1.5 w-1.5 rounded-full" style={{ backgroundColor: pl.color }} />
                    ))}
                  </span>
                  <span className={`truncate font-medium ${selected ? 'max-w-[110px]' : ''} ${res?.error ? 'text-[#F23645]' : 'text-ink'}`}>
                    {res?.scriptName || sc.name}
                    {res?.error ? ' ⚠' : ''}
                  </span>
                  {selected && (
                    <div className="flex shrink-0 items-center" onClick={(e) => e.stopPropagation()}>
                      <button type="button" title="Script settings" onClick={() => { setLegendSelected(null); onOpenScriptSettings?.(sc.id); }} className={legendIconCls}>
                        <SlidersHorizontal className="w-4 h-4" />
                      </button>
                      <button type="button" title="Open script in editor" onClick={() => { setLegendSelected(null); onEditScript?.(sc.id); }} className={legendIconCls}>
                        <Settings2 className="w-4 h-4" />
                      </button>
                      <button type="button" title="Remove script from chart" onClick={() => { setLegendSelected(null); onToggleScript?.(sc.id); }} className={legendIconCls}>
                        <EyeOff className="w-4 h-4" />
                      </button>
                      {onDeleteScript && (
                        <button
                          type="button"
                          title="Delete script"
                          onClick={() => { setLegendSelected(null); if (window.confirm(`Delete "${sc.name}" for good?`)) onDeleteScript(sc.id); }}
                          className={legendIconCls}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            {slot.compares.map((cmp) => (
              <div
                key={cmp.id}
                className="group flex items-center gap-1.5 text-[11px] text-ink w-fit bg-surface backdrop-blur-xs rounded px-1.5 py-0.5"
              >
                <span className="inline-block w-2 h-0.5" style={{ backgroundColor: cmp.color }} />
                <span>Compare: {cmp.displayName} (%)</span>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSlot({
                      compares: slot.compares.filter((x) => x.id !== cmp.id),
                    })
                  }
                  className="opacity-80 min-[600px]:opacity-0 min-[600px]:group-hover:opacity-100 p-0.5 hover:text-[#F23645]"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        {legendCount > 0 && (
          <button
            type="button"
            onClick={() => {
              setLegendExpanded((v) => !v);
              setLegendSelected(null);
            }}
            title={legendExpanded ? 'Collapse Indicator Legend' : 'Expand Indicator Legend'}
            className="pointer-events-auto flex h-7 w-fit items-center gap-1 rounded-full border border-line bg-surface px-2 text-xs font-medium text-ink"
          >
            {legendExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            {!legendExpanded && <span>{legendCount}</span>}
          </button>
        )}
      </div>

      {/* Indicator "..." menu */}
      <BottomSheet
        open={menuIndicator !== null}
        title={menuIndicator?.name ?? ''}
        onClose={() => setLegendMenu(null)}
        trailing={<SheetButton onClick={() => setLegendMenu(null)}>Close</SheetButton>}
      >
        {menuIndicator && (
          <div className="divide-y divide-[var(--separator)] overflow-hidden rounded-[20px] bg-[var(--group-fill)]">
            {[
              { label: 'Settings', icon: Settings2, run: () => setEditingIndicator(menuIndicator) },
              {
                label: menuIndicator.visible ? 'Hide' : 'Show',
                icon: menuIndicator.visible ? EyeOff : Eye,
                run: () => toggleIndicator(menuIndicator.id),
              },
              { label: 'Duplicate', icon: Copy, run: () => duplicateIndicator(menuIndicator) },
              { label: 'Bring to front', icon: ChevronUp, run: () => reorderIndicator(menuIndicator, true) },
              { label: 'Send to back', icon: ChevronDown, run: () => reorderIndicator(menuIndicator, false) },
              ...(onOpenObjectTree ? [{ label: 'Object tree', icon: Layers, run: onOpenObjectTree }] : []),
              { label: 'Remove', icon: Trash2, run: () => removeIndicator(menuIndicator.id) },
            ].map(({ label, icon: Icon, run }) => (
              <button
                key={label}
                type="button"
                onClick={() => {
                  setLegendMenu(null);
                  setLegendSelected(null);
                  run();
                }}
                className={`flex min-h-[50px] w-full items-center justify-between px-4 text-left text-[16px] active:bg-[var(--control-fill)] ${
                  label === 'Remove' ? 'text-[#FF453A]' : ''
                }`}
              >
                {label}
                <Icon className="h-[18px] w-[18px]" />
              </button>
            ))}
          </div>
        )}
      </BottomSheet>

      {/* Per-SubPane Overlay Headers (exact position aligned to canvas dividers) */}
      {chartCapabilities.subPaneLegend &&
        chartSettings.statusLine.showIndicators &&
        subPanes.map((sp) => {
          const ind = sp.indicatorId
            ? slot.indicators.find((x) => x.id === sp.indicatorId)
            : undefined;
          return (
            <div
              key={sp.id}
              style={{ top: sp.top + 3, left: `calc(var(--chrome-left, 0px) + ${scaleLeft ? 80 : 8}px)` }}
              className="absolute z-10 pointer-events-auto"
            >
              {ind ? (
                renderIndicatorRow(ind)
              ) : (
                <div className="flex items-center gap-1.5 text-[11px] text-ink-2 bg-surface backdrop-blur-xs rounded px-1.5 py-0.5">
                  <span className="font-medium">{sp.title}</span>
                  {sp.latestValues.map((v, i) =>
                    v.value !== null ? (
                      <span key={i} className="font-mono-tabular" style={{ color: v.color }}>
                        {v.value.toFixed(2)}
                      </span>
                    ) : null
                  )}
                </div>
              )}
            </div>
          );
        })}

      {/* Replay Start Picking Banner */}
      {replayPickingStart && (
        <div className="absolute top-[calc(var(--chrome-top,0px)+12px)] left-1/2 -translate-x-1/2 z-30 flex flex-col items-center gap-2">
          <div className="pointer-events-none whitespace-nowrap rounded-full bg-accent px-3.5 py-1.5 text-xs font-semibold text-white shadow-md">
            <span className="min-[600px]:hidden">Drag the scissors, then tap the chart to start</span>
            <span className="max-[599px]:hidden">Move the scissors, then click to start Bar Replay</span>
          </div>
          {replayHold !== null && (
            <button
              type="button"
              data-chart-ui
              onClick={() => onSelectReplayStart(replayHold)}
              className="rounded-full bg-[#089981] px-4 py-2 text-[13px] font-semibold text-white shadow-lg active:scale-95"
            >
              Start replay here ·{' '}
              {new Date(replayHold).toLocaleString(undefined, {
                timeZone: chartSettings.timezone === "local" ? undefined : chartSettings.timezone,
                month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
              })}
            </button>
          )}
        </div>
      )}

      {/* Floating toolbar for the selected drawing */}
      {chartCapabilities.drawingEditor && selectedDrawing && selectedDrawing.visible !== false && !drawingsHidden && (
        <DrawingEditor
          drawing={selectedDrawing}
          drawings={slot.drawings}
          templates={drawingTemplates}
          timeframe={slot.timeframe}
          precision={effectivePrecision}
          timezone={chartSettings.timezone}
          settingsRequest={settingsRequest}
          onSettingsRequestHandled={() => setSettingsRequest(null)}
          lastBar={effectiveBars[effectiveBars.length - 1] ?? null}
          onChange={(d) => { rememberLook(d); onUpdateDrawing(d); }}
          onPreview={(d) => canvasRef.current?.previewDrawing(d)}
          onStraighten={(d) => canvasRef.current?.straighten(d) ?? d}
          onClone={(d) => {
            onAddDrawing(d);
            setSelectedDrawingId(d.id);
          }}
          onRemove={(id) => {
            onDeleteDrawing(id);
            setSelectedDrawingId(null);
          }}
          onDeselect={() => setSelectedDrawingId(null)}
          onSaveTemplate={(t) => onSaveDrawingTemplate?.(t)}
          onDeleteTemplate={(id) => onDeleteDrawingTemplate?.(id)}
          onAddAlert={onQuickAlertAtPrice}
          onOpenObjectTree={onOpenObjectTree}
        />
      )}

      {/* Indicator settings: bottom sheet on phones, floating card on larger screens */}
      <IndicatorSettingsSheet
        indicator={editingIndicator}
        onPreview={(next) =>
          onUpdateSlot({ indicators: slot.indicators.map((x) => (x.id === next.id ? next : x)) })
        }
        onClose={() => setEditingIndicator(null)}
      />

      {/* Text / Note / Callout / Emoji / Table Input Modal */}
      {textModal && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/40 p-3">
          <form
            onSubmit={handleConfirmText}
            className="w-72 p-3 rounded-lg bg-surface border border-line shadow-lg"
          >
            <div className="text-xs font-semibold text-ink mb-2">
              {textModal.type === 'emoji'
                ? 'Select Emoji Stamp'
                : textModal.type === 'callout'
                ? 'Price Callout'
                : 'Chart Annotation'}
            </div>
            {textModal.type === 'emoji' && (
              <div className="flex flex-wrap gap-1.5 mb-2">
                {EMOJI_PRESETS.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => setTextInput(em)}
                    className={`w-7 h-7 rounded border text-sm ${
                      textInput === em
                        ? 'border-accent bg-accent/15'
                        : 'border-line'
                    }`}
                  >
                    {em}
                  </button>
                ))}
              </div>
            )}
            <input
              autoFocus
              type="text"
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              placeholder={textModal.type === 'emoji' ? 'Or type emoji...' : 'Enter annotation text...'}
              className="w-full px-2.5 py-1.5 text-xs rounded border border-line bg-fill text-ink focus:outline-none focus:border-accent"
            />
            <div className="flex justify-end gap-2 mt-2.5">
              <button
                type="button"
                onClick={() => {
                  setTextModal(null);
                  setEditingDrawingText(null);
                }}
                className="px-2.5 py-1 text-xs text-ink-2"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-3 py-1 text-xs font-medium rounded bg-accent text-white hover:bg-accent-strong"
              >
                {editingDrawingText ? 'Update' : 'Place'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Main Canvas */}
      <LightweightChartCanvas
        ref={canvasRef}
        slot={slot}
        bars={bars}
        aggTrades={aggTrades}
        compareSeries={compareSeries}
        pineResults={pineResults}
        positions={slotPositions}
        orders={slotOrders}
        alerts={slotAlerts}
        chartSettings={chartSettings}
        isDark={isDark}
        activeTool={activeTool}
        cursorMode={cursorMode}
        magnetStrength={magnetStrength}
        snapToIndicators={snapToIndicators}
        stayInDrawingMode={stayInDrawingMode}
        drawingsLocked={drawingsLocked}
        drawingsHidden={drawingsHidden}
        selectedDrawingId={selectedDrawingId}
        onSelectDrawing={setSelectedDrawingId}
        onAddDrawing={onAddDrawing}
        onUpdateDrawing={onUpdateDrawing}
        onDeleteDrawing={onDeleteDrawing}
        onRequestTextDrawing={(pt, type, paneId) => {
          setEditingDrawingText(null);
          setTextInput(type === 'emoji' ? '🚀' : '');
          setTextModal({ point: pt, type, paneId });
        }}
        onToolUsed={onToolUsed}
        onHoverBarChange={(b, valsById) => {
          setHoverBar(b);
          setHoverIndVals(valsById);
          onHoverSnapshot?.(b, valsById);
        }}
        onSubPanesLayout={setSubPanes}
        onLoadOlderBars={loadOlderBars}
        onQuickAlertAtPrice={onQuickAlertAtPrice}
        onUpdatePositionSLTP={onUpdatePositionSLTP}
        syncedCrosshair={syncedCrosshair}
        onCrosshairMove={onCrosshairMove}
        syncedTimeWindow={syncedTimeWindow}
        onTimeWindowChange={onTimeWindowChange}
        replayPickingStart={replayPickingStart}
        replayCutoffTime={replayCutoffTime}
        onSelectReplayStart={onSelectReplayStart}
        onReplayHold={setReplayHold}
        onChartTap={() => {
          setLegendSelected(null);
          triggerMobileControls();
        }}
        onPriceAxisTap={showScaleButtons}
        onLatestHiddenChange={setLatestHidden}
        onOpenChartSettings={onOpenChartSettings}
        onOpenDrawingSettings={(id) => {
          setSelectedDrawingId(id);
          const hit = slot.drawings.find((d) => d.id === id);
          if (hit && (hit.type === 'long_position' || hit.type === 'short_position') && onOpenPositionTrade) {
            onOpenPositionTrade(id);
            return;
          }
          setSettingsRequest((r) => ({ id, count: (r?.count ?? 0) + 1 }));
        }}
        onAutoScaleChange={(auto) => {
          if (auto !== slot.autoScale) onUpdateSlot({ autoScale: auto });
        }}
      />

      {/* Jump to the newest candle */}
      {latestHidden && !replayPickingStart && (
        <button
          type="button"
          title="Scroll to latest candle"
          onClick={() => canvasRef.current?.scrollToLatest()}
          style={scaleLeft ? { right: 10 } : { right: 86 }}
          className="glass absolute bottom-16 z-20 flex h-10 w-10 items-center justify-center rounded-full text-ink"
        >
          <ChevronsRight className="w-5 h-5" />
        </button>
      )}

      {/* A / L on the price scale */}
      {scaleButtons && (
        <div
          style={scaleLeft ? { left: 4 } : { right: 4 }}
          className="absolute bottom-8 z-20 flex gap-1"
        >
          {[
            {
              key: 'A',
              title: 'Auto scale: bring the candles back',
              on: slot.autoScale,
              run: () => canvasRef.current?.resetPriceScale(),
            },
            {
              key: 'L',
              title: 'Logarithmic scale',
              on: slot.priceScaleMode === 'log',
              run: () =>
                onUpdateSlot({ priceScaleMode: slot.priceScaleMode === 'log' ? 'normal' : 'log' }),
            },
          ].map((b) => (
            <button
              key={b.key}
              type="button"
              title={b.title}
              onClick={() => {
                b.run();
                showScaleButtons();
              }}
              className={`flex h-8 w-8 items-center justify-center rounded-full border text-sm font-semibold shadow ${
                b.on
                  ? 'border-accent bg-accent text-white'
                  : 'border-line bg-surface text-ink'
              }`}
            >
              {b.key}
            </button>
          ))}
        </div>
      )}

      {/* Bottom-Right Chart Controls (desktop; phones use A / L and the Analysis hub) */}
      <div
        style={{ right: scaleLeft ? 10 : 76 }}
        className={`max-[599px]:!hidden absolute bottom-7 z-10 items-center gap-0.5 px-1.5 py-0.5 rounded bg-surface border border-line backdrop-blur-xs transition-opacity duration-300 ${
          navButtonsMode === 'never'
            ? 'hidden'
            : navButtonsMode === 'always'
            ? 'flex'
            : `flex min-[600px]:opacity-0 min-[600px]:group-hover/pane:opacity-100 ${
                showMobileControls
                  ? 'max-[599px]:opacity-100'
                  : 'max-[599px]:opacity-0 max-[599px]:pointer-events-none'
              }`
        }`}
      >
        <button
          type="button"
          title="Zoom Out"
          onClick={() => canvasRef.current?.zoomOut()}
          className="p-1 text-ink-2 hover:text-ink"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          title="Zoom In"
          onClick={() => canvasRef.current?.zoomIn()}
          className="p-1 text-ink-2 hover:text-ink"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          title="Reset Chart View"
          onClick={() => canvasRef.current?.resetView()}
          className="p-1 text-ink-2 hover:text-ink"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
        <div className="w-px h-3.5 bg-fill" />
        <button
          type="button"
          title="Toggle Visible Range Volume Profile (VPVR)"
          onClick={() => onUpdateSlot({ showVPVR: !slot.showVPVR })}
          className={`px-1.5 py-0.5 text-[10px] font-medium rounded flex items-center gap-1 ${
            slot.showVPVR
              ? 'bg-accent text-white'
              : 'text-ink-2 hover:text-ink'
          }`}
        >
          <BarChart2 className="w-3 h-3" />
          VPVR
        </button>
        <button
          type="button"
          title="Percentage Price Scale"
          onClick={() =>
            onUpdateSlot({
              priceScaleMode: slot.priceScaleMode === 'percent' ? 'normal' : 'percent',
            })
          }
          className={`px-1.5 py-0.5 text-[10px] font-mono-tabular rounded ${
            slot.priceScaleMode === 'percent'
              ? 'bg-accent text-white'
              : 'text-ink-2 hover:text-ink'
          }`}
        >
          %
        </button>
        <button
          type="button"
          title="Logarithmic Price Scale"
          onClick={() =>
            onUpdateSlot({
              priceScaleMode: slot.priceScaleMode === 'log' ? 'normal' : 'log',
            })
          }
          className={`px-1.5 py-0.5 text-[10px] font-mono-tabular rounded ${
            slot.priceScaleMode === 'log'
              ? 'bg-accent text-white'
              : 'text-ink-2 hover:text-ink'
          }`}
        >
          log
        </button>
        <button
          type="button"
          title="Indexed to 100 Price Scale"
          onClick={() =>
            onUpdateSlot({
              priceScaleMode: slot.priceScaleMode === 'indexed100' ? 'normal' : 'indexed100',
            })
          }
          className={`px-1.5 py-0.5 text-[10px] font-mono-tabular rounded ${
            slot.priceScaleMode === 'indexed100'
              ? 'bg-accent text-white'
              : 'text-ink-2 hover:text-ink'
          }`}
        >
          100
        </button>
        <button
          type="button"
          title="Invert Price Scale"
          onClick={() =>
            onUpdateChartSettings({
              ...chartSettings,
              scales: { ...chartSettings.scales, invert: !chartSettings.scales.invert },
            })
          }
          className={`px-1.5 py-0.5 text-[10px] font-mono-tabular rounded ${
            chartSettings.scales.invert
              ? 'bg-accent text-white'
              : 'text-ink-2'
          }`}
        >
          inv
        </button>
        <button
          type="button"
          title="Auto Scale"
          onClick={() => onUpdateSlot({ autoScale: !slot.autoScale })}
          className={`px-1.5 py-0.5 text-[10px] font-mono-tabular rounded ${
            slot.autoScale
              ? 'text-accent font-semibold'
              : 'text-ink-2'
          }`}
        >
          auto
        </button>
      </div>

      {/* Loading / no connection: just a spinning circle. The chart comes back by itself (the data hook
          keeps retrying and retries again the moment the network returns). */}
      {(loading || (error && bars.length === 0)) && (
        <div
          data-testid="chart-loading"
          role="status"
          aria-label="Loading"
          className="absolute inset-0 z-20 flex items-center justify-center bg-surface pointer-events-auto"
        >
          <span className="h-11 w-11 animate-spin rounded-full border-[3px] border-ink-3/30 border-t-accent" />
        </div>
      )}

      {/* Live feed dropped while the chart is showing: a small spinner, the candles stay */}
      {!loading && bars.length > 0 && (status === 'reconnecting' || status === 'error' || !online) && (
        <div
          data-testid="chart-reconnecting"
          role="status"
          aria-label="Reconnecting"
          className="pointer-events-none absolute left-1/2 top-[calc(var(--chrome-top,0px)+48px)] z-20 -translate-x-1/2 rounded-full bg-surface/90 p-2 shadow-lg"
        >
          <span className="block h-5 w-5 animate-spin rounded-full border-2 border-ink-3/30 border-t-accent" />
        </div>
      )}
    </div>
  );
};
