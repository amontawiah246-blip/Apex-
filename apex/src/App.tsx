import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bell,
  CheckCircle2,
  Eye,
  EyeOff,
  Layers,
  Lock,
  Magnet,
  Maximize,
  MoreHorizontal,
  PenLine,
  Redo2,
  Undo2,
  Unlock,
  X,
} from 'lucide-react';
import type {
  PineExecutionResult,
  StrategyReportEntry,
  Bar,
  ChartSlotConfig,
  ChartType,
  CursorMode,
  CustomScript,
  DrawingGroup,
  DrawingObject,
  DrawingToolType,
  IndicatorEntry,
  IndicatorId,
  IndicatorInstance,
  LayoutMode,
  PaperAccountState,
  PaperOrder,
  PaperPosition,
  PriceAlert,
  ProviderId,
  PublishedIdea,
  WatchlistItem,
  ReplayState,
  SymbolInfo,
  SyncOptions,
  Timeframe,
  WorkspaceState,
} from './types/trading';
import type { AnchorPoint, DrawingStyle } from './types/trading';
import { getDefaultStyle } from './components/chart/drawingDefaults';
import type { SettingsTab } from './components/chart/DrawingSettingsDialog';
import {
  bringZOrder,
  cloneDrawingsBatch,
  createDrawingGroup,
  pushRecentTool,
  removeDrawingsWithGroupCleanup,
  ungroupDrawings,
} from './utils/drawingOps';
import {
  createEmptyPaperAccount,
  loadWorkspace,
  loadWorkspaceFromIDB,
  getLocalSavedAt,
  hydrateWorkspace,
  queueWorkspaceSave,
} from './utils/storage';
import { useThrottledRecord } from './hooks/useThrottledRecord';
import { ToolIcon } from './components/icons/ToolIcon';
import { calcRSI, computeIndicator } from './engine/indicators';
import { executePineScript } from './engine/pineRuntime';
import {
  type PaperAccountKey,
  type ReplaySessionMap,
  cancelPaperOrder,
  clearReplaySessionIfSlotChanged,
  closePaperPosition,
  computeUnrealizedPnl,
  getAccountKeyForSlot,
  getPositionMarkPrice,
  isSlotReplaying,
  placePaperOrder,
  pruneHiddenReplaySessions,
  resetPaperAccountState,
  resolveNewlyCompletedReplayBars,
  resolveReplayBarAndPrice,
  startSlotReplaySession,
  stepPaperAccountOnBar,
  toReplayViewState,
  updatePaperAccountSettingsState,
  updatePaperPositionSLTP,
} from './engine/paperReplay';
import { PineEditorSheet } from './components/modals/PineEditorSheet';
import { HistoryDataSheet } from './components/modals/HistoryDataSheet';
import { runPine } from './engine/pineRun';
import { buildChartContext } from './engine/pineAi';
import { makeReport } from './engine/strategyTools';
import { TradeJournalView, IndicatorLibraryView } from './components/views/JournalAndLibrary';
import { initCloudSync } from './services/cloudSync';
import { cachedBrokerCategory, guessCategory, isBrokerProvider, watchlistSection } from './services/brokerApi';
import { compressImage, deleteImage, putImage } from './utils/imageStore';
import { PineInputsSheet } from './ui/PineInputsSheet';
import { SymbolWheel } from './components/layout/SymbolWheel';
import { subscribeBinanceDepth } from './services/binanceApi';
import { playAlertChime } from './utils/audioAlert';
import { formatFullTimestamp, formatPrice, timeframeToMs } from './utils/format';
import { advanceReplay, intrabarSupported } from './utils/replay';
import { TopToolbar } from './components/layout/TopToolbar';
import { DrawingToolbar } from './components/layout/DrawingToolbar';
import { DateRangeFooter, type RangeId } from './components/layout/DateRangeFooter';
import { MobileNavBar, type MobilePrimaryTab } from './components/layout/MobileNavBar';
import { ChartPane } from './components/chart/ChartPane';
import { chartCapabilities } from './components/chart/chartCapabilities';
import type { ChartCanvasHandle, SyncedCrosshairPayload } from './components/chart/chartTypes';
import { FloatingFavoritesBar } from './components/chart/FloatingFavoritesBar';
import { FloatingTimeframeBar } from './components/chart/FloatingTimeframeBar';
import { ReplayController } from './components/chart/ReplayController';
import { RightPanel, type RightTab } from './components/panels/RightPanel';
import { BottomDrawer, type BottomTab } from './components/panels/BottomDrawer';
import { AiPanel, type ChartShare } from './components/ai/AiPanel';
import type { ChartAction } from './services/chartAi';
import { AiSparkle } from './components/ai/AiSparkle';
import { PositionTradeDialog } from './components/chart/PositionTradeDialog';
import { SymbolSearchModal } from './components/modals/SymbolSearchModal';
import { IndicatorsModal } from './components/modals/IndicatorsModal';
import { AlertModal } from './components/modals/AlertModal';
import { ChartSettingsModal } from './components/modals/ChartSettingsModal';
import { SymbolDetailModal } from './components/modals/SymbolDetailModal';
import { AnalysisHubSheet } from './components/modals/AnalysisHubSheet';
import { TimeframeWheel } from './components/layout/TimeframeWheel';
import { resetPaneToResponsiveView } from './utils/initialChartView';
import {
  MobileExploreView,
  MobileMenuView,
  MobileWatchlistView,
} from './components/views/MobileViews';

interface ToastMessage {
  id: string;
  title: string;
  detail: string;
  tone: 'info' | 'alert' | 'success';
}

const COMPARE_COLORS = ['#A855F7', '#F59E0B', '#06B6D4', '#EC4899'];

function visibleSlotCount(layout: LayoutMode): number {
  switch (layout) {
    case '1x1': return 1;
    case '1x2':
    case '2x1': return 2;
    case '1+2':
    case '3x1': return 3;
    case '2x2': return 4;
    case '2x3': return 6;
    case '4x2': return 8;
  }
}

function interpolateDrawingPrice(d: DrawingObject, timeMs: number): number | null {
  if (!d.points || d.points.length === 0) return null;
  if (d.type === 'hline' || d.type === 'hray' || d.points.length === 1) {
    return d.points[0].price;
  }
  const p0 = d.points[0];
  const p1 = d.points[1];
  const dt = p1.time - p0.time;
  if (Math.abs(dt) < 1) return p0.price;
  return p0.price + ((p1.price - p0.price) * (timeMs - p0.time)) / dt;
}

export default function App() {
  const [workspace, setWorkspace] = useState<WorkspaceState>(() => loadWorkspace());
  const [activeTool, setActiveTool] = useState<DrawingToolType>('cursor');
  const [cursorMode, setCursorMode] = useState<CursorMode>('cross');
  const [magnetStrength, setMagnetStrength] = useState<'off' | 'weak' | 'strong'>('off');
  const [snapToIndicators, setSnapToIndicators] = useState(false);
  const [stayInDrawingMode, setStayInDrawingMode] = useState(false);
  const [drawingsLocked, setDrawingsLocked] = useState(false);
  const [drawingsHidden, setDrawingsHidden] = useState(false);
  const [showQuickTrade, setShowQuickTrade] = useState(false);

  const [rightCollapsed, setRightCollapsed] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('apex.tvLayout.v1');
      if (saved) {
        const parsed = JSON.parse(saved) as { rightCollapsed?: boolean };
        if (typeof parsed.rightCollapsed === 'boolean') return parsed.rightCollapsed;
      }
    } catch { /* ignore */ }
    return typeof window !== 'undefined' ? window.innerWidth < 1280 : false;
  });
  const [rightWidth, setRightWidth] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('apex.tvLayout.v1');
      if (saved) {
        const parsed = JSON.parse(saved) as { rightWidth?: number };
        if (typeof parsed.rightWidth === 'number' && parsed.rightWidth >= 260 && parsed.rightWidth <= 460) {
          return parsed.rightWidth;
        }
      }
    } catch { /* ignore */ }
    return 320;
  });
  const [bottomHeight, setBottomHeight] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('apex.tvLayout.v1');
      if (saved) {
        const parsed = JSON.parse(saved) as { bottomHeight?: number };
        if (typeof parsed.bottomHeight === 'number' && parsed.bottomHeight >= 160 && parsed.bottomHeight <= 520) {
          return parsed.bottomHeight;
        }
      }
    } catch { /* ignore */ }
    return 260;
  });
  const [bottomOpen, setBottomOpen] = useState(false);
  const [bottomTab, setBottomTab] = useState<BottomTab>('paper');
  const [pineEditor, setPineEditor] = useState<{ open: boolean; scriptId: string | null; ai?: boolean; backtest?: boolean }>({ open: false, scriptId: null });
  const [historyOpen, setHistoryOpen] = useState(false);
  const [pineSettingsId, setPineSettingsId] = useState<string | null>(null);
  const pineSettingsScript = useMemo(() => (pineSettingsId ? workspace.customScripts.find((s) => s.id === pineSettingsId) ?? null : null), [pineSettingsId]); // eslint-disable-line react-hooks/exhaustive-deps
  const previewScriptInputs = (scriptId: string, inputs: Record<string, unknown>) =>
    setWorkspace((prev) => ({ ...prev, customScripts: prev.customScripts.map((sc) => (sc.id === scriptId ? { ...sc, inputs } : sc)) }));
  const [pineResults, setPineResults] = useState<import('./types/trading').PineExecutionResult[]>([]);
  const [mobileTab, setMobileTab] = useState<MobilePrimaryTab>('chart');
  const stageRef = useRef<HTMLDivElement>(null);
  const slotContainerRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [mobileDrawOpen, setMobileDrawOpen] = useState(false);
  const [mobilePanelOpen, setMobilePanelOpen] = useState(false);
  const [hubOpen, setHubOpen] = useState(false);
  const [requestedRightTab, setRequestedRightTab] = useState<RightTab | undefined>(undefined);

  const [symbolModal, setSymbolModal] = useState<{
    open: boolean;
    mode: 'switch' | 'compare' | 'watchlist';
  }>({ open: false, mode: 'switch' });
  const [indicatorsOpen, setIndicatorsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [detailModal, setDetailModal] = useState<{
    open: boolean;
    symbolInfo: Pick<SymbolInfo, 'provider' | 'symbol' | 'displayName' | 'precision' | 'category'>;
    initialTab: 'overview' | 'technicals' | 'specs';
    livePrice?: number;
  }>({
    open: false,
    symbolInfo: {
      provider: 'binance',
      symbol: 'BTCUSDT',
      displayName: 'BTC/USDT',
      precision: 2,
      category: 'crypto',
    },
    initialTab: 'overview',
  });
  const [aiOpen, setAiOpen] = useState(false);
  const [tradeDrawingId, setTradeDrawingId] = useState<string | null>(null);
  const [styleRequest, setStyleRequest] = useState<{ id: string; count: number; tab?: SettingsTab } | null>(null);
  const [alertModal, setAlertModal] = useState<{
    open: boolean;
    prefillPrice?: number;
    editingAlert?: PriceAlert | null;
  }>({ open: false });
  const [prefillOrderPrice, setPrefillOrderPrice] = useState<number | null>(null);

  const [latestPrices, pushLatestPrice] = useThrottledRecord<number>(500, Object.is);
  const [bestQuotes, pushBestQuote] = useThrottledRecord<{ bid: number; ask: number }>(
    500,
    (a, b) => a.bid === b.bid && a.ask === b.ask
  );
  /** Tool type of the drawing selected in each chart, used by the mobile drawing bar. */
  const [selectionBySlot, setSelectionBySlot] = useState<
    Record<string, DrawingObject['type'] | null>
  >({});
  const [selectedDrawingIdsBySlot, setSelectedDrawingIdsBySlot] = useState<
    Record<string, string[]>
  >({});
  const [clipboardDrawings, setClipboardDrawings] = useState<DrawingObject[]>([]);
  const prevTickValuesRef = useRef<Record<string, number>>({});
  const slotBarsRef = useRef<Record<string, Bar[]>>({});
  const historyLoadersRef = useRef<Record<string, (target: number) => Promise<number | null>>>({});
  const [hoverSnapshot, setHoverSnapshot] = useState<{
    bar: Bar | null;
    vals: Record<string, { label: string; color: string; value: number | null }[]>;
  }>({ bar: null, vals: {} });

  const [syncedCrosshair, setSyncedCrosshair] = useState<SyncedCrosshairPayload | null>(null);
  const [syncedTimeWindow, setSyncedTimeWindow] = useState<{
    sourceSlotId: string;
    barWidth: number;
    rightOffset: number;
  } | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Undo / Redo drawing + group history per slot
  const [undoStack, setUndoStack] = useState<{ slotId: string; drawings: DrawingObject[]; drawingGroups: DrawingGroup[] }[]>([]);
  const [redoStack, setRedoStack] = useState<{ slotId: string; drawings: DrawingObject[]; drawingGroups: DrawingGroup[] }[]>([]);

  const [replaySessions, setReplaySessions] = useState<ReplaySessionMap>({});
  const replaySessionsRef = useRef<ReplaySessionMap>(replaySessions);
  replaySessionsRef.current = replaySessions;
  const subBarsRef = useRef<Record<string, { bars: Bar[]; failed: boolean }>>({});
  const [replayDataVersion, setReplayDataVersion] = useState(0);

  const canvasHandlesRef = useRef<Record<string, ChartCanvasHandle | null>>({});
  const workspaceRef = useRef(workspace);
  workspaceRef.current = workspace;
  const undoStackRef = useRef(undoStack);
  undoStackRef.current = undoStack;
  const redoStackRef = useRef(redoStack);
  redoStackRef.current = redoStack;
  const selectedDrawingIdsRef = useRef(selectedDrawingIdsBySlot);
  selectedDrawingIdsRef.current = selectedDrawingIdsBySlot;
  const clipboardDrawingsRef = useRef(clipboardDrawings);
  clipboardDrawingsRef.current = clipboardDrawings;

  // Saving safety: ask the browser not to delete our data when the phone runs low on space, and warn
  // (instead of failing silently) when something could not be written anywhere.
  useEffect(() => {
    try { void navigator.storage?.persist?.(); } catch { /* not supported */ }
    const onFail = (e: Event) => {
      const what = (e as CustomEvent<string>).detail === 'screenshot' ? 'A screenshot' : 'Your latest changes';
      pushToast(
        'Could not save',
        `${what} could not be stored on this device (storage full or blocked) and will be lost when you close the app. Free some space or export your journal.`,
        'alert'
      );
    };
    window.addEventListener('apex-storage-failed', onFail);
    return () => window.removeEventListener('apex-storage-failed', onFail);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Hydrate workspace from IndexedDB on mount
  useEffect(() => {
    let active = true;
    loadWorkspaceFromIDB(getLocalSavedAt())
      .then((idbState) => {
        if (active && idbState) {
          setWorkspace(idbState);
        }
      })
      .finally(() => {
        if (!active) return;
        // Database sync: restores this device from the database when it has a newer copy, otherwise backs this one up.
        void initCloudSync({
          getWorkspaceJson: () => JSON.stringify(workspaceRef.current),
          applyWorkspace: (json) => {
            try {
              setWorkspace(hydrateWorkspace(JSON.parse(json)));
              pushToast('Restored from database', 'Your saved workspace was loaded.', 'success');
            } catch { /* damaged copy: keep what is on this device */ }
          },
        });
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist workspace to localStorage + IndexedDB
  useEffect(() => {
    queueWorkspaceSave(workspace);
  }, [workspace]);

  // Sync Tailwind dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (workspace.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [workspace.theme]);

  const pushToast = useCallback(
    (title: string, detail: string, tone: ToastMessage['tone'] = 'info') => {
      const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
      setToasts((prev) => [...prev.slice(-3), { id, title, detail, tone }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 5500);
    },
    []
  );

  const visibleSlots = useMemo(
    () => workspace.slots.slice(0, visibleSlotCount(workspace.layout)),
    [workspace.slots, workspace.layout]
  );

  const activeSlot = useMemo(
    () =>
      visibleSlots.find((s) => s.id === workspace.activeSlotId) ||
      visibleSlots[0] ||
      workspace.slots[0],
    [visibleSlots, workspace.activeSlotId, workspace.slots]
  );

  // Derive active slot's replay view state cleanly (never leaks sibling slot's replay into a live slot).
  const activeSlotIsReplay = isSlotReplaying(replaySessions, activeSlot.id);
  const replay: ReplayState = useMemo(
    () => toReplayViewState(replaySessions, activeSlot.id),
    [replaySessions, activeSlot.id]
  );

  // Stop/prune replay sessions for slots removed from the visible grid (e.g. layout shrunk),
  // and clear a slot's replay session if its provider, symbol, or timeframe changed.
  useEffect(() => {
    const visibleIds = new Set(visibleSlots.map((s) => s.id));
    setReplaySessions((prev) => {
      let next = pruneHiddenReplaySessions(prev, visibleIds);
      for (const s of visibleSlots) {
        next = clearReplaySessionIfSlotChanged(next, s);
      }
      return next;
    });
  }, [visibleSlots]);

  // Stream top-of-book bid/ask ONLY when the active slot is live (never for a replaying slot).
  useEffect(() => {
    if (activeSlotIsReplay || activeSlot.provider !== 'binance') return;
    const key = `${activeSlot.provider}:${activeSlot.symbol}`;
    const unsub = subscribeBinanceDepth(activeSlot.symbol, (snap) => {
      if (snap.bids[0] && snap.asks[0]) {
        pushBestQuote(key, { bid: snap.bids[0].price, ask: snap.asks[0].price });
      }
    });
    return unsub;
  }, [activeSlotIsReplay, activeSlot.provider, activeSlot.symbol]);

  const updateSlot = useCallback((slotId: string, patch: Partial<ChartSlotConfig>) => {
    setWorkspace((prev) => ({
      ...prev,
      slots: prev.slots.map((s) => (s.id === slotId ? { ...s, ...patch } : s)),
    }));
  }, []);

  const commitDrawingsWithUndo = useCallback(
    (slotId: string, nextDrawings: DrawingObject[], nextGroups?: DrawingGroup[]) => {
      const target = workspaceRef.current.slots.find((s) => s.id === slotId);
      if (!target) return;
      const curGroups = target.drawingGroups ?? [];
      const resolvedGroups = nextGroups ?? curGroups;
      setUndoStack((u) => [
        ...u.slice(-39),
        { slotId, drawings: target.drawings, drawingGroups: curGroups },
      ]);
      setRedoStack([]);
      setWorkspace((prev) => {
        const cur = prev.slots.find((s) => s.id === slotId);
        if (!cur) return prev;
        const symKey = `${cur.provider}:${cur.symbol}`;
        return {
          ...prev,
          slots: prev.slots.map((s) => {
            if (s.id === slotId) return { ...s, drawings: nextDrawings, drawingGroups: resolvedGroups };
            if (prev.sync.drawings && `${s.provider}:${s.symbol}` === symKey) {
              return { ...s, drawings: nextDrawings, drawingGroups: resolvedGroups };
            }
            return s;
          }),
        };
      });
      const validIds = new Set(nextDrawings.map((d) => d.id));
      setSelectedDrawingIdsBySlot((prev) => {
        const curIds = prev[slotId];
        if (!curIds || curIds.every((id) => validIds.has(id))) return prev;
        const nextIds = curIds.filter((id) => validIds.has(id));
        return { ...prev, [slotId]: nextIds };
      });
    },
    []
  );

  const openObjectTree = useCallback(() => {
    setRequestedRightTab('objects');
    setRightCollapsed(false);
    setMobilePanelOpen(true);
  }, []);

  const handleUndo = useCallback(() => {
    const u = undoStackRef.current;
    if (u.length === 0) return;
    const last = u[u.length - 1];
    const curSlot = workspaceRef.current.slots.find((s) => s.id === last.slotId);
    if (curSlot) {
      setRedoStack((r) => [
        ...r,
        {
          slotId: last.slotId,
          drawings: curSlot.drawings,
          drawingGroups: curSlot.drawingGroups ?? [],
        },
      ]);
    }
    setUndoStack((prev) => prev.slice(0, -1));
    setWorkspace((prev) => {
      const target = prev.slots.find((s) => s.id === last.slotId);
      const symKey = target ? `${target.provider}:${target.symbol}` : '';
      return {
        ...prev,
        slots: prev.slots.map((s) => {
          if (s.id === last.slotId) {
            return { ...s, drawings: last.drawings, drawingGroups: last.drawingGroups };
          }
          if (prev.sync.drawings && symKey && `${s.provider}:${s.symbol}` === symKey) {
            return { ...s, drawings: last.drawings, drawingGroups: last.drawingGroups };
          }
          return s;
        }),
      };
    });
    const validIds = new Set(last.drawings.map((d) => d.id));
    setSelectedDrawingIdsBySlot((prev) => {
      const curIds = prev[last.slotId];
      if (!curIds) return prev;
      return { ...prev, [last.slotId]: curIds.filter((id) => validIds.has(id)) };
    });
  }, []);

  const handleRedo = useCallback(() => {
    const r = redoStackRef.current;
    if (r.length === 0) return;
    const next = r[r.length - 1];
    const curSlot = workspaceRef.current.slots.find((s) => s.id === next.slotId);
    if (curSlot) {
      setUndoStack((u) => [
        ...u,
        {
          slotId: next.slotId,
          drawings: curSlot.drawings,
          drawingGroups: curSlot.drawingGroups ?? [],
        },
      ]);
    }
    setRedoStack((prev) => prev.slice(0, -1));
    setWorkspace((prev) => {
      const target = prev.slots.find((s) => s.id === next.slotId);
      const symKey = target ? `${target.provider}:${target.symbol}` : '';
      return {
        ...prev,
        slots: prev.slots.map((s) => {
          if (s.id === next.slotId) {
            return { ...s, drawings: next.drawings, drawingGroups: next.drawingGroups };
          }
          if (prev.sync.drawings && symKey && `${s.provider}:${s.symbol}` === symKey) {
            return { ...s, drawings: next.drawings, drawingGroups: next.drawingGroups };
          }
          return s;
        }),
      };
    });
    const validIds = new Set(next.drawings.map((d) => d.id));
    setSelectedDrawingIdsBySlot((prev) => {
      const curIds = prev[next.slotId];
      if (!curIds) return prev;
      return { ...prev, [next.slotId]: curIds.filter((id) => validIds.has(id)) };
    });
  }, []);

  const selectTool = useCallback((tool: DrawingToolType) => {
    setActiveTool(tool);
    setWorkspace((prev) => {
      const nextRecent = pushRecentTool(prev.recentTools, tool, 8);
      if (nextRecent === prev.recentTools) return prev;
      return { ...prev, recentTools: nextRecent };
    });
  }, []);

  const handleSelectDrawingIds = useCallback((slotId: string, ids: string[]) => {
    setSelectedDrawingIdsBySlot((prev) => {
      const cur = prev[slotId] ?? [];
      if (cur.length === ids.length && cur.every((v, idx) => v === ids[idx])) return prev;
      return { ...prev, [slotId]: ids };
    });
    const slot = workspaceRef.current.slots.find((s) => s.id === slotId);
    const first = ids.length > 0 && slot ? slot.drawings.find((d) => d.id === ids[0]) ?? null : null;
    setSelectionBySlot((prev) => {
      const nextType = first ? first.type : null;
      return prev[slotId] === nextType ? prev : { ...prev, [slotId]: nextType };
    });
  }, []);

  const handleCopySelected = useCallback(
    (slotId: string, ids: string[]) => {
      const slot = workspaceRef.current.slots.find((s) => s.id === slotId);
      if (!slot || ids.length === 0) return;
      const idSet = new Set(ids);
      const selected = slot.drawings.filter((d) => idSet.has(d.id));
      if (selected.length === 0) return;
      const clones = cloneDrawingsBatch(selected, slot.drawings);
      setClipboardDrawings(clones);
      clipboardDrawingsRef.current = clones;
      pushToast(
        'Copied',
        `${selected.length} drawing${selected.length > 1 ? 's' : ''} copied to clipboard.`,
        'info'
      );
    },
    [pushToast]
  );

  const handlePasteDrawings = useCallback(
    (slotId: string, targetPoint?: AnchorPoint) => {
      const clip = clipboardDrawingsRef.current;
      const slot = workspaceRef.current.slots.find((s) => s.id === slotId);
      if (!slot || clip.length === 0) return;
      const tfMs = timeframeToMs(slot.timeframe);
      const bars = slotBarsRef.current[slotId] || [];
      let defaultDp = 0;
      if (!targetPoint) {
        const refPrice = clip[0]?.points[0]?.price ?? bars[bars.length - 1]?.close ?? 0;
        const hi = bars.length ? Math.max(...bars.slice(-60).map((b) => b.high)) : refPrice;
        const lo = bars.length ? Math.min(...bars.slice(-60).map((b) => b.low)) : refPrice;
        defaultDp = hi > lo ? (hi - lo) * 0.025 : refPrice * 0.002;
      }
      const pasted = cloneDrawingsBatch(clip, slot.drawings, {
        dt: targetPoint ? 0 : tfMs * 3,
        dp: targetPoint ? 0 : -defaultDp,
        targetPoint,
      });
      commitDrawingsWithUndo(slotId, [...slot.drawings, ...pasted]);
      handleSelectDrawingIds(slotId, pasted.map((d) => d.id));
    },
    [commitDrawingsWithUndo, handleSelectDrawingIds]
  );

  const handleDuplicateSelected = useCallback(
    (slotId: string, ids: string[]) => {
      const slot = workspaceRef.current.slots.find((s) => s.id === slotId);
      if (!slot || ids.length === 0) return;
      const idSet = new Set(ids);
      const selected = slot.drawings.filter((d) => idSet.has(d.id));
      if (selected.length === 0) return;
      const tfMs = timeframeToMs(slot.timeframe);
      const bars = slotBarsRef.current[slotId] || [];
      const refPrice = selected[0]?.points[0]?.price ?? bars[bars.length - 1]?.close ?? 0;
      const hi = bars.length ? Math.max(...bars.slice(-60).map((b) => b.high)) : refPrice;
      const lo = bars.length ? Math.min(...bars.slice(-60).map((b) => b.low)) : refPrice;
      const dp = hi > lo ? -(hi - lo) * 0.025 : -refPrice * 0.002;
      const clones = cloneDrawingsBatch(selected, slot.drawings, {
        dt: tfMs * 3,
        dp,
      });
      commitDrawingsWithUndo(slotId, [...slot.drawings, ...clones]);
      handleSelectDrawingIds(slotId, clones.map((d) => d.id));
    },
    [commitDrawingsWithUndo, handleSelectDrawingIds]
  );

  const handleGroupSelected = useCallback(
    (slotId: string, ids: string[]) => {
      const slot = workspaceRef.current.slots.find((s) => s.id === slotId);
      if (!slot || ids.length < 2) return;
      const res = createDrawingGroup(slot.drawings, slot.drawingGroups ?? [], ids);
      commitDrawingsWithUndo(slotId, res.drawings, res.groups);
      pushToast('Grouped', `Created "${res.group.name}" with ${ids.length} drawings.`, 'info');
    },
    [commitDrawingsWithUndo, pushToast]
  );

  const handleUngroupSelected = useCallback(
    (slotId: string, ids: string[]) => {
      const slot = workspaceRef.current.slots.find((s) => s.id === slotId);
      if (!slot || ids.length === 0) return;
      const res = ungroupDrawings(slot.drawings, slot.drawingGroups ?? [], ids);
      commitDrawingsWithUndo(slotId, res.drawings, res.groups);
    },
    [commitDrawingsWithUndo]
  );

  const handleToggleLockSelected = useCallback(
    (slotId: string, ids: string[], lock: boolean) => {
      const slot = workspaceRef.current.slots.find((s) => s.id === slotId);
      if (!slot || ids.length === 0) return;
      const idSet = new Set(ids);
      commitDrawingsWithUndo(
        slotId,
        slot.drawings.map((d) => (idSet.has(d.id) ? { ...d, locked: lock } : d))
      );
    },
    [commitDrawingsWithUndo]
  );

  const handleHideSelected = useCallback(
    (slotId: string, ids: string[]) => {
      const slot = workspaceRef.current.slots.find((s) => s.id === slotId);
      if (!slot || ids.length === 0) return;
      const idSet = new Set(ids);
      commitDrawingsWithUndo(
        slotId,
        slot.drawings.map((d) => (idSet.has(d.id) ? { ...d, visible: false } : d))
      );
      handleSelectDrawingIds(slotId, []);
    },
    [commitDrawingsWithUndo, handleSelectDrawingIds]
  );

  const handleBringZSelected = useCallback(
    (slotId: string, ids: string[], dir: 'front' | 'back') => {
      const slot = workspaceRef.current.slots.find((s) => s.id === slotId);
      if (!slot || ids.length === 0) return;
      const next = bringZOrder(slot.drawings, ids, dir);
      commitDrawingsWithUndo(slotId, next);
    },
    [commitDrawingsWithUndo]
  );

  const handleRemoveSelected = useCallback(
    (slotId: string, ids: string[]) => {
      const slot = workspaceRef.current.slots.find((s) => s.id === slotId);
      if (!slot || ids.length === 0) return;
      const res = removeDrawingsWithGroupCleanup(slot.drawings, slot.drawingGroups ?? [], ids);
      if (res.removedIds.length === 0) {
        pushToast('Locked Drawing', 'Unlock drawing before removing it.', 'info');
        return;
      }
      commitDrawingsWithUndo(slotId, res.drawings, res.groups);
      handleSelectDrawingIds(
        slotId,
        (selectedDrawingIdsRef.current[slotId] ?? []).filter((id) => !res.removedIds.includes(id))
      );
    },
    [commitDrawingsWithUndo, handleSelectDrawingIds, pushToast]
  );

  // Global keyboard shortcuts (Cmd/Ctrl+K/Z/Y/C/V/D/A, Delete/Backspace, Escape, M, Alt+Tool)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput = Boolean(
        target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable)
      );
      const key = e.key.toLowerCase();
      const mod = e.metaKey || e.ctrlKey;
      const ws = workspaceRef.current;
      const currentSlotId = ws.activeSlotId || ws.slots[0]?.id;
      const currentSlot = ws.slots.find((s) => s.id === currentSlotId) || ws.slots[0];
      const currentSel = currentSlot ? selectedDrawingIdsRef.current[currentSlot.id] ?? [] : [];
      const hasOpenDialog = Boolean(document.querySelector('[role="dialog"]'));

      if (mod && key === 'k') {
        e.preventDefault();
        setSymbolModal({ open: true, mode: 'switch' });
        return;
      }
      if (e.key === 'Escape') {
        setSymbolModal((s) => ({ ...s, open: false }));
        setIndicatorsOpen(false);
        setAlertModal({ open: false });
        setSettingsOpen(false);
        setHubOpen(false);
        setMobileDrawOpen(false);
        setDetailModal((d) => ({ ...d, open: false }));
        setActiveTool('cursor');
        if (currentSlot && currentSel.length > 0) {
          handleSelectDrawingIds(currentSlot.id, []);
        }
        return;
      }

      if (inInput) return;

      if (mod && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if (mod && key === 'y') {
        e.preventDefault();
        handleRedo();
      } else if (mod && key === 'c' && currentSlot && currentSel.length > 0 && !hasOpenDialog) {
        e.preventDefault();
        handleCopySelected(currentSlot.id, currentSel);
      } else if (mod && key === 'v' && currentSlot && clipboardDrawingsRef.current.length > 0 && !hasOpenDialog) {
        e.preventDefault();
        handlePasteDrawings(currentSlot.id);
      } else if (mod && key === 'd' && currentSlot && currentSel.length > 0 && !hasOpenDialog) {
        e.preventDefault();
        handleDuplicateSelected(currentSlot.id, currentSel);
      } else if (mod && key === 'a' && currentSlot && !hasOpenDialog) {
        const visibleIds = currentSlot.drawings.filter((d) => d.visible !== false).map((d) => d.id);
        if (visibleIds.length > 0) {
          e.preventDefault();
          handleSelectDrawingIds(currentSlot.id, visibleIds);
        }
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && currentSlot && currentSel.length > 0 && !hasOpenDialog) {
        e.preventDefault();
        handleRemoveSelected(currentSlot.id, currentSel);
      } else if (e.altKey && !mod && !hasOpenDialog) {
        const altMap: Record<string, DrawingToolType> = {
          t: 'trendline',
          h: 'hline',
          v: 'vline',
          f: 'fib_retracement',
          r: 'rect',
          l: 'long_position',
          s: 'short_position',
          b: 'brush',
        };
        const mapped = altMap[key];
        if (mapped) {
          e.preventDefault();
          selectTool(mapped);
        }
      } else if (!mod && !e.altKey && !e.shiftKey && key === 'm' && !hasOpenDialog) {
        e.preventDefault();
        setMagnetStrength((m) => (m === 'off' ? 'weak' : m === 'weak' ? 'strong' : 'off'));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleUndo,
    handleRedo,
    handleSelectDrawingIds,
    handleCopySelected,
    handlePasteDrawings,
    handleDuplicateSelected,
    handleRemoveSelected,
    selectTool,
  ]);

  // Replay: advance one specific replaying slot forward (supports multiple independent replay slots).
  const stepReplaySlotOnce = useCallback(
    (targetSlotId: string, fromUser: boolean) => {
      const r = replaySessionsRef.current[targetSlotId];
      if (!r || r.pickingStart || r.cutoffTime === null) return;
      const ws = workspaceRef.current;
      const slot = ws.slots.find((s) => s.id === targetSlotId);
      if (!slot) return;
      const tfMs = timeframeToMs(slot.timeframe);
      const intrabar = r.useLowerTimeframe && intrabarSupported(tfMs);
      const bars = slotBarsRef.current[slot.id] || [];
      const adv = advanceReplay(bars, r.cutoffTime, tfMs, intrabar);
      if (adv.cutoff === null) {
        setReplaySessions((prev) => {
          const cur = prev[targetSlotId];
          if (!cur || !cur.playing) return prev;
          return { ...prev, [targetSlotId]: { ...cur, playing: false } };
        });
        if (r.playing || fromUser) pushToast('Replay', 'You have reached the latest candle.', 'info');
        return;
      }
      const nextCutoff = adv.cutoff;
      setReplaySessions((prev) => {
        const cur = prev[targetSlotId];
        if (!cur || cur.cutoffTime === null) return prev;
        return {
          ...prev,
          [targetSlotId]: {
            ...cur,
            cutoffTime: nextCutoff,
            playing: fromUser ? false : cur.playing && !adv.atEnd,
          },
        };
      });
      if (adv.atEnd && !fromUser) pushToast('Replay', 'You have reached the latest candle.', 'info');
    },
    [pushToast]
  );

  // Per-slot playback timers: each playing replay slot ticks independently at its own speed.
  const playingSignature = useMemo(
    () =>
      Object.values(replaySessions)
        .filter((s) => s.playing && !s.pickingStart && s.cutoffTime !== null)
        .map((s) => `${s.slotId}:${s.speed}:${s.useLowerTimeframe}`)
        .sort()
        .join('|'),
    [replaySessions]
  );
  useEffect(() => {
    if (!playingSignature) return;
    const timers: number[] = [];
    for (const s of Object.values(replaySessionsRef.current)) {
      if (!s.playing || s.pickingStart || s.cutoffTime === null) continue;
      const intervalMs = Math.max(100, Math.round(1000 / s.speed));
      timers.push(window.setInterval(() => stepReplaySlotOnce(s.slotId, false), intervalMs));
    }
    return () => {
      for (const t of timers) window.clearInterval(t);
    };
  }, [playingSignature, stepReplaySlotOnce]);

  // Isolated Replay Paper Trading step evaluation (NEVER calls pushLatestPrice!).
  // Evaluates every newly completed bar strictly <= cutoffTime per replaying slot in chronological order.
  const replayCutoffSignature = useMemo(
    () =>
      Object.values(replaySessions)
        .filter((s) => !s.pickingStart && s.cutoffTime !== null)
        .map((s) => `${s.slotId}:${s.cutoffTime}:${s.useLowerTimeframe}`)
        .sort()
        .join('|'),
    [replaySessions]
  );
  useEffect(() => {
    if (!replayCutoffSignature) return;
    const ws = workspaceRef.current;
    let nextAcct = ws.replayPaperAccount;
    let acctChanged = false;
    const pendingEvents: {
      title: string;
      detail: string;
      tone: ToastMessage['tone'];
      sound: 'alert' | 'fill';
    }[] = [];
    const sessionPatches: Record<string, Partial<ReplaySessionMap[string]>> = {};

    for (const s of Object.values(replaySessionsRef.current)) {
      if (s.pickingStart || s.cutoffTime === null) continue;
      const targetSlot = ws.slots.find((sl) => sl.id === s.slotId);
      if (!targetSlot) continue;
      const bars = slotBarsRef.current[targetSlot.id] || [];
      if (bars.length === 0) continue;
      const tfMs = timeframeToMs(targetSlot.timeframe);
      const intrabar = s.useLowerTimeframe && intrabarSupported(tfMs);
      const subEntry = subBarsRef.current[targetSlot.id];
      const sub = subEntry && !subEntry.failed ? subEntry.bars : [];

      const markRes = resolveReplayBarAndPrice(bars, s.cutoffTime, tfMs, intrabar, sub);
      if (markRes.ok) {
        if (s.lastReplayMark !== markRes.price || s.lastReplayBarTime !== markRes.bar.time) {
          sessionPatches[s.slotId] = {
            ...sessionPatches[s.slotId],
            lastReplayMark: markRes.price,
            lastReplayBarTime: markRes.bar.time,
          };
        }
      }

      if (s.lastEvaluatedBarTime === null) {
        // First time at this seek/start cutoff: anchor without retroactive fills.
        const anchorDone = markRes.ok ? markRes.bar.time : null;
        if (anchorDone !== null) {
          sessionPatches[s.slotId] = {
            ...sessionPatches[s.slotId],
            lastEvaluatedBarTime: anchorDone,
          };
        }
        continue;
      }

      const newlyCompleted = resolveNewlyCompletedReplayBars(
        bars,
        s.lastEvaluatedBarTime,
        s.cutoffTime,
        tfMs,
        intrabar
      );
      if (newlyCompleted.length > 0) {
        for (const bar of newlyCompleted) {
          const stepRes = stepPaperAccountOnBar(
            nextAcct,
            targetSlot.provider,
            targetSlot.symbol,
            bar.close,
            bar.high,
            bar.low,
            targetSlot.precision,
            (title, detail, tone, sound) => {
              pendingEvents.push({ title, detail, tone, sound });
            },
            { slotId: s.slotId, accountKey: 'replayPaperAccount', timestamp: bar.time }
          );
          if (stepRes.changed) {
            nextAcct = stepRes.next;
            acctChanged = true;
          }
        }
        sessionPatches[s.slotId] = {
          ...sessionPatches[s.slotId],
          lastEvaluatedBarTime: newlyCompleted[newlyCompleted.length - 1].time,
        };
      } else if (markRes.ok) {
        // Update stored replay mark on open positions owned by this slot without firing bar-close triggers.
        const updatedPositions = nextAcct.positions.map((p) => {
          if (
            p.provider === targetSlot.provider &&
            p.symbol === targetSlot.symbol &&
            (!p.slotId || p.slotId === s.slotId) &&
            p.lastReplayPrice !== markRes.price
          ) {
            acctChanged = true;
            return { ...p, lastReplayPrice: markRes.price };
          }
          return p;
        });
        if (acctChanged) {
          nextAcct = { ...nextAcct, positions: updatedPositions };
        }
      }
    }

    if (Object.keys(sessionPatches).length > 0) {
      setReplaySessions((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const [sid, patch] of Object.entries(sessionPatches)) {
          if (next[sid]) {
            next[sid] = { ...next[sid], ...patch };
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }

    if (acctChanged) {
      workspaceRef.current = { ...workspaceRef.current, replayPaperAccount: nextAcct };
      setWorkspace((prev) => ({ ...prev, replayPaperAccount: nextAcct }));
    }

    for (const ev of pendingEvents) {
      playAlertChime(ev.sound);
      pushToast(ev.title, ev.detail, ev.tone);
    }
  }, [replayCutoffSignature, replayDataVersion, pushToast]);

  const handleSelectSymbol = useCallback(
    (sym: Pick<SymbolInfo, 'provider' | 'symbol' | 'displayName' | 'precision'>) => {
      setUndoStack([]);
      setRedoStack([]);
      setSelectedDrawingIdsBySlot({});
      setSelectionBySlot({});
      setWorkspace((prev) => {
        // Drawings & drawing groups belong to a symbol, not to the chart slot: stash the old pair's, load the new pair's.
        const store: Record<string, DrawingObject[]> = { ...(prev.drawingsBySymbol || {}) };
        const groupStore: Record<string, DrawingGroup[]> = { ...(prev.drawingGroupsBySymbol || {}) };
        const newKey = `${sym.provider}:${sym.symbol}`;
        const updateOne = (s: ChartSlotConfig): ChartSlotConfig => {
          const oldKey = `${s.provider}:${s.symbol}`;
          if (oldKey === newKey) {
            return { ...s, displayName: sym.displayName, precision: sym.precision };
          }
          store[oldKey] = s.drawings;
          groupStore[oldKey] = s.drawingGroups ?? [];
          return {
            ...s,
            provider: sym.provider,
            symbol: sym.symbol,
            displayName: sym.displayName,
            precision: sym.precision,
            drawings: store[newKey] ?? [],
            drawingGroups: groupStore[newKey] ?? [],
          };
        };
        const slots = prev.slots.map((s) => {
          if (prev.sync.symbol) return updateOne(s);
          return s.id === activeSlot.id ? updateOne(s) : s;
        });
        return { ...prev, slots, drawingsBySymbol: store, drawingGroupsBySymbol: groupStore };
      });
    },
    [activeSlot.id]
  );

  const toggleScriptOnSlot = useCallback((scriptId: string, slotId: string) => {
    setWorkspace((prev) => ({
      ...prev,
      customScripts: prev.customScripts.map((sc) => {
        if (sc.id !== scriptId) return sc;
        const exists = sc.enabledOnSlots.includes(slotId);
        return { ...sc, enabledOnSlots: exists ? sc.enabledOnSlots.filter((id) => id !== slotId) : [...sc.enabledOnSlots, slotId] };
      }),
    }));
  }, []);

  /** Stars / un-stars a timeframe. The first star also shows the floating panel so the result is visible at once. */
  const toggleFavoriteTimeframe = useCallback((tf: Timeframe) => {
    setWorkspace((prev) => {
      const has = prev.favoriteTimeframes.includes(tf);
      return {
        ...prev,
        favoriteTimeframes: has ? prev.favoriteTimeframes.filter((t) => t !== tf) : [...prev.favoriteTimeframes, tf],
        showFavoriteTimeframesBar: !has && !prev.showFavoriteTimeframesBar ? true : prev.showFavoriteTimeframesBar,
      };
    });
  }, []);
  const toggleTimeframePanel = useCallback(
    () => setWorkspace((prev) => ({ ...prev, showFavoriteTimeframesBar: !prev.showFavoriteTimeframesBar })),
    []
  );

  /** Saves a new order of the active watchlist (drag and drop on desktop, drag handles on phones). */
  const handleReorderWatchlist = useCallback((nextItems: WatchlistItem[]) => {
    setWorkspace((prev) => ({
      ...prev,
      watchlist: nextItems,
      watchlists: prev.watchlists.map((wl) => (wl.id === prev.activeWatchlistId ? { ...wl, items: nextItems } : wl)),
    }));
  }, []);

  const handleChangeTimeframe = useCallback(
    (tf: Timeframe) => {
      setWorkspace((prev) => ({
        ...prev,
        slots: prev.slots.map((s) => {
          if (prev.sync.interval) return { ...s, timeframe: tf };
          return s.id === activeSlot.id ? { ...s, timeframe: tf } : s;
        }),
      }));
    },
    [activeSlot.id]
  );

  const handleSlotBarsLoaded = useCallback((sId: string, loadedBars: Bar[]) => {
    const prev = slotBarsRef.current[sId];
    slotBarsRef.current[sId] = loadedBars;
    if (prev !== loadedBars && replaySessionsRef.current[sId]) {
      setReplayDataVersion((v) => v + 1);
    }
  }, []);

  const handleSlotSubBarsLoaded = useCallback((sId: string, rows: Bar[], failed: boolean) => {
    const prev = subBarsRef.current[sId];
    const same =
      prev &&
      prev.failed === failed &&
      prev.bars.length === rows.length &&
      (rows.length === 0 || prev.bars[rows.length - 1]?.time === rows[rows.length - 1]?.time);
    subBarsRef.current[sId] = { bars: rows, failed };
    if (!same && replaySessionsRef.current[sId]) {
      setReplayDataVersion((v) => v + 1);
    }
  }, []);

  const handleLiveBarTick = useCallback(
    (slotId: string, bar: Bar, history: Bar[]) => {
      const curWorkspace = workspaceRef.current;
      const slot = curWorkspace.slots.find((s) => s.id === slotId);
      if (!slot) return;
      // Strict Replay Isolation: never allow live WebSocket ticks to mutate state for any slot currently in Bar Replay.
      // Uses replaySessionsRef to eliminate stale-closure races.
      if (isSlotReplaying(replaySessionsRef.current, slotId)) {
        return;
      }

      const key = `${slot.provider}:${slot.symbol}`;
      const price = bar.close;
      const prevPrice = prevTickValuesRef.current[key] ?? price;
      prevTickValuesRef.current[key] = price;
      pushLatestPrice(key, price);

      let changed = false;
      let nextAlerts = curWorkspace.alerts;
      const addedAlertLogs = [...curWorkspace.alertHistory];
      let nextPaper = curWorkspace.paperAccount;
      const now = Date.now();

      const pendingToasts: { title: string; detail: string; tone: ToastMessage['tone'] }[] = [];
      const pendingSounds: ('alert' | 'fill')[] = [];
      const pendingNotifications: string[] = [];
      const pendingWebhooks: { url: string; body: string }[] = [];

      // 1. Evaluate Active Alerts (Price, Indicator, Drawing, Strategy, Channels, Expiry)
      const matchingAlerts = curWorkspace.alerts.filter(
        (a) => a.active && a.provider === slot.provider && a.symbol === slot.symbol
      );
      if (matchingAlerts.length > 0) {
        let rsiNow: number | null = null;
        if (matchingAlerts.some((a) => a.condition.startsWith('rsi_')) && history.length >= 16) {
          const rSeries = calcRSI(history.map((b) => b.close), 14);
          rsiNow = rSeries[rSeries.length - 1];
        }

        nextAlerts = curWorkspace.alerts.map((al) => {
          if (!al.active || al.provider !== slot.provider || al.symbol !== slot.symbol) return al;
          if (al.expiresAt && now > al.expiresAt) {
            changed = true;
            return { ...al, active: false };
          }
          if (al.frequency === 'every_bar' && al.lastTriggeredBarTime === bar.time) return al;
          if (al.frequency === 'every_bar_close' && !bar.closed) return al;
          if (
            al.frequency === 'every_minute' &&
            al.lastTriggeredAt &&
            now - al.lastTriggeredAt < 60_000
          ) {
            return al;
          }

          let curVal = price;
          let prevVal = prevPrice;
          let targetVal = al.targetPrice;

          if (al.source === 'indicator' && al.sourceId && history.length > 5) {
            const ind = slot.indicators.find((i) => i.id === al.sourceId);
            if (ind) {
              const comp = computeIndicator(ind, history);
              const ser = comp.series[0]?.values;
              if (ser && ser.length >= 2) {
                const vNow = ser[ser.length - 1];
                const vPrev = ser[ser.length - 2];
                if (vNow !== null && vPrev !== null) {
                  curVal = vNow;
                  prevVal = vPrev;
                }
              }
            }
          } else if (al.source === 'drawing' && al.sourceId) {
            const drw = slot.drawings.find((d) => d.id === al.sourceId);
            if (drw) {
              const interp = interpolateDrawingPrice(drw, bar.time);
              if (interp !== null) targetVal = interp;
            }
          }

          const prevAlertVal = al.lastValue ?? prevVal;
          let fired = false;

          if (al.source === 'strategy') {
            const enabledScripts = curWorkspace.customScripts.filter((sc) =>
              sc.enabledOnSlots.includes(slot.id)
            );
            for (const sc of enabledScripts) {
              const res = executePineScript(sc.id, sc.name, sc.code, history);
              const lastMarker = res.markers[res.markers.length - 1];
              if (lastMarker && lastMarker.time === bar.time) fired = true;
            }
          } else if (al.condition === 'crossing') {
            fired =
              (prevAlertVal < targetVal && curVal >= targetVal) ||
              (prevAlertVal > targetVal && curVal <= targetVal);
          } else if (al.condition === 'crossing_up') {
            fired = prevAlertVal < targetVal && curVal >= targetVal;
          } else if (al.condition === 'crossing_down') {
            fired = prevAlertVal > targetVal && curVal <= targetVal;
          } else if (al.condition === 'greater') {
            fired = curVal > targetVal;
          } else if (al.condition === 'less') {
            fired = curVal < targetVal;
          } else if (
            al.condition === 'enter_channel' &&
            al.upperTarget !== undefined &&
            al.lowerTarget !== undefined
          ) {
            const hi = Math.max(al.upperTarget, al.lowerTarget);
            const lo = Math.min(al.upperTarget, al.lowerTarget);
            const wasOut = prevAlertVal > hi || prevAlertVal < lo;
            const isIn = curVal <= hi && curVal >= lo;
            fired = wasOut && isIn;
          } else if (
            al.condition === 'exit_channel' &&
            al.upperTarget !== undefined &&
            al.lowerTarget !== undefined
          ) {
            const hi = Math.max(al.upperTarget, al.lowerTarget);
            const lo = Math.min(al.upperTarget, al.lowerTarget);
            const wasIn = prevAlertVal <= hi && prevAlertVal >= lo;
            const isOut = curVal > hi || curVal < lo;
            fired = wasIn && isOut;
          } else if (al.condition === 'percent_up' && al.basePrice && al.threshold) {
            fired = ((curVal - al.basePrice) / al.basePrice) * 100 >= al.threshold;
          } else if (al.condition === 'percent_down' && al.basePrice && al.threshold) {
            fired = ((al.basePrice - curVal) / al.basePrice) * 100 >= al.threshold;
          } else if (al.condition === 'amount_up' && al.basePrice && al.threshold) {
            fired = curVal - al.basePrice >= al.threshold;
          } else if (al.condition === 'amount_down' && al.basePrice && al.threshold) {
            fired = al.basePrice - curVal >= al.threshold;
          } else if (al.condition === 'rsi_overbought' && rsiNow !== null) {
            fired = rsiNow >= 70;
          } else if (al.condition === 'rsi_oversold' && rsiNow !== null) {
            fired = rsiNow <= 30;
          }

          if (!fired) {
            if (al.lastValue !== curVal) {
              changed = true;
              return { ...al, lastValue: curVal };
            }
            return al;
          }

          changed = true;
          const formattedMsg = (al.note || `${al.displayName} alert triggered @ {{price}}`)
            .replace(/\{\{symbol\}\}/g, al.displayName)
            .replace(/\{\{price\}\}/g, formatPrice(price, slot.precision))
            .replace(/\{\{time\}\}/g, formatFullTimestamp(now, curWorkspace.chartSettings.timezone));

          if (al.sound) pendingSounds.push('alert');
          if (al.popup !== false) {
            pendingToasts.push({
              title: `Alert · ${al.name || al.displayName}`,
              detail: formattedMsg,
              tone: 'alert',
            });
          }
          if (al.notification && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            pendingNotifications.push(formattedMsg);
          }
          if (al.webhookUrl) {
            pendingWebhooks.push({
              url: al.webhookUrl,
              body: JSON.stringify({
                symbol: al.symbol,
                price,
                time: now,
                message: formattedMsg,
              }),
            });
          }

          addedAlertLogs.unshift({
            id: `log_${now}_${Math.random().toString(36).slice(2, 5)}`,
            time: now,
            price,
            message: formattedMsg,
          });

          return {
            ...al,
            active: al.frequency === 'once' ? false : true,
            triggeredAt: now,
            lastTriggeredAt: now,
            lastTriggeredBarTime: bar.time,
            lastValue: curVal,
          };
        });
      }

      // 2. Paper Trading engine on live ticks (strictly live paperAccount only)
      const paperRes = stepPaperAccountOnBar(
        nextPaper,
        slot.provider,
        slot.symbol,
        price,
        bar.high,
        bar.low,
        slot.precision,
        (title, detail, tone, sound) => {
          pendingSounds.push(sound);
          pendingToasts.push({ title, detail, tone });
        },
        { accountKey: 'paperAccount', timestamp: bar.time }
      );
      if (paperRes.changed) {
        changed = true;
        nextPaper = paperRes.next;
      }

      if (changed) {
        const slicedLogs = addedAlertLogs.slice(0, 100);
        workspaceRef.current = {
          ...curWorkspace,
          alerts: nextAlerts,
          alertHistory: slicedLogs,
          paperAccount: nextPaper,
        };
        setWorkspace((prev) => ({
          ...prev,
          alerts: nextAlerts,
          alertHistory: slicedLogs,
          paperAccount: nextPaper,
        }));
      }

      for (const s of pendingSounds) playAlertChime(s);
      for (const t of pendingToasts) pushToast(t.title, t.detail, t.tone);
      for (const body of pendingNotifications) {
        try {
          new Notification(`ApexChart Alert · ${slot.displayName}`, { body });
        } catch {
          // Ignore browser notification error
        }
      }
      for (const wh of pendingWebhooks) {
        void fetch(wh.url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: wh.body,
        }).catch(() => {});
      }
    },
    [pushToast]
  );

  /** Resolve current replay price strictly for a specific slot's bars <= cutoffTime (never live prices). */
  const resolveSlotReplayPrice = useCallback((slotId: string) => {
    const s = replaySessionsRef.current[slotId];
    if (!s) return { ok: false as const, reason: 'Slot is not in replay mode.' };
    const slot = workspaceRef.current.slots.find((sl) => sl.id === slotId);
    if (!slot) return { ok: false as const, reason: 'Chart slot no longer exists.' };
    if (s.pickingStart || s.cutoffTime === null) {
      return { ok: false as const, reason: 'Select a replay start candle before trading.' };
    }
    const bars = slotBarsRef.current[slotId] || [];
    const tfMs = timeframeToMs(slot.timeframe);
    const intrabar = s.useLowerTimeframe && intrabarSupported(tfMs);
    const subEntry = subBarsRef.current[slotId];
    const sub = subEntry && !subEntry.failed ? subEntry.bars : [];
    return resolveReplayBarAndPrice(bars, s.cutoffTime, tfMs, intrabar, sub);
  }, []);

  const handlePlacePaperOrder = useCallback(
    (orderInput: Omit<PaperOrder, 'id' | 'status' | 'createdAt'>, explicitSlotId?: string) => {
      const targetSlotId = explicitSlotId || workspaceRef.current.activeSlotId || activeSlot.id;
      const sessions = replaySessionsRef.current;
      const slotIsReplay = isSlotReplaying(sessions, targetSlotId);
      const replayRes = slotIsReplay ? resolveSlotReplayPrice(targetSlotId) : null;

      const op = placePaperOrder(workspaceRef.current, {
        orderInput,
        slotId: targetSlotId,
        replaySessions: sessions,
        replayPrice: replayRes?.ok ? replayRes.price : null,
        replayBarTime: replayRes?.ok ? replayRes.bar.time : null,
        replayError: replayRes && !replayRes.ok ? replayRes.reason : undefined,
        liveBestQuotes: slotIsReplay ? undefined : bestQuotes,
        liveLatestPrices: slotIsReplay ? undefined : latestPrices,
      });

      if (!op.ok) {
        for (const ev of op.events) pushToast(ev.title, ev.detail, ev.tone);
        return;
      }

      workspaceRef.current = op.workspace;
      setWorkspace(op.workspace);
      for (const ev of op.events) {
        if (ev.sound) playAlertChime(ev.sound);
        pushToast(ev.title, ev.detail, ev.tone);
      }
    },
    [activeSlot.id, bestQuotes, latestPrices, pushToast, resolveSlotReplayPrice]
  );

  const handleClosePosition = useCallback(
    (posId: string, explicitAccountKey?: PaperAccountKey) => {
      const sessions = replaySessionsRef.current;
      const preferred =
        explicitAccountKey ?? getAccountKeyForSlot(sessions, workspaceRef.current.activeSlotId || activeSlot.id);
      // Locate owning position to compute its owning slot's replay price if applicable.
      const ownerPos =
        workspaceRef.current[preferred].positions.find((p) => p.id === posId) ||
        workspaceRef.current[preferred === 'replayPaperAccount' ? 'paperAccount' : 'replayPaperAccount'].positions.find((p) => p.id === posId);
      const replayOverride =
        ownerPos?.slotId && isSlotReplaying(sessions, ownerPos.slotId)
          ? (() => {
              const r = resolveSlotReplayPrice(ownerPos.slotId);
              return r.ok ? r.price : null;
            })()
          : null;

      const op = closePaperPosition(workspaceRef.current, {
        posId,
        preferredAccount: preferred,
        replaySessions: sessions,
        replayPriceOverride: replayOverride,
        liveLatestPrices: latestPrices,
      });

      if (!op.ok) {
        for (const ev of op.events) pushToast(ev.title, ev.detail, ev.tone);
        return;
      }

      workspaceRef.current = op.workspace;
      setWorkspace(op.workspace);
      for (const ev of op.events) {
        if (ev.sound) playAlertChime(ev.sound);
        pushToast(ev.title, ev.detail, ev.tone);
      }
    },
    [activeSlot.id, latestPrices, pushToast, resolveSlotReplayPrice]
  );

  const handleCancelOrder = useCallback(
    (orderId: string, explicitAccountKey?: PaperAccountKey) => {
      const preferred =
        explicitAccountKey ??
        getAccountKeyForSlot(replaySessionsRef.current, workspaceRef.current.activeSlotId || activeSlot.id);
      const op = cancelPaperOrder(workspaceRef.current, { orderId, preferredAccount: preferred });
      if (!op.ok) return;
      workspaceRef.current = op.workspace;
      setWorkspace(op.workspace);
    },
    [activeSlot.id]
  );

  const handleUpdatePositionSLTP = useCallback(
    (posId: string, stopLoss?: number, takeProfit?: number, explicitAccountKey?: PaperAccountKey) => {
      const preferred =
        explicitAccountKey ??
        getAccountKeyForSlot(replaySessionsRef.current, workspaceRef.current.activeSlotId || activeSlot.id);
      const op = updatePaperPositionSLTP(workspaceRef.current, {
        posId,
        preferredAccount: preferred,
        stopLoss,
        takeProfit,
      });
      if (!op.ok) return;
      workspaceRef.current = op.workspace;
      setWorkspace(op.workspace);
    },
    [activeSlot.id]
  );

  /** Draws what the chart AI asked for. Everything it adds carries `ai_` ids so "clear" removes only those. */
  const applyAiActions = (actions: ChartAction[]): string[] => {
    const slot = activeSlot;
    const bars = slotBarsRef.current[slot.id] || [];
    if (!bars.length) return [];
    const last = bars[bars.length - 1];
    const secs = last.time < 1e11;
    const at = (iso?: string, fallback = last.time) => {
      const ms = iso ? Date.parse(iso.length <= 16 ? `${iso}Z` : iso) : NaN;
      return Number.isFinite(ms) ? (secs ? Math.floor(ms / 1000) : ms) : fallback;
    };
    const span = bars.length > 40 ? bars[bars.length - 40].time : bars[0].time;
    const fmt = (n: number) => n.toFixed(slot.precision);
    const made: DrawingObject[] = [];
    const notes: string[] = [];
    let clear = false;
    let n = 0;
    const mk = (type: DrawingObject['type'], points: AnchorPoint[], style: Partial<DrawingStyle> = {}, extra: Partial<DrawingObject> = {}) => {
      made.push({ id: `ai_${Date.now().toString(36)}_${n++}`, type, paneId: 'main', points, style: { ...getDefaultStyle(type), ...style }, ...extra } as DrawingObject);
    };
    for (const a of actions) {
      try {
        if (a.tool === 'clear') { clear = true; notes.push('Cleared my drawings'); }
        else if (a.tool === 'hline') { mk('hline', [{ time: last.time, price: a.price }], a.color ? { color: a.color } : {}, a.label ? { text: a.label } : {}); notes.push(`Level ${fmt(a.price)}${a.label ? ` · ${a.label}` : ''}`); }
        else if (a.tool === 'trendline') { mk('trendline', [{ time: at(a.time1), price: a.price1 }, { time: at(a.time2), price: a.price2 }], a.color ? { color: a.color } : {}, a.label ? { text: a.label } : {}); notes.push(`Trend line ${fmt(a.price1)} → ${fmt(a.price2)}`); }
        else if (a.tool === 'zone') { const c = a.color ?? '#2962FF'; mk('rect', [{ time: at(a.time_from, span), price: a.top }, { time: at(a.time_to, last.time), price: a.bottom }], { color: c, fillColor: c, fillOpacity: 0.18 }, a.label ? { text: a.label } : {}); notes.push(`Zone ${fmt(a.bottom)}–${fmt(a.top)}${a.label ? ` · ${a.label}` : ''}`); }
        else if (a.tool === 'position') { const t0 = at(a.time); const t1 = secs ? t0 + 60 * 60 * 24 : t0 + 86400000; mk(a.side === 'long' ? 'long_position' : 'short_position', [{ time: t0, price: a.entry }, { time: t1, price: a.target }, { time: t1, price: a.stop }]); notes.push(`${a.side === 'long' ? 'Long' : 'Short'} plan ${fmt(a.entry)} · SL ${fmt(a.stop)} · TP ${fmt(a.target)}`); }
        else if (a.tool === 'fib') { mk('fib_retracement', [{ time: at(a.time1), price: a.price1 }, { time: at(a.time2), price: a.price2 }]); notes.push('Fibonacci retracement'); }
        else if (a.tool === 'text') { mk('text', [{ time: at(a.time), price: a.price }], a.color ? { color: a.color, textColor: a.color } : {}, { text: a.text }); notes.push(`Label “${a.text}”`); }
      } catch (err) { console.error("ai action failed", a, err); }
    }
    const kept = clear ? slot.drawings.filter((d) => !d.id.startsWith('ai_')) : slot.drawings;
    commitDrawingsWithUndo(slot.id, [...kept, ...made]);
    return notes;
  };

  /** What the AI sees: a snapshot of the chart plus the numbers behind it. */
  const getChartShare = (): ChartShare => {
    const slot = activeSlot;
    const bars = slotBarsRef.current[slot.id] || [];
    const tail = bars.slice(-80);
    const p = slot.precision;
    const rows = tail.map((b) => `${new Date(b.time < 1e11 ? b.time * 1000 : b.time).toISOString().slice(0, 16)} O${b.open.toFixed(p)} H${b.high.toFixed(p)} L${b.low.toFixed(p)} C${b.close.toFixed(p)}`);
    const hi = Math.max(...tail.map((b) => b.high)), lo = Math.min(...tail.map((b) => b.low));
    const acct = activeSlotIsReplay ? workspace.replayPaperAccount : workspace.paperAccount;
    const mine = acct.positions.filter((x) => x.symbol === slot.symbol);
    const lines = [
      `Symbol ${slot.displayName} (${slot.symbol}), timeframe ${slot.timeframe}${activeSlotIsReplay ? ', in bar replay' : ''}`,
      tail.length ? `Last close ${tail[tail.length - 1].close.toFixed(p)}, range of last ${tail.length} bars ${lo.toFixed(p)} to ${hi.toFixed(p)}` : 'No candles loaded',
      `Indicators: ${slot.indicators.filter((i) => i.visible).map((i) => i.name).join(', ') || 'none'}`,
      `Drawings: ${slot.drawings.map((d) => `${d.type}[${d.points.map((pt) => pt.price.toFixed(p)).join('..')}]`).join('; ') || 'none'}`,
      `Open paper positions: ${mine.map((x) => `${x.side} ${x.qty} @ ${x.entryPrice.toFixed(p)} SL ${x.stopLoss ?? '-'} TP ${x.takeProfit ?? '-'}`).join('; ') || 'none'}`,
      'Recent candles (time UTC, oldest first):',
      ...rows,
    ];
    return {
      image: canvasHandlesRef.current[slot.id]?.capturePng() ?? null,
      data: lines.join('\n'),
      label: `${slot.displayName} · ${slot.timeframe}`,
    };
  };

  const handleTakeSnapshot = () => {
    const handle = canvasHandlesRef.current[activeSlot.id];
    const dataUrl = handle?.capturePng();
    if (!dataUrl) return;
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${activeSlot.symbol}-${activeSlot.timeframe}.png`;
    a.click();
    pushToast('Snapshot Saved', `Downloaded ${activeSlot.symbol}-${activeSlot.timeframe}.png`, 'info');
  };

  const handleExportWorkspace = () => {
    const blob = new Blob([JSON.stringify(workspace, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `apexchart-workspace-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast('Workspace Exported', 'Saved layouts, drawings, scripts, and alerts to JSON.', 'info');
  };

  const handleImportWorkspace = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (parsed && Array.isArray(parsed.slots)) {
          setWorkspace((prev) => ({ ...prev, ...parsed }));
          pushToast('Workspace Restored', 'Successfully imported saved layout and studies.', 'success');
        }
      } catch {
        pushToast('Import Failed', 'Invalid workspace JSON file.', 'alert');
      }
    };
    reader.readAsText(file);
  };

  const inferCategory = useCallback(
    (provider: ProviderId, symbol: string): SymbolInfo['category'] => {
      const wlMatch = workspaceRef.current.watchlist.find(
        (w) => w.provider === provider && w.symbol === symbol
      );
      if (wlMatch) return wlMatch.category;
      if (provider === 'binance') return 'crypto';
      if (provider === 'bybit') return 'crypto';
      if (provider === 'bybittf') return /^(XAU|XAG|XPT|XPD|CL|BZ|NG|HG|PAXG)/.test(symbol) ? 'commodities' : /^(EUR|GBP|AUD|NZD|USD|CAD|CHF|JPY)[A-Z]{3}USDT/.test(symbol) ? 'forex' : 'indices';
      if (provider === 'binancefx') return /^(XAU|XAG|XPT|XPD|CL|BZ|NG|HG)/.test(symbol) ? 'commodities' : 'indices';
      if (isBrokerProvider(provider)) return cachedBrokerCategory(provider, symbol) ?? guessCategory(symbol);
      if (symbol.startsWith('OTC_')) return 'indices';
      if (symbol.includes('XAU') || symbol.includes('XAG')) return 'commodities';
      if (symbol.startsWith('frx')) return 'forex';
      return 'synthetics';
    },
    []
  );

  const openSymbolDetailForSlot = useCallback(
    (
      sym: Pick<SymbolInfo, 'provider' | 'symbol' | 'displayName' | 'precision'> & {
        category?: SymbolInfo['category'];
      },
      initialTab: 'overview' | 'technicals' | 'specs' = 'overview',
      livePriceOverride?: number
    ) => {
      const key = `${sym.provider}:${sym.symbol}`;
      setDetailModal({
        open: true,
        initialTab,
        livePrice: livePriceOverride ?? latestPrices[key],
        symbolInfo: {
          provider: sym.provider,
          symbol: sym.symbol,
          displayName: sym.displayName,
          precision: sym.precision,
          category: sym.category || inferCategory(sym.provider, sym.symbol),
        },
      });
    },
    [inferCategory, latestPrices]
  );

  const handleExportCsv = useCallback(() => {
    const bars = slotBarsRef.current[activeSlot.id] || [];
    if (bars.length === 0) {
      pushToast('No Chart Data', 'Wait for historical candles to finish loading before exporting.', 'alert');
      return;
    }
    const header = 'time_iso,timestamp_ms,open,high,low,close,volume';
    const rows = bars.map(
      (b) => `${new Date(b.time < 1e11 ? b.time * 1000 : b.time).toISOString()},${b.time},${b.open},${b.high},${b.low},${b.close},${b.volume}`
    );
    const csv = [header, ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeSlot.symbol}_${activeSlot.timeframe}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast('CSV Exported', `Downloaded ${bars.length} candles for ${activeSlot.displayName}.`, 'success');
  }, [activeSlot.id, activeSlot.symbol, activeSlot.timeframe, activeSlot.displayName, pushToast]);

  const handlePublishIdea = useCallback(
    (idea: Omit<PublishedIdea, 'id' | 'createdAt' | 'imageId'>, screenshot: string | null) => {
      const id = `idea_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
      const imageId = screenshot ? `img_${id}` : undefined;
      if (imageId && screenshot) {
        compressImage(screenshot).then((c) => putImage(imageId, c)).catch(() => putImage(imageId, screenshot));
      }
      const fullIdea: PublishedIdea = { ...idea, id, imageId, createdAt: Date.now() };
      setWorkspace((prev) => ({ ...prev, publishedIdeas: [fullIdea, ...(prev.publishedIdeas || [])] }));
      pushToast('Trade Saved', `Added "${fullIdea.title}" to your journal.`, 'success');
    },
    [pushToast]
  );

  const handleImportIdeas = useCallback((incoming: PublishedIdea[]): number => {
    const have = new Set((workspaceRef.current.publishedIdeas || []).map((x) => x.id));
    const fresh = incoming.filter((x) => x && typeof x.id === 'string' && !have.has(x.id));
    if (fresh.length === 0) return 0;
    setWorkspace((prev) => {
      const ids = new Set((prev.publishedIdeas || []).map((x) => x.id));
      const add = fresh.filter((x) => !ids.has(x.id));
      return { ...prev, publishedIdeas: [...(prev.publishedIdeas || []), ...add].sort((a, b) => b.createdAt - a.createdAt) };
    });
    return fresh.length;
  }, []);

  const handleUpdateIdea = useCallback((id: string, patch: Partial<PublishedIdea>) => {
    setWorkspace((prev) => ({ ...prev, publishedIdeas: (prev.publishedIdeas || []).map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
  }, []);

  const handleDeleteIdea = useCallback((id: string) => {
    setWorkspace((prev) => {
      const gone = (prev.publishedIdeas || []).find((x) => x.id === id);
      if (gone?.imageId) void deleteImage(gone.imageId);
      return { ...prev, publishedIdeas: (prev.publishedIdeas || []).filter((x) => x.id !== id) };
    });
  }, []);

  /** AI chat -> Explore library. Updates the existing entry when the same script is sent again. */
  const handleSendToExplore = useCallback(
    async (p: { scriptId: string; name: string; code: string; description: string; screenshot: string | null }) => {
      const existing = (workspace.indicatorLibrary || []).find((e) => e.scriptId === p.scriptId);
      const id = existing?.id ?? `ind_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
      let imageId = existing?.imageId;
      if (p.screenshot) {
        imageId = imageId ?? `img_${id}`;
        await putImage(imageId, await compressImage(p.screenshot, 1400, 0.86));
      }
      const now = Date.now();
      const entry: IndicatorEntry = {
        id, scriptId: p.scriptId, name: p.name, code: p.code, description: p.description, imageId, locked: existing?.locked,
        symbol: activeSlot.displayName, timeframe: activeSlot.timeframe,
        createdAt: existing?.createdAt ?? now, updatedAt: now,
      };
      setWorkspace((prev) => {
        const list = prev.indicatorLibrary || [];
        return { ...prev, indicatorLibrary: list.some((e) => e.id === id) ? list.map((e) => (e.id === id ? entry : e)) : [entry, ...list] };
      });
      pushToast(existing ? 'Explore updated' : 'Sent to Explore', `"${p.name}" is in your indicator library.`, 'success');
    },
    [workspace.indicatorLibrary, activeSlot.displayName, activeSlot.timeframe, pushToast]
  );

  /** Pine editor Save -> Explore library (no AI needed). The same script updates its card. */
  const handleSaveScriptToExplore = useCallback(
    async (p: { scriptId: string; name: string; code: string }) => {
      const kind: IndicatorEntry['kind'] = /(^|[^.\w])strategy\s*\(/.test(p.code) ? 'strategy' : 'indicator';
      const existing = (workspace.indicatorLibrary || []).find((e) => e.scriptId === p.scriptId);
      const id = existing?.id ?? `ind_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
      // chart picture only when this script is drawn on the chart right now
      const onChart = !!workspace.customScripts.find((sc) => sc.id === p.scriptId)?.enabledOnSlots.includes(activeSlot.id);
      let imageId = existing?.imageId;
      const png = onChart ? canvasHandlesRef.current[activeSlot.id]?.capturePng() ?? null : null;
      if (png) {
        try { imageId = imageId ?? `img_${id}`; await putImage(imageId, await compressImage(png, 1400, 0.86)); } catch { /* the entry is still saved */ }
      }
      const header = p.code.split('\n').map((l) => l.trim()).filter((l) => /^\/\/(?!\s*@version)/.test(l)).map((l) => l.replace(/^\/\/+\s?/, '')).slice(0, 3).join(' ').trim();
      const now = Date.now();
      const entry: IndicatorEntry = {
        id, scriptId: p.scriptId, kind, name: p.name, code: p.code, locked: existing?.locked,
        description: existing?.description || header || (kind === 'strategy' ? 'A strategy saved from the Pine editor. Open the Strategy Tester to backtest it.' : 'An indicator saved from the Pine editor.'),
        imageId, symbol: activeSlot.displayName, timeframe: activeSlot.timeframe,
        createdAt: existing?.createdAt ?? now, updatedAt: now,
      };
      setWorkspace((prev) => {
        const list = prev.indicatorLibrary || [];
        return { ...prev, indicatorLibrary: list.some((e) => e.id === id) ? list.map((e) => (e.id === id ? entry : e)) : [entry, ...list] };
      });
      pushToast(existing ? 'Explore updated' : 'Saved to Explore', `"${p.name}" is in Explore. Tap Add to chart there any time.`, 'success');
    },
    [workspace.indicatorLibrary, workspace.customScripts, activeSlot.id, activeSlot.displayName, activeSlot.timeframe, pushToast]
  );

  /** Explore -> put the saved script on the active chart (or take it off). Brings the script back if it was deleted from the editor. */
  const handleToggleLibraryScript = useCallback(
    (entry: IndicatorEntry) => {
      let sid = entry.scriptId;
      const existing = workspace.customScripts.find((s) => s.id === sid);
      if (!existing) {
        sid = `script_${Date.now()}`;
        const sc: CustomScript = { id: sid, name: entry.name, code: entry.code, enabledOnSlots: [activeSlot.id], updatedAt: Date.now() };
        setWorkspace((prev) => ({
          ...prev,
          customScripts: [sc, ...prev.customScripts],
          indicatorLibrary: (prev.indicatorLibrary || []).map((e) => (e.id === entry.id ? { ...e, scriptId: sid } : e)),
        }));
        pushToast('Added to chart', `"${entry.name}" is on ${activeSlot.displayName}.`, 'success');
        setMobileTab('chart');
        return;
      }
      const wasOn = existing.enabledOnSlots.includes(activeSlot.id);
      toggleScriptOnSlot(sid, activeSlot.id);
      pushToast(wasOn ? 'Removed from chart' : 'Added to chart', `"${entry.name}" ${wasOn ? 'was removed from' : 'is on'} ${activeSlot.displayName}.`, 'success');
      if (!wasOn) setMobileTab('chart');
    },
    [workspace.customScripts, activeSlot.id, activeSlot.displayName, toggleScriptOnSlot, pushToast]
  );

  const handleOpenIndicator = useCallback(
    (entry: IndicatorEntry, withAi: boolean, backtest = false) => {
      let sid = entry.scriptId;
      if (!workspace.customScripts.some((s) => s.id === sid)) {
        // The script was deleted from the editor: bring it back from the library copy.
        sid = `script_${Date.now()}`;
        const sc: CustomScript = { id: sid, name: entry.name, code: entry.code, enabledOnSlots: [], updatedAt: Date.now() };
        setWorkspace((prev) => ({
          ...prev,
          customScripts: [sc, ...prev.customScripts],
          indicatorLibrary: (prev.indicatorLibrary || []).map((e) => (e.id === entry.id ? { ...e, scriptId: sid } : e)),
        }));
      }
      setPineEditor({ open: true, scriptId: sid, ai: withAi, backtest });
    },
    [workspace.customScripts]
  );

  /** Explore -> "Add script to library": stored exactly as pasted. Not compiled, so scripts the chart engine cannot run yet are kept too. */
  const handleAddLibraryScript = useCallback(
    (p: { name: string; code: string; description: string }) => {
      const kind: IndicatorEntry['kind'] = /(^|[^.\w])strategy\s*\(/.test(p.code) ? 'strategy' : 'indicator';
      const now = Date.now();
      const id = `ind_${now}_${Math.random().toString(36).slice(2, 5)}`;
      const entry: IndicatorEntry = {
        id, scriptId: `lib_${id}`, kind, name: p.name, code: p.code, locked: true,
        description: p.description || (kind === 'strategy' ? 'A strategy saved in the library.' : 'An indicator saved in the library.'),
        symbol: activeSlot.displayName, timeframe: activeSlot.timeframe, createdAt: now, updatedAt: now,
      };
      setWorkspace((prev) => ({ ...prev, indicatorLibrary: [entry, ...(prev.indicatorLibrary || [])] }));
      pushToast('Saved to Explore', `"${p.name}" is in the library. The AI builders will use it.`, 'success');
    },
    [activeSlot.displayName, activeSlot.timeframe, pushToast]
  );

  const handleUpdateLibraryEntry = useCallback((id: string, patch: { name: string; description: string }) => {
    setWorkspace((prev) => ({
      ...prev,
      indicatorLibrary: (prev.indicatorLibrary || []).map((e) => (e.id === id ? { ...e, ...patch, updatedAt: Date.now() } : e)),
    }));
  }, []);

  const handleToggleLibraryLock = useCallback((id: string) => {
    setWorkspace((prev) => ({
      ...prev,
      indicatorLibrary: (prev.indicatorLibrary || []).map((e) => (e.id === id ? { ...e, locked: e.locked === false } : e)),
    }));
  }, []);

  const handleDeleteIndicator = useCallback((id: string) => {
    setWorkspace((prev) => {
      const gone = (prev.indicatorLibrary || []).find((e) => e.id === id);
      if (gone && gone.locked !== false) return prev; // locked entries are never deleted by accident
      if (gone?.imageId) void deleteImage(gone.imageId);
      return { ...prev, indicatorLibrary: (prev.indicatorLibrary || []).filter((e) => e.id !== id) };
    });
  }, []);

  /** Strategy Backtester -> Explore. The same script on the same market and timeframe updates its card. */
  const handleSaveBacktest = useCallback(
    async (p: {
      scriptId: string; name: string; code: string; description: string; screenshot: string | null; result: PineExecutionResult;
      /** The Strategy Tester can test another market or period than the chart shows. */
      context?: { symbol: string; timeframe: string; bars: number; first: number; last: number };
    }) => {
      const chartBars = slotBarsRef.current[activeSlot.id] || [];
      const symbolName = p.context?.symbol ?? activeSlot.displayName;
      const tfName = p.context?.timeframe ?? activeSlot.timeframe;
      const bars = p.context ? [] : chartBars;
      const existing = (workspace.strategyReports || []).find(
        (e) => e.scriptId === p.scriptId && e.symbol === symbolName && e.timeframe === tfName
      );
      const id = existing?.id ?? `strat_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
      let imageId = existing?.imageId;
      if (p.screenshot) {
        imageId = imageId ?? `img_${id}`;
        await putImage(imageId, await compressImage(p.screenshot, 1400, 0.86));
      }
      const entry = makeReport({
        id, scriptId: p.scriptId, name: p.name, code: p.code, description: p.description, imageId,
        symbol: symbolName, timeframe: tfName,
        bars: p.context?.bars ?? bars.length, first: p.context?.first ?? bars[0]?.time ?? 0, last: p.context?.last ?? bars[bars.length - 1]?.time ?? 0,
        result: p.result, createdAt: existing?.createdAt,
      });
      if (!entry) throw new Error('There are no strategy results to save.');
      setWorkspace((prev) => {
        const list = prev.strategyReports || [];
        return { ...prev, strategyReports: list.some((e) => e.id === id) ? list.map((e) => (e.id === id ? entry : e)) : [entry, ...list] };
      });
      pushToast(existing ? 'Explore updated' : 'Saved to Explore', `"${p.name}" backtest is in Explore → Strategies.`, 'success');
    },
    [workspace.strategyReports, activeSlot.id, activeSlot.displayName, activeSlot.timeframe, pushToast]
  );

  const handleOpenStrategy = useCallback(
    (entry: StrategyReportEntry, test: boolean) => {
      let sid = entry.scriptId;
      if (!workspace.customScripts.some((s) => s.id === sid)) {
        // The script was deleted from the editor: bring it back from the saved copy.
        sid = `script_${Date.now()}`;
        const sc: CustomScript = { id: sid, name: entry.name, code: entry.code, enabledOnSlots: [], updatedAt: Date.now() };
        setWorkspace((prev) => ({
          ...prev,
          customScripts: [sc, ...prev.customScripts],
          strategyReports: (prev.strategyReports || []).map((e) => (e.id === entry.id ? { ...e, scriptId: sid } : e)),
        }));
      }
      setPineEditor({ open: true, scriptId: sid, ai: false, backtest: test });
    },
    [workspace.customScripts]
  );

  const handleDeleteStrategy = useCallback((id: string) => {
    setWorkspace((prev) => {
      const gone = (prev.strategyReports || []).find((e) => e.id === id);
      if (gone?.imageId) void deleteImage(gone.imageId);
      return { ...prev, strategyReports: (prev.strategyReports || []).filter((e) => e.id !== id) };
    });
  }, []);

  const handleLoadIdeaSetup = useCallback(
    (idea: PublishedIdea) => {
      updateSlot(activeSlot.id, {
        provider: idea.snapshotSlot.provider,
        symbol: idea.snapshotSlot.symbol,
        displayName: idea.snapshotSlot.displayName,
        precision: idea.snapshotSlot.precision,
        timeframe: idea.snapshotSlot.timeframe,
        chartType: idea.snapshotSlot.chartType,
        indicators: idea.snapshotSlot.indicators,
        drawings: idea.snapshotSlot.drawings,
      });
      setMobileTab('chart');
      pushToast('Setup Applied', `Loaded "${idea.title}" onto active chart.`, 'info');
    },
    [activeSlot.id, updateSlot, pushToast]
  );

  const handleToggleFavoriteIndicator = useCallback((id: IndicatorId) => {
    setWorkspace((prev) => {
      const cur = prev.favoriteIndicators || [];
      return {
        ...prev,
        favoriteIndicators: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id],
      };
    });
  }, []);

  const gridClass =
    workspace.layout === '1x1'
      ? 'grid-cols-1 grid-rows-1'
      : workspace.layout === '1x2'
      ? 'grid-cols-2 grid-rows-1'
      : workspace.layout === '2x1'
      ? 'grid-cols-1 grid-rows-2'
      : workspace.layout === '3x1'
      ? 'grid-cols-3 grid-rows-1'
      : workspace.layout === '2x2' || workspace.layout === '1+2'
      ? 'grid-cols-2 grid-rows-2'
      : workspace.layout === '2x3'
      ? 'grid-cols-3 grid-rows-2'
      : 'grid-cols-4 grid-rows-2';

  // Set while a drawing tool is armed or a drawing is selected.
  const barTool: DrawingToolType | null =
    activeTool !== 'cursor' && activeTool !== 'crosshair'
      ? activeTool
      : selectionBySlot[activeSlot.id] ?? null;

  const activeCurrentPrice = latestPrices[`${activeSlot.provider}:${activeSlot.symbol}`] || 0;

  // Persist docked panel dimensions & collapse state across reloads.
  useEffect(() => {
    try {
      localStorage.setItem(
        'apex.tvLayout.v1',
        JSON.stringify({ rightWidth, rightCollapsed, bottomHeight })
      );
    } catch { /* ignore */ }
  }, [rightWidth, rightCollapsed, bottomHeight]);

  // Auto-collapse RightPanel smoothly when viewport shrinks below 1024px so tablet chart never gets crushed.
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 1023px)');
    const onResize = () => {
      if (mq.matches) setRightCollapsed(true);
    };
    mq.addEventListener('change', onResize);
    return () => mq.removeEventListener('change', onResize);
  }, []);

  const handleSelectDateRange = useCallback(
    (range: RangeId) => {
      const handle = canvasHandlesRef.current[activeSlot.id];
      if (!handle) return;
      if (range === 'ALL') {
        handle.resetView();
        return;
      }
      const now = Date.now();
      const day = 86_400_000;
      const offsetMap: Record<Exclude<RangeId, 'ALL'>, number> = {
        '1D': day,
        '5D': 5 * day,
        '1M': 30 * day,
        '3M': 90 * day,
        '6M': 180 * day,
        YTD: Math.max(day, now - new Date(new Date().getFullYear(), 0, 1).getTime()),
        '1Y': 365 * day,
      };
      const targetMs = now - offsetMap[range];
      handle.goToTime(targetMs);
    },
    [activeSlot.id]
  );

  const handleResetActiveView = useCallback(() => {
    const paneEl = slotContainerRefs.current[activeSlot.id];
    const handle = canvasHandlesRef.current[activeSlot.id];
    resetPaneToResponsiveView(handle, paneEl?.clientWidth);
  }, [activeSlot.id]);

  const activeReplayAcct = workspace.replayPaperAccount;
  const activeAccountKey: PaperAccountKey = activeSlotIsReplay ? 'replayPaperAccount' : 'paperAccount';
  const activeReplayPriceRes = activeSlotIsReplay
    ? (() => {
        const s = replaySessions[activeSlot.id];
        if (!s || s.pickingStart || s.cutoffTime === null) return null;
        const bars = slotBarsRef.current[activeSlot.id] || [];
        const tfMs = timeframeToMs(activeSlot.timeframe);
        const intrabar = s.useLowerTimeframe && intrabarSupported(tfMs);
        const subEntry = subBarsRef.current[activeSlot.id];
        const sub = subEntry && !subEntry.failed ? subEntry.bars : [];
        const res = resolveReplayBarAndPrice(bars, s.cutoffTime, tfMs, intrabar, sub);
        return res.ok ? res.price : s.lastReplayMark;
      })()
    : null;
  const replayUnrealized = computeUnrealizedPnl(activeReplayAcct, 'replayPaperAccount', {
    latestPrices,
    replaySessions,
  });
  const markPriceForActiveAccount = useCallback(
    (pos: PaperPosition) =>
      getPositionMarkPrice(pos, activeAccountKey, { latestPrices, replaySessions }),
    [activeAccountKey, latestPrices, replaySessions]
  );
  const toggleReplayForActiveSlot = useCallback(() => {
    setReplaySessions((prev) => {
      if (prev[activeSlot.id]) {
        const next = { ...prev };
        delete next[activeSlot.id];
        return next;
      }
      return { ...prev, [activeSlot.id]: startSlotReplaySession(activeSlot) };
    });
  }, [activeSlot]);

  return (
    <div ref={stageRef} className="h-screen h-[100dvh] w-screen flex flex-col overflow-hidden pt-[env(safe-area-inset-top)] bg-surface text-ink">
      {/* Mobile Primary Views (<600px) when not on Chart tab */}
      {mobileTab === 'watchlist' && (
        <div className="flex-1 flex flex-col min-h-0 min-[600px]:hidden">
          <MobileWatchlistView
            watchlist={workspace.watchlist}
            watchlists={workspace.watchlists}
            activeWatchlistId={workspace.activeWatchlistId}
            activeSlot={activeSlot}
            onSelectWatchlist={(id) =>
              setWorkspace((prev) => {
                const found = prev.watchlists.find((w) => w.id === id);
                if (!found) return prev;
                return { ...prev, activeWatchlistId: id, watchlist: found.items };
              })
            }
            onCreateWatchlist={(name) =>
              setWorkspace((prev) => {
                const newWl = { id: `wl_${Date.now()}`, name, items: [] };
                return {
                  ...prev,
                  watchlists: [...prev.watchlists, newWl],
                  activeWatchlistId: newWl.id,
                  watchlist: [],
                };
              })
            }
            onOpenAddSymbol={() => setSymbolModal({ open: true, mode: 'watchlist' })}
            onReorderWatchlist={handleReorderWatchlist}
            onUpdateWatchlistItem={(provider, symbol, patch) =>
              setWorkspace((prev) => {
                const nextItems = prev.watchlist.map((w) =>
                  w.provider === provider && w.symbol === symbol ? { ...w, ...patch } : w
                );
                return {
                  ...prev,
                  watchlist: nextItems,
                  watchlists: prev.watchlists.map((wl) =>
                    wl.id === prev.activeWatchlistId ? { ...wl, items: nextItems } : wl
                  ),
                };
              })
            }
            onRemoveWatchlistItem={(provider, symbol) =>
              setWorkspace((prev) => {
                const nextItems = prev.watchlist.filter(
                  (w) => !(w.provider === provider && w.symbol === symbol)
                );
                return {
                  ...prev,
                  watchlist: nextItems,
                  watchlists: prev.watchlists.map((wl) =>
                    wl.id === prev.activeWatchlistId ? { ...wl, items: nextItems } : wl
                  ),
                };
              })
            }
            onOpenSymbolDetail={(item, livePrice) => openSymbolDetailForSlot(item, 'overview', livePrice)}
            onOpenChartSymbol={(item) => {
              handleSelectSymbol(item);
              setMobileTab('chart');
            }}
          />
        </div>
      )}

      {mobileTab === 'explore' && (
        <div className="flex-1 flex flex-col min-h-0 min-[600px]:hidden">
          <IndicatorLibraryView
            entries={workspace.indicatorLibrary || []}
            onOpenPine={handleOpenIndicator}
            onDelete={handleDeleteIndicator}
            onAddScript={handleAddLibraryScript}
            onToggleLock={handleToggleLibraryLock}
            onUpdateEntry={handleUpdateLibraryEntry}
            onToggleOnChart={handleToggleLibraryScript}
            isOnChart={(e) => !!workspace.customScripts.find((sc) => sc.id === e.scriptId)?.enabledOnSlots.includes(activeSlot.id)}
            strategies={workspace.strategyReports || []}
            onOpenStrategy={handleOpenStrategy}
            onDeleteStrategy={handleDeleteStrategy}
          />
        </div>
      )}

      {mobileTab === 'community' && (
        <div className="flex-1 flex flex-col min-h-0 min-[600px]:hidden">
          <TradeJournalView
            activeSlot={activeSlot}
            currentPrice={activeCurrentPrice}
            ideas={workspace.publishedIdeas || []}
            onSave={handlePublishIdea}
            onUpdate={handleUpdateIdea}
            onDelete={handleDeleteIdea}
            onLoadSetup={handleLoadIdeaSetup}
            onCaptureChart={() => canvasHandlesRef.current[activeSlot.id]?.capturePng() ?? null}
            onImport={handleImportIdeas}
          />
        </div>
      )}

      {mobileTab === 'menu' && (
        <div className="flex-1 flex flex-col min-h-0 min-[600px]:hidden">
          <MobileMenuView
            isDark={workspace.theme === 'dark'}
            paperAccount={activeSlotIsReplay ? workspace.replayPaperAccount : workspace.paperAccount}
            latestPrices={latestPrices}
            accountLabel={activeSlotIsReplay ? 'Replay Paper Equity' : 'Paper Trading Equity'}
            markPriceForPosition={markPriceForActiveAccount}
            onToggleTheme={() =>
              setWorkspace((prev) => ({ ...prev, theme: prev.theme === 'dark' ? 'light' : 'dark' }))
            }
            onOpenSettings={() => setSettingsOpen(true)}
            onOpenIndicators={() => setIndicatorsOpen(true)}
            onOpenAlerts={() => {
              setRequestedRightTab('alerts');
              setMobilePanelOpen(true);
            }}
            onOpenPaperTrading={() => {
              setBottomTab('paper');
              setBottomOpen(true);
            }}
            onOpenPineEditor={() => setPineEditor({ open: true, scriptId: null })}
            onOpenHistory={() => setHistoryOpen(true)}
            onOpenScreener={() => {
              setBottomTab('screener');
              setBottomOpen(true);
            }}
            onOpenHeatmap={() => {
              setBottomTab('heatmap');
              setBottomOpen(true);
            }}
            onToggleReplay={() => {
              setMobileTab('chart');
              toggleReplayForActiveSlot();
            }}
            onExportWorkspace={handleExportWorkspace}
            onImportWorkspace={handleImportWorkspace}
          />
        </div>
      )}

      {/* Full-width Docked Top Toolbar (>=600px, TradingView Row 1) */}
      <div className="max-[599px]:hidden shrink-0 w-full">
        <TopToolbar
          onOpenAi={() => setAiOpen(true)}
          activeSlot={activeSlot}
          layout={workspace.layout}
          sync={workspace.sync}
          isDark={workspace.theme === 'dark'}
          replayActive={activeSlotIsReplay}
          showQuickTrade={showQuickTrade}
          favoriteTimeframes={workspace.favoriteTimeframes}
          namedLayouts={workspace.namedLayouts}
          canUndo={undoStack.length > 0}
          canRedo={redoStack.length > 0}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onOpenSymbolSearch={() => setSymbolModal({ open: true, mode: 'switch' })}
          onChangeTimeframe={handleChangeTimeframe}
          onToggleFavoriteTimeframe={toggleFavoriteTimeframe}
          showTimeframePanel={Boolean(workspace.showFavoriteTimeframesBar)}
          onToggleTimeframePanel={toggleTimeframePanel}
          onChangeChartType={(ct: ChartType) => updateSlot(activeSlot.id, { chartType: ct })}
          onOpenIndicators={() => setIndicatorsOpen(true)}
          onOpenCompare={() => setSymbolModal({ open: true, mode: 'compare' })}
          onOpenAlertModal={() => setAlertModal({ open: true })}
          onToggleReplay={toggleReplayForActiveSlot}
          onToggleQuickTrade={() => setShowQuickTrade((v) => !v)}
          onChangeLayout={(layout) => setWorkspace((prev) => ({ ...prev, layout }))}
          onToggleSync={(key: keyof SyncOptions) =>
            setWorkspace((prev) => ({
              ...prev,
              sync: { ...prev.sync, [key]: !prev.sync[key] },
            }))
          }
          onSaveNamedLayout={(name) =>
            setWorkspace((prev) => ({
              ...prev,
              namedLayouts: [
                {
                  id: `nl_${Date.now()}`,
                  name,
                  savedAt: Date.now(),
                  layout: prev.layout,
                  slots: prev.slots,
                },
                ...prev.namedLayouts,
              ],
            }))
          }
          onLoadNamedLayout={(id) =>
            setWorkspace((prev) => {
              const found = prev.namedLayouts.find((n) => n.id === id);
              if (!found) return prev;
              return { ...prev, layout: found.layout, slots: found.slots };
            })
          }
          onDeleteNamedLayout={(id) =>
            setWorkspace((prev) => ({
              ...prev,
              namedLayouts: prev.namedLayouts.filter((n) => n.id !== id),
            }))
          }
          onGoToTime={(ms) => canvasHandlesRef.current[activeSlot.id]?.goToTime(ms)}
          onOpenChartSettings={() => setSettingsOpen(true)}
          onTakeSnapshot={handleTakeSnapshot}
          onToggleTheme={() =>
            setWorkspace((prev) => ({ ...prev, theme: prev.theme === 'dark' ? 'light' : 'dark' }))
          }
          onExportWorkspace={handleExportWorkspace}
          onImportWorkspace={handleImportWorkspace}
          onOpenTechnicals={() => openSymbolDetailForSlot(activeSlot, 'technicals')}
          onOpenAnalysisHub={() => setHubOpen(true)}
        />
      </div>

      {/* Main Docked Workspace Body (Left Rail | Central Column[Chart + Footer + Bottom] | Right Panel + Rail) */}
      <div
        className={`${
          mobileTab === 'chart' ? 'flex-1 flex' : 'hidden min-[600px]:flex flex-1'
        } min-h-0 min-w-0 overflow-hidden relative bg-surface`}
      >
        {chartCapabilities.drawingTools && (
          <DrawingToolbar
            activeTool={activeTool}
            cursorMode={cursorMode}
            magnetStrength={magnetStrength}
            snapToIndicators={snapToIndicators}
            stayInDrawingMode={stayInDrawingMode}
            drawingsLocked={drawingsLocked}
            drawingsHidden={drawingsHidden}
            favoriteTools={workspace.favoriteTools}
            recentTools={workspace.recentTools ?? []}
            showFavoritesFloatingBar={Boolean(workspace.showFavoritesFloatingBar)}
            mobileOpen={mobileDrawOpen}
            onCloseMobile={() => setMobileDrawOpen(false)}
            onSelectTool={selectTool}
            onChangeCursorMode={setCursorMode}
            onCycleMagnet={() =>
              setMagnetStrength((m) => (m === 'off' ? 'weak' : m === 'weak' ? 'strong' : 'off'))
            }
            onToggleSnapToIndicators={() => setSnapToIndicators((v) => !v)}
            onToggleStayInDrawing={() => setStayInDrawingMode((v) => !v)}
            onToggleLockAll={() => setDrawingsLocked((v) => !v)}
            onToggleHideAll={() => setDrawingsHidden((v) => !v)}
            onToggleFavoriteTool={(tool) =>
              setWorkspace((prev) => ({
                ...prev,
                favoriteTools: prev.favoriteTools.includes(tool)
                  ? prev.favoriteTools.filter((t) => t !== tool)
                  : [...prev.favoriteTools, tool],
              }))
            }
            onToggleFavoritesFloatingBar={() =>
              setWorkspace((prev) => ({
                ...prev,
                showFavoritesFloatingBar: !prev.showFavoritesFloatingBar,
              }))
            }
            onZoomOut={() => canvasHandlesRef.current[activeSlot.id]?.zoomOut()}
            onClearAllDrawings={() => commitDrawingsWithUndo(activeSlot.id, [], [])}
          />
        )}

        {/* Central Workspace Column: Chart Canvas -> DateRangeFooter -> Docked Resizable BottomPanel */}
        <div className="relative flex flex-1 flex-col min-w-0 min-h-0 overflow-hidden">
          <div className="relative flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
            {/* Multi-Chart Canvas Grid */}
            <main
              data-chart-surface
              className={`flex-1 grid ${visibleSlots.length > 1 ? 'stage-multi' : 'stage-single'} ${gridClass} max-[599px]:!grid-cols-1 max-[599px]:!grid-rows-1 min-w-0 min-h-0 bg-line gap-px`}
            >
              {visibleSlots.map((slot, idx) => {
                const slotReplay = replaySessions[slot.id] ?? null;
                const isReplaySlot = slotReplay !== null;
                const spanClass = workspace.layout === '1+2' && idx === 0 ? 'min-[600px]:row-span-2' : '';
                const mobileVisClass = slot.id === activeSlot.id ? '' : 'max-[599px]:hidden';
                const slotAcct = isReplaySlot ? workspace.replayPaperAccount : workspace.paperAccount;
                const slotPositions = isReplaySlot
                  ? slotAcct.positions.filter((p) => !p.slotId || p.slotId === slot.id)
                  : slotAcct.positions;
                const slotOrders = isReplaySlot
                  ? slotAcct.orders.filter((o) => !o.slotId || o.slotId === slot.id)
                  : slotAcct.orders;
                return (
                  <div
                    key={slot.id}
                    ref={(el) => {
                      slotContainerRefs.current[slot.id] = el;
                    }}
                    className={`min-w-0 min-h-0 ${spanClass} ${mobileVisClass}`}
                  >
                <ChartPane
                  slot={slot}
                  onOpenChartSettings={() => setSettingsOpen(true)}
                  onOpenPositionTrade={setTradeDrawingId}
                  styleRequest={styleRequest}
                  isActive={slot.id === activeSlot.id}
                  isDark={workspace.theme === 'dark'}
                  activeTool={activeTool}
                  cursorMode={cursorMode}
                  magnetStrength={magnetStrength}
                  snapToIndicators={snapToIndicators}
                  stayInDrawingMode={stayInDrawingMode}
                  drawingsLocked={drawingsLocked}
                  drawingsHidden={drawingsHidden}
                  chartSettings={workspace.chartSettings}
                  customScripts={workspace.customScripts}
                  onToggleScript={(scriptId) => toggleScriptOnSlot(scriptId, slot.id)}
                  onEditScript={(scriptId) => setPineEditor({ open: true, scriptId })}
                  onDeleteScript={(id) =>
                    setWorkspace((prev) => ({ ...prev, customScripts: prev.customScripts.filter((sc) => sc.id !== id) }))
                  }
                  onOpenScriptSettings={(scriptId) => setPineSettingsId(scriptId)}
                  onPineResults={(_sid, res) => setPineResults(res)}
                  positions={slotPositions}
                  orders={slotOrders}
                  alerts={workspace.alerts}
                  syncedCrosshair={workspace.sync.crosshair ? syncedCrosshair : null}
                  syncedTimeWindow={workspace.sync.time ? syncedTimeWindow : null}
                  replayPickingStart={Boolean(slotReplay?.pickingStart)}
                  replayCutoffTime={slotReplay?.cutoffTime ?? null}
                  replayPlaying={Boolean(slotReplay?.playing)}
                  replayIntrabar={Boolean(slotReplay?.useLowerTimeframe)}
                  showQuickTrade={showQuickTrade}
                  onActivate={() =>
                    setWorkspace((prev) =>
                      prev.activeSlotId === slot.id ? prev : { ...prev, activeSlotId: slot.id }
                    )
                  }
                  drawingTemplates={workspace.drawingTemplates}
                  onSaveDrawingTemplate={(template) =>
                    setWorkspace((prev) => ({
                      ...prev,
                      drawingTemplates: [
                        ...(prev.drawingTemplates ?? []).filter((t) => t.id !== template.id),
                        template,
                      ],
                    }))
                  }
                  onDeleteDrawingTemplate={(id) =>
                    setWorkspace((prev) => ({
                      ...prev,
                      drawingTemplates: (prev.drawingTemplates ?? []).filter((t) => t.id !== id),
                    }))
                  }
                  onOpenObjectTree={openObjectTree}
                  onSelectionChange={(slotId, type) =>
                    setSelectionBySlot((prev) =>
                      prev[slotId] === type ? prev : { ...prev, [slotId]: type }
                    )
                  }
                  selectedDrawingIds={selectedDrawingIdsBySlot[slot.id] ?? []}
                  onSelectDrawingIds={(ids) => handleSelectDrawingIds(slot.id, ids)}
                  onBatchUpdateDrawings={(nextDrawings) => commitDrawingsWithUndo(slot.id, nextDrawings)}
                  clipboardCount={clipboardDrawings.length}
                  onCopySelected={(ids) => handleCopySelected(slot.id, ids)}
                  onPasteDrawings={(pt) => handlePasteDrawings(slot.id, pt)}
                  onDuplicateSelected={(ids) => handleDuplicateSelected(slot.id, ids)}
                  onGroupSelected={(ids) => handleGroupSelected(slot.id, ids)}
                  onUngroupSelected={(ids) => handleUngroupSelected(slot.id, ids)}
                  onToggleLockSelected={(ids, lock) => handleToggleLockSelected(slot.id, ids, lock)}
                  onHideSelected={(ids) => handleHideSelected(slot.id, ids)}
                  onBringZSelected={(ids, dir) => handleBringZSelected(slot.id, ids, dir)}
                  onRemoveSelected={(ids) => handleRemoveSelected(slot.id, ids)}
                  onToggleLockAll={() => setDrawingsLocked((v) => !v)}
                  onToggleHideAll={() => setDrawingsHidden((v) => !v)}
                  onNotify={(title, detail) => pushToast(title, detail, 'info')}
                  onUpdateSlot={(patch) => updateSlot(slot.id, patch)}
                  onUpdateChartSettings={(next) =>
                    setWorkspace((prev) => ({ ...prev, chartSettings: next }))
                  }
                  onAddDrawing={(d: DrawingObject) =>
                    commitDrawingsWithUndo(slot.id, [...slot.drawings, d])
                  }
                  onUpdateDrawing={(d: DrawingObject) =>
                    commitDrawingsWithUndo(
                      slot.id,
                      slot.drawings.map((x) => (x.id === d.id ? d : x))
                    )
                  }
                  onDeleteDrawing={(id: string) => handleRemoveSelected(slot.id, [id])}
                  onToolUsed={() => setActiveTool('cursor')}
                  onQuickAlertAtPrice={(price) => setAlertModal({ open: true, prefillPrice: price })}
                  onQuickPaperTrade={(side, price) =>
                    handlePlacePaperOrder(
                      {
                        provider: slot.provider,
                        symbol: slot.symbol,
                        displayName: slot.displayName,
                        side,
                        type: 'market',
                        qty: 0.1,
                        limitPrice: price,
                        leverage: 1,
                      },
                      slot.id
                    )
                  }
                  onUpdatePositionSLTP={(posId, sl, tp) =>
                    handleUpdatePositionSLTP(
                      posId,
                      sl,
                      tp,
                      isReplaySlot ? 'replayPaperAccount' : 'paperAccount'
                    )
                  }
                  onCrosshairMove={(payload) => {
                    // Only linked multi-chart layouts need to hear about crosshair movement.
                    if (workspace.sync.crosshair && visibleSlots.length > 1) {
                      setSyncedCrosshair(payload);
                    }
                  }}
                  onTimeWindowChange={(barWidth, rightOffset) => {
                    if (workspace.sync.time) {
                      setSyncedTimeWindow({ sourceSlotId: slot.id, barWidth, rightOffset });
                    }
                  }}
                  onLiveBarTick={handleLiveBarTick}
                  onHoverSnapshot={(b, vals) => {
                    // The data window is the only reader; skip it while a phone has it closed.
                    if (slot.id !== activeSlot.id) return;
                    if (window.innerWidth < 600 && !mobilePanelOpen) return;
                    setHoverSnapshot({ bar: b, vals });
                  }}
                  onRegisterHistoryLoader={(sId, fn) => {
                    if (fn) historyLoadersRef.current[sId] = fn; else delete historyLoadersRef.current[sId];
                  }}
                  onBarsLoaded={handleSlotBarsLoaded}
                  onSubBarsLoaded={handleSlotSubBarsLoaded}
                  onSelectReplayStart={(time) =>
                    setReplaySessions((prev) => {
                      const existing = prev[slot.id] ?? startSlotReplaySession(slot);
                      return {
                        ...prev,
                        [slot.id]: {
                          ...existing,
                          provider: slot.provider,
                          symbol: slot.symbol,
                          timeframe: slot.timeframe,
                          pickingStart: false,
                          playing: false,
                          cutoffTime: time,
                          lastEvaluatedBarTime: null,
                          lastReplayMark: null,
                          lastReplayBarTime: null,
                        },
                      };
                    })
                  }
                  onOpenSymbolSearch={() => {
                    setWorkspace((prev) => ({ ...prev, activeSlotId: slot.id }));
                    setSymbolModal({ open: true, mode: 'switch' });
                  }}
                  onOpenSymbolDetails={() => openSymbolDetailForSlot(slot, 'overview')}
                  registerCanvasHandle={(id, h) => {
                    canvasHandlesRef.current[id] = h;
                  }}
                />
              </div>
            );
          })}
        </main>

        {chartCapabilities.drawingTools && (
          <FloatingFavoritesBar
            visible={Boolean(workspace.showFavoritesFloatingBar) && !mobilePanelOpen}
            minTop={window.innerWidth < 600 ? (barTool ? 116 : 64) : 8}
            bottomReserve={window.innerWidth < 600 ? 52 : 8}
            favoriteTools={workspace.favoriteTools}
            activeTool={activeTool}
            position={(() => {
              const p = workspace.favoriteBarPos;
              const isPhone = window.innerWidth < 600;
              if (isPhone && (!p || (p.x === 72 && p.y === 150) || (p.x === 16 && p.y === 120))) return { x: 8, y: 12 };
              return p || { x: isPhone ? 8 : 16, y: isPhone ? 12 : 120 };
            })()}
            onSelectTool={selectTool}
            onChangePosition={(pos) => setWorkspace((prev) => ({ ...prev, favoriteBarPos: pos }))}
            onClose={() => setWorkspace((prev) => ({ ...prev, showFavoritesFloatingBar: false }))}
          />
        )}

        <FloatingTimeframeBar
          visible={Boolean(workspace.showFavoriteTimeframesBar) && !mobilePanelOpen}
          minTop={window.innerWidth < 600 ? (barTool ? 116 : 64) : 8}
          bottomReserve={window.innerWidth < 600 ? 52 : 8}
          favorites={workspace.favoriteTimeframes}
          current={activeSlot.timeframe}
          position={(() => {
            const p = workspace.favoriteTfBarPos;
            const isPhone = window.innerWidth < 600;
            if (isPhone && (!p || (p.x === 72 && p.y === 206))) return { x: 8, y: 60 };
            return p || { x: isPhone ? 8 : 16, y: isPhone ? 60 : 172 };
          })()}
          onSelect={handleChangeTimeframe}
          onChangePosition={(pos) => setWorkspace((prev) => ({ ...prev, favoriteTfBarPos: pos }))}
          onClose={() => setWorkspace((prev) => ({ ...prev, showFavoriteTimeframesBar: false }))}
        />
          </div>

      {/* Flat Docked Mobile Chart Action Bar (<600px, sits cleanly below chart canvas & above MobileNavBar) */}
      {mobileTab === 'chart' && barTool && (
        <div
          data-testid="mobile-action-bar"
          className="min-[600px]:hidden shrink-0 h-[48px] border-t border-line bg-surface px-2 flex items-center gap-1 text-ink select-none"
        >
          <button
            type="button"
            title="Choose drawing tool"
            onClick={() => setMobileDrawOpen(true)}
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-md bg-fill active:bg-hover"
          >
            <ToolIcon tool={barTool} className="w-5 h-5" />
          </button>
          <div className="flex-1" />
          <button
            type="button"
            title={`Magnet: ${magnetStrength}`}
            onClick={() =>
              setMagnetStrength((m) => (m === 'off' ? 'weak' : m === 'weak' ? 'strong' : 'off'))
            }
            className={`relative min-w-[40px] min-h-[40px] flex items-center justify-center rounded-md active:bg-hover ${magnetStrength !== 'off' ? 'text-accent' : ''}`}
          >
            <Magnet className="w-5 h-5" />
            {magnetStrength === 'strong' && (
              <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-accent" />
            )}
          </button>
          <button
            type="button"
            title="Keep drawing"
            onClick={() => setStayInDrawingMode((v) => !v)}
            className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-md active:bg-hover ${stayInDrawingMode ? 'text-accent' : ''}`}
          >
            {stayInDrawingMode ? <Lock className="w-5 h-5" /> : <Unlock className="w-5 h-5" />}
          </button>
          <button
            type="button"
            title={drawingsHidden ? 'Show drawings' : 'Hide drawings'}
            onClick={() => setDrawingsHidden((v) => !v)}
            className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-md active:bg-hover ${drawingsHidden ? 'text-accent' : ''}`}
          >
            {drawingsHidden ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
          </button>
          <div className="w-px h-5 bg-line" />
          <button type="button" title="Object tree" onClick={openObjectTree} className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-md active:bg-hover">
            <Layers className="w-5 h-5" />
          </button>
          <button
            type="button"
            title="Full screen"
            onClick={() => {
              if (document.fullscreenElement) void document.exitFullscreen?.();
              else void document.documentElement.requestFullscreen?.().catch(() => {});
            }}
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-md active:bg-hover"
          >
            <Maximize className="w-5 h-5" />
          </button>
        </div>
      )}

      {mobileTab === 'chart' && !barTool && (
        <div
          data-testid="mobile-action-bar"
          className="min-[600px]:hidden shrink-0 h-[48px] border-t border-line bg-surface px-1.5 flex items-center justify-between gap-1 select-none"
        >
          <div className="flex min-w-0 items-center gap-0.5">
          <SymbolWheel
            items={workspace.watchlist.map((w) => ({
              provider: w.provider,
              symbol: w.symbol,
              displayName: w.displayName,
              precision: w.precision,
              category: w.category,
            }))}
            current={{
              provider: activeSlot.provider,
              symbol: activeSlot.symbol,
              displayName: activeSlot.displayName,
              precision: activeSlot.precision,
            }}
            onSelect={(item) => handleSelectSymbol(item)}
            onOpenSearch={() => setSymbolModal({ open: true, mode: 'switch' })}
          />
          <TimeframeWheel
            current={activeSlot.timeframe}
            onSelect={handleChangeTimeframe}
            favorites={workspace.favoriteTimeframes}
            onToggleFavorite={toggleFavoriteTimeframe}
            panelVisible={Boolean(workspace.showFavoriteTimeframesBar)}
            onTogglePanel={toggleTimeframePanel}
          />
          <AiSparkle onClick={() => setAiOpen(true)} size={32} />
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              onClick={() => setMobileDrawOpen(true)}
              title="Drawings"
              aria-label="Drawings"
              className="min-w-[34px] min-h-[38px] flex items-center justify-center rounded-md text-ink active:bg-hover"
            >
              <PenLine className="w-[18px] h-[18px] text-accent" />
            </button>
            <button
              type="button"
              onClick={() => setIndicatorsOpen(true)}
              title="Indicators"
              aria-label="Indicators"
              className="min-w-[36px] min-h-[38px] px-1 flex items-center justify-center gap-0.5 rounded-md text-[12px] font-semibold italic text-ink active:bg-hover"
            >
              <Activity className="w-3.5 h-3.5 text-[#089981]" />
              <span>fx</span>
            </button>
            <button
              type="button"
              onClick={() => setHubOpen(true)}
              title="Analysis hub"
              aria-label="Analysis hub"
              className="min-w-[34px] min-h-[38px] flex items-center justify-center rounded-md text-ink active:bg-hover"
            >
              <MoreHorizontal className="w-5 h-5" />
            </button>
            <div className="mx-0.5 h-5 w-px bg-line" />
            <button
              type="button"
              onClick={handleUndo}
              disabled={undoStack.length === 0}
              title="Undo"
              aria-label="Undo"
              className="min-w-[32px] min-h-[38px] flex items-center justify-center rounded-md text-ink active:bg-hover disabled:opacity-30"
            >
              <Undo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={redoStack.length === 0}
              title="Redo"
              aria-label="Redo"
              className="min-w-[32px] min-h-[38px] flex items-center justify-center rounded-md text-ink active:bg-hover disabled:opacity-30"
            >
              <Redo2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

          {/* Docked TradingView Date-Range Footer */}
          <DateRangeFooter
            timezone={workspace.chartSettings.timezone}
            priceScaleMode={activeSlot.priceScaleMode}
            autoScale={activeSlot.autoScale}
            invertScale={Boolean(workspace.chartSettings.scales.invert)}
            onSelectRange={handleSelectDateRange}
            onGoToDate={(ms) => canvasHandlesRef.current[activeSlot.id]?.goToTime(ms)}
            onChangeTimezone={(tz) =>
              setWorkspace((prev) => ({
                ...prev,
                chartSettings: { ...prev.chartSettings, timezone: tz },
              }))
            }
            onChangeScaleMode={(mode) => updateSlot(activeSlot.id, { priceScaleMode: mode })}
            onToggleAutoScale={() => updateSlot(activeSlot.id, { autoScale: !activeSlot.autoScale })}
            onToggleInvertScale={() =>
              setWorkspace((prev) => ({
                ...prev,
                chartSettings: {
                  ...prev.chartSettings,
                  scales: { ...prev.chartSettings.scales, invert: !prev.chartSettings.scales.invert },
                },
              }))
            }
            onResetView={handleResetActiveView}
            onToggleFullscreen={() => {
              if (document.fullscreenElement) void document.exitFullscreen?.();
              else void document.documentElement.requestFullscreen?.().catch(() => {});
            }}
          />

          {/* Docked Resizable Bottom Panel inside Central Column (NEVER overlaps LeftRail or RightPanel) */}
          <div
            className={bottomOpen ? 'ui-drawer-wrap shrink-0 min-[600px]:block' : 'hidden min-[600px]:block shrink-0'}
            onClick={(e) => {
              if (e.target === e.currentTarget) setBottomOpen(false);
            }}
          >
            <BottomDrawer
              activeTab={bottomTab}
              open={bottomOpen}
              height={bottomHeight}
              onResizeHeight={setBottomHeight}
              activeSlot={activeSlot}
              latestPrices={latestPrices}
              bestQuotes={bestQuotes}
              paperAccount={workspace.paperAccount}
              replayActive={activeSlotIsReplay}
              replayPaperAccount={workspace.replayPaperAccount}
              activeMarketPriceOverride={activeSlotIsReplay ? activeReplayPriceRes : null}
              markPriceForPosition={markPriceForActiveAccount}
              timezone={workspace.chartSettings.timezone}
              strategySettings={workspace.strategySettings}
              savedScreens={workspace.savedScreens}
              customScripts={workspace.customScripts}
              prefillOrderPrice={prefillOrderPrice}
              onChangeTab={setBottomTab}
              onToggleOpen={() => setBottomOpen((v) => !v)}
              onPlacePaperOrder={(ord) => handlePlacePaperOrder(ord, activeSlot.id)}
              onClosePosition={(posId) => handleClosePosition(posId, activeAccountKey)}
              onCancelOrder={(orderId) => handleCancelOrder(orderId, activeAccountKey)}
              onResetPaperAccount={(startingBalance, feeRate, slippagePct) => {
                setWorkspace((prev) => {
                  const next = resetPaperAccountState(prev, {
                    accountKey: activeAccountKey,
                    startingBalance,
                    feeRate,
                    slippagePct,
                    createEmpty: createEmptyPaperAccount,
                  });
                  workspaceRef.current = next;
                  return next;
                });
              }}
              onUpdatePaperSettings={(feeRate, slippagePct) => {
                setWorkspace((prev) => {
                  const next = updatePaperAccountSettingsState(prev, {
                    accountKey: activeAccountKey,
                    feeRate,
                    slippagePct,
                  });
                  workspaceRef.current = next;
                  return next;
                });
              }}
              onUpdateStrategySettings={(next) =>
                setWorkspace((prev) => ({ ...prev, strategySettings: next }))
              }
              onSaveScreen={(scr) =>
                setWorkspace((prev) => ({ ...prev, savedScreens: [...prev.savedScreens, scr] }))
              }
              onDeleteScreen={(id) =>
                setWorkspace((prev) => ({
                  ...prev,
                  savedScreens: prev.savedScreens.filter((s) => s.id !== id),
                }))
              }
              onSaveScript={(script: CustomScript) =>
                setWorkspace((prev) => ({
                  ...prev,
                  customScripts: prev.customScripts.map((s) => (s.id === script.id ? script : s)),
                }))
              }
              onToggleScriptOnSlot={(scriptId, slotId) =>
                setWorkspace((prev) => ({
                  ...prev,
                  customScripts: prev.customScripts.map((sc) => {
                    if (sc.id !== scriptId) return sc;
                    const exists = sc.enabledOnSlots.includes(slotId);
                    return {
                      ...sc,
                      enabledOnSlots: exists
                        ? sc.enabledOnSlots.filter((id) => id !== slotId)
                        : [...sc.enabledOnSlots, slotId],
                    };
                  }),
                }))
              }
              onCreateScript={() => {
                const newScript: CustomScript = {
                  id: `script_${Date.now()}`,
                  name: `Custom Script ${workspace.customScripts.length + 1}`,
                  enabledOnSlots: [],
                  updatedAt: Date.now(),
                  code: `//@version=5\nindicator("Custom SMA Ribbon", overlay=true)\nconst sma20 = ta.sma(close, 20);\nconst sma50 = ta.sma(close, 50);\nplot(sma20, "SMA 20", "#2962FF", 2);\nplot(sma50, "SMA 50", "#089981", 2);`,
                };
                setWorkspace((prev) => ({
                  ...prev,
                  customScripts: [newScript, ...prev.customScripts],
                }));
              }}
              onSelectSymbol={handleSelectSymbol}
            />
          </div>
        </div>

        <RightPanel
          activeSlot={activeSlot}
          watchlist={workspace.watchlist}
          watchlists={workspace.watchlists}
          activeWatchlistId={workspace.activeWatchlistId}
          alerts={workspace.alerts}
          alertHistory={workspace.alertHistory}
          timezone={workspace.chartSettings.timezone}
          hoverBar={hoverSnapshot.bar}
          hoverIndVals={hoverSnapshot.vals}
          collapsed={rightCollapsed}
          width={rightWidth}
          onResizeWidth={setRightWidth}
          mobileOpen={mobilePanelOpen}
          requestedTab={requestedRightTab}
          onCloseMobile={() => setMobilePanelOpen(false)}
          onToggleCollapse={() => setRightCollapsed((c) => !c)}
          onSelectSymbol={handleSelectSymbol}
          onOpenSymbolDetail={(item) => openSymbolDetailForSlot(item, 'technicals')}
          onRemoveWatchlistItem={(provider: ProviderId, symbol: string) =>
            setWorkspace((prev) => {
              const nextItems = prev.watchlist.filter(
                (w) => !(w.provider === provider && w.symbol === symbol)
              );
              return {
                ...prev,
                watchlist: nextItems,
                watchlists: prev.watchlists.map((wl) =>
                  wl.id === prev.activeWatchlistId ? { ...wl, items: nextItems } : wl
                ),
              };
            })
          }
          onReorderWatchlist={handleReorderWatchlist}
          onUpdateWatchlistItem={(provider, symbol, patch) =>
            setWorkspace((prev) => {
              const nextItems = prev.watchlist.map((w) =>
                w.provider === provider && w.symbol === symbol ? { ...w, ...patch } : w
              );
              return {
                ...prev,
                watchlist: nextItems,
                watchlists: prev.watchlists.map((wl) =>
                  wl.id === prev.activeWatchlistId ? { ...wl, items: nextItems } : wl
                ),
              };
            })
          }
          onSelectWatchlist={(id) =>
            setWorkspace((prev) => {
              const found = prev.watchlists.find((w) => w.id === id);
              if (!found) return prev;
              return { ...prev, activeWatchlistId: id, watchlist: found.items };
            })
          }
          onCreateWatchlist={(name) =>
            setWorkspace((prev) => {
              const newWl = { id: `wl_${Date.now()}`, name, items: [] };
              return {
                ...prev,
                watchlists: [...prev.watchlists, newWl],
                activeWatchlistId: newWl.id,
                watchlist: [],
              };
            })
          }
          onOpenAddSymbol={() => setSymbolModal({ open: true, mode: 'watchlist' })}
          onOpenAlertModal={(prefill, editing) =>
            setAlertModal({ open: true, prefillPrice: prefill, editingAlert: editing || null })
          }
          onToggleAlert={(id) =>
            setWorkspace((prev) => ({
              ...prev,
              alerts: prev.alerts.map((a) => (a.id === id ? { ...a, active: !a.active } : a)),
            }))
          }
          onDeleteAlert={(id) =>
            setWorkspace((prev) => ({
              ...prev,
              alerts: prev.alerts.filter((a) => a.id !== id),
            }))
          }
          onClearAlertHistory={() => setWorkspace((prev) => ({ ...prev, alertHistory: [] }))}
          onUpdateSlot={(patch) => updateSlot(activeSlot.id, patch)}
          onCommitDrawings={(drawings, groups) => commitDrawingsWithUndo(activeSlot.id, drawings, groups)}
          selectedDrawingIds={selectedDrawingIdsBySlot[activeSlot.id] ?? []}
          onSelectDrawingIds={(ids) => handleSelectDrawingIds(activeSlot.id, ids)}
          onOpenDrawingSettings={(drawingId) =>
            setStyleRequest((r) => ({ id: drawingId, count: (r?.count ?? 0) + 1 }))
          }
          onPickOrderBookPrice={(price) => {
            setPrefillOrderPrice(price);
            setBottomTab('paper');
            setBottomOpen(true);
          }}
        />
      </div>

      {/* Overlay dialogs: AI Assistant & Position Trade Dialog */}
      {aiOpen && <AiPanel getChartShare={getChartShare} onApplyActions={applyAiActions} onClose={() => setAiOpen(false)} getLibrary={() => (workspaceRef.current.indicatorLibrary || []).map((e) => ({ id: e.id, name: e.name, kind: e.kind, code: e.code, description: e.description }))} />}
      {(() => {
        const d = tradeDrawingId ? activeSlot.drawings.find((x) => x.id === tradeDrawingId) : null;
        if (!d) return null;
        const acct = activeSlotIsReplay ? workspace.replayPaperAccount : workspace.paperAccount;
        const key = `${activeSlot.provider}:${activeSlot.symbol}`;
        const dialogLastPrice = activeSlotIsReplay ? (activeReplayPriceRes ?? 0) : (latestPrices[key] || 0);
        return (
          <PositionTradeDialog
            drawing={d}
            provider={activeSlot.provider}
            symbol={activeSlot.symbol}
            displayName={activeSlot.displayName}
            lastPrice={dialogLastPrice}
            precision={activeSlot.precision}
            positions={acct.positions}
            orders={acct.orders}
            replay={activeSlotIsReplay}
            onUpdateDrawing={(nd) =>
              commitDrawingsWithUndo(activeSlot.id, activeSlot.drawings.map((x) => (x.id === nd.id ? nd : x)))
            }
            onPlace={(ord) => handlePlacePaperOrder(ord, activeSlot.id)}
            onClosePosition={(posId) => handleClosePosition(posId, activeAccountKey)}
            onCancelOrder={(orderId) => handleCancelOrder(orderId, activeAccountKey)}
            onUpdateSLTP={(posId, sl, tp) => handleUpdatePositionSLTP(posId, sl, tp, activeAccountKey)}
            onOpenStyle={() => {
              setStyleRequest((r) => ({ id: d.id, count: (r?.count ?? 0) + 1 }));
              setTradeDrawingId(null);
            }}
            onClose={() => setTradeDrawingId(null)}
          />
        );
      })()}

      {/* Mobile Primary 5-Tab Bottom Navigation (<600px) */}
      {/* Phone: while a replay runs, its controls take the place of the tab bar and the symbol/timeframe panel above stays. */}
      {!activeSlotIsReplay && <MobileNavBar activeTab={mobileTab} onChangeTab={setMobileTab} />}

      <ReplayController
        replay={replay}
        timezone={workspace.chartSettings.timezone}
        replayEquity={activeReplayAcct.balance + replayUnrealized}
        onTogglePlay={() => {
          const sid = activeSlot.id;
          setReplaySessions((prev) => {
            const cur = prev[sid];
            if (!cur) return prev;
            return { ...prev, [sid]: { ...cur, playing: !cur.playing } };
          });
        }}
        onStepForward={() => stepReplaySlotOnce(activeSlot.id, true)}
        onChangeSpeed={(speed) => {
          const sid = activeSlot.id;
          setReplaySessions((prev) => {
            const cur = prev[sid];
            if (!cur) return prev;
            return { ...prev, [sid]: { ...cur, speed } };
          });
        }}
        chartTimeframe={activeSlot.timeframe}
        intrabarOk={intrabarSupported(timeframeToMs(activeSlot.timeframe))}
        onPickStart={() => {
          const sid = activeSlot.id;
          setReplaySessions((prev) => {
            const cur = prev[sid];
            if (!cur) return prev;
            return { ...prev, [sid]: { ...cur, playing: false, pickingStart: true } };
          });
        }}
        onCancelPick={() => {
          const sid = activeSlot.id;
          setReplaySessions((prev) => {
            const cur = prev[sid];
            if (!cur) return prev;
            if (cur.cutoffTime === null) {
              const next = { ...prev };
              delete next[sid];
              return next;
            }
            return { ...prev, [sid]: { ...cur, pickingStart: false } };
          });
        }}
        onJumpRealtime={() => {
          const sid = activeSlot.id;
          setReplaySessions((prev) => {
            if (!prev[sid]) return prev;
            const next = { ...prev };
            delete next[sid];
            return next;
          });
          window.setTimeout(() => canvasHandlesRef.current[sid]?.scrollToLatest(), 150);
        }}
        onJumpToTime={async (ms) => {
          const sid = activeSlot.id;
          let target = ms;
          const have = slotBarsRef.current[sid] || [];
          const loader = historyLoadersRef.current[sid];
          if (have.length > 0 && have[0].time > ms && loader) {
            pushToast('Bar Replay', 'Loading history back to that date …', 'info');
            const oldest = await loader(ms);
            if (oldest !== null && oldest > ms) {
              const rs = workspaceRef.current.slots.find((x) => x.id === sid) || activeSlot;
              target = oldest + 20 * timeframeToMs(rs.timeframe);
              pushToast('Bar Replay', `History for this market only goes back to ${new Date(oldest).toISOString().slice(0, 10)}, so replay starts there. Add a historical data file for earlier years.`, 'info');
            }
          }
          setReplaySessions((prev) => {
            const cur = prev[sid] ?? startSlotReplaySession(activeSlot);
            return {
              ...prev,
              [sid]: {
                ...cur,
                pickingStart: false,
                playing: false,
                cutoffTime: target,
                lastEvaluatedBarTime: null,
                lastReplayMark: null,
                lastReplayBarTime: null,
              },
            };
          });
        }}
        onJumpFirstBar={() => {
          const sid = activeSlot.id;
          const bars = slotBarsRef.current[sid] || [];
          const targetBar = bars[Math.min(20, Math.max(0, bars.length - 1))];
          if (targetBar) {
            setReplaySessions((prev) => {
              const cur = prev[sid] ?? startSlotReplaySession(activeSlot);
              return {
                ...prev,
                [sid]: {
                  ...cur,
                  pickingStart: false,
                  playing: false,
                  cutoffTime: targetBar.time,
                  lastEvaluatedBarTime: null,
                  lastReplayMark: null,
                  lastReplayBarTime: null,
                },
              };
            });
          }
        }}
        onJumpRandom={() => {
          const sid = activeSlot.id;
          const bars = slotBarsRef.current[sid] || [];
          if (bars.length > 30) {
            const idx = 20 + Math.floor(Math.random() * (bars.length - 25));
            setReplaySessions((prev) => {
              const cur = prev[sid] ?? startSlotReplaySession(activeSlot);
              return {
                ...prev,
                [sid]: {
                  ...cur,
                  pickingStart: false,
                  playing: false,
                  cutoffTime: bars[idx].time,
                  lastEvaluatedBarTime: null,
                  lastReplayMark: null,
                  lastReplayBarTime: null,
                },
              };
            });
          }
        }}
        onToggleLowerTf={() => {
          const sid = activeSlot.id;
          const rs = workspaceRef.current.slots.find((x) => x.id === sid) || activeSlot;
          const cur = replaySessionsRef.current[sid];
          if (!cur?.useLowerTimeframe && !intrabarSupported(timeframeToMs(rs.timeframe))) {
            pushToast('Intrabar replay', 'Needs a chart between 5m and 4h. It builds each candle from 1-minute data.', 'info');
            return;
          }
          setReplaySessions((prev) => {
            const c = prev[sid];
            if (!c) return prev;
            return { ...prev, [sid]: { ...c, useLowerTimeframe: !c.useLowerTimeframe } };
          });
        }}
        onExit={() => {
          const sid = activeSlot.id;
          setReplaySessions((prev) => {
            if (!prev[sid]) return prev;
            const next = { ...prev };
            delete next[sid];
            return next;
          });
        }}
      />



      <PineInputsSheet script={pineSettingsScript} onPreview={previewScriptInputs} onClose={() => setPineSettingsId(null)} />
      <HistoryDataSheet
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        provider={activeSlot.provider}
        symbol={activeSlot.symbol}
        displayName={activeSlot.displayName}
      />
      <PineEditorSheet
        open={pineEditor.open}
        scripts={workspace.customScripts}
        activeSlotId={activeSlot.id}
        results={pineResults}
        initialScriptId={pineEditor.scriptId}
        initialAiOpen={!!pineEditor.ai}
        initialBacktestOpen={!!pineEditor.backtest}
        onSendToExplore={handleSendToExplore}
        onSaveBacktest={handleSaveBacktest}
        onSaveToExplore={handleSaveScriptToExplore}
        aiLibrary={(workspace.indicatorLibrary || []).map((e) => ({ id: e.id, name: e.name, kind: e.kind, code: e.code, description: e.description }))}
        onCompile={async (code, name) => {
          const b = slotBarsRef.current[activeSlot.id] || [];
          if (b.length === 0) return null;
          return runPine('compile_check', name, code, b, { timeframe: activeSlot.timeframe, symbol: activeSlot.symbol });
        }}
        tester={{
          chart: { provider: activeSlot.provider, symbol: activeSlot.symbol, displayName: activeSlot.displayName, timeframe: activeSlot.timeframe },
          library: [
            ...(workspace.indicatorLibrary || []).filter((e) => e.code).map((e) => ({ key: `i${e.id}`, scriptId: e.scriptId, name: e.name, code: e.code, source: 'explore' as const })),
            ...(workspace.strategyReports || []).filter((e) => e.code).map((e) => ({ key: `r${e.id}`, scriptId: e.scriptId, name: e.name, code: e.code, source: 'backtested' as const })),
          ],
        }}
        strategySettings={workspace.strategySettings}
        onUpdateStrategySettings={(next) => setWorkspace((prev) => ({ ...prev, strategySettings: next }))}
        getBarInfo={() => {
          const b = slotBarsRef.current[activeSlot.id] || [];
          return { bars: b.length, first: b[0]?.time, last: b[b.length - 1]?.time, symbol: activeSlot.displayName, timeframe: activeSlot.timeframe };
        }}
        onClose={() => setPineEditor({ open: false, scriptId: null })}
        onSaveScript={(script) =>
          setWorkspace((prev) => ({
            ...prev,
            customScripts: prev.customScripts.map((sc) => (sc.id === script.id ? { ...script, enabledOnSlots: sc.enabledOnSlots } : sc)),
          }))
        }
        onCreateScript={(script) =>
          setWorkspace((prev) => ({ ...prev, customScripts: [script, ...prev.customScripts] }))
        }
        onDeleteScript={(id) =>
          setWorkspace((prev) => ({ ...prev, customScripts: prev.customScripts.filter((sc) => sc.id !== id) }))
        }
        onToggleOnSlot={(scriptId) => toggleScriptOnSlot(scriptId, activeSlot.id)}
        getChartContext={() =>
          buildChartContext({
            slot: activeSlot,
            bars: slotBarsRef.current[activeSlot.id] || [],
            scripts: workspace.customScripts,
            results: pineResults,
          })
        }
        capturePng={() => canvasHandlesRef.current[activeSlot.id]?.capturePng() ?? null}
      />


      {/* Modals */}
      <SymbolSearchModal
        open={symbolModal.open}
        mode={symbolModal.mode}
        watchlist={workspace.watchlist}
        onClose={() => setSymbolModal((s) => ({ ...s, open: false }))}
        onSelect={(sym) => {
          if (symbolModal.mode === 'compare') {
            const color = COMPARE_COLORS[activeSlot.compares.length % COMPARE_COLORS.length];
            updateSlot(activeSlot.id, {
              compares: [
                ...activeSlot.compares,
                {
                  id: `cmp_${Date.now()}`,
                  provider: sym.provider,
                  symbol: sym.symbol,
                  displayName: sym.displayName,
                  color,
                  visible: true,
                },
              ],
            });
          } else if (symbolModal.mode === 'watchlist') {
            setWorkspace((prev) => {
              const exists = prev.watchlist.some(
                (w) => w.provider === sym.provider && w.symbol === sym.symbol
              );
              if (exists) return prev;
              const nextItems = [
                {
                  provider: sym.provider,
                  symbol: sym.symbol,
                  displayName: sym.displayName,
                  category: sym.category,
                  precision: sym.precision,
                  section: watchlistSection(sym),
                },
                ...prev.watchlist,
              ];
              return {
                ...prev,
                watchlist: nextItems,
                watchlists: prev.watchlists.map((wl) =>
                  wl.id === prev.activeWatchlistId ? { ...wl, items: nextItems } : wl
                ),
              };
            });
          } else {
            handleSelectSymbol(sym);
          }
        }}
        onToggleWatchlist={(sym) =>
          setWorkspace((prev) => {
            const exists = prev.watchlist.some(
              (w) => w.provider === sym.provider && w.symbol === sym.symbol
            );
            const nextItems = exists
              ? prev.watchlist.filter((w) => !(w.provider === sym.provider && w.symbol === sym.symbol))
              : [
                  {
                    provider: sym.provider,
                    symbol: sym.symbol,
                    displayName: sym.displayName,
                    category: sym.category,
                    precision: sym.precision,
                    section: watchlistSection(sym),
                  },
                  ...prev.watchlist,
                ];
            return {
              ...prev,
              watchlist: nextItems,
              watchlists: prev.watchlists.map((wl) =>
                wl.id === prev.activeWatchlistId ? { ...wl, items: nextItems } : wl
              ),
            };
          })
        }
      />

      <IndicatorsModal
        open={indicatorsOpen}
        activeSlot={activeSlot}
        customScripts={workspace.customScripts}
        templates={workspace.indicatorTemplates}
        favoriteIndicators={workspace.favoriteIndicators || []}
        onClose={() => setIndicatorsOpen(false)}
        onAddIndicator={(ind: IndicatorInstance) =>
          updateSlot(activeSlot.id, { indicators: [...activeSlot.indicators, ind] })
        }
        onToggleFavoriteIndicator={handleToggleFavoriteIndicator}
        onToggleCustomScript={(scriptId) =>
          setWorkspace((prev) => ({
            ...prev,
            customScripts: prev.customScripts.map((sc) => {
              if (sc.id !== scriptId) return sc;
              const exists = sc.enabledOnSlots.includes(activeSlot.id);
              return {
                ...sc,
                enabledOnSlots: exists
                  ? sc.enabledOnSlots.filter((id) => id !== activeSlot.id)
                  : [...sc.enabledOnSlots, activeSlot.id],
              };
            }),
          }))
        }
        onSaveTemplate={(name) =>
          setWorkspace((prev) => ({
            ...prev,
            indicatorTemplates: [
              {
                id: `tpl_${Date.now()}`,
                name,
                indicators: activeSlot.indicators.map((i) => ({ ...i })),
              },
              ...prev.indicatorTemplates,
            ],
          }))
        }
        onApplyTemplate={(tpl) =>
          updateSlot(activeSlot.id, {
            indicators: tpl.indicators.map((i, idx) => ({
              ...i,
              id: `ind_${i.indicatorId}_${Date.now()}_${idx}`,
            })),
          })
        }
        onDeleteTemplate={(id) =>
          setWorkspace((prev) => ({
            ...prev,
            indicatorTemplates: prev.indicatorTemplates.filter((t) => t.id !== id),
          }))
        }
      />

      <AlertModal
        open={alertModal.open}
        activeSlot={activeSlot}
        currentPrice={activeCurrentPrice}
        prefillPrice={alertModal.prefillPrice}
        editingAlert={alertModal.editingAlert}
        onClose={() => setAlertModal({ open: false, editingAlert: null })}
        onSaveAlert={(alertData, editingId) => {
          if (alertData.notification && typeof Notification !== 'undefined' && Notification.permission === 'default') {
            void Notification.requestPermission().catch(() => {});
          }
          if (editingId) {
            setWorkspace((prev) => ({
              ...prev,
              alerts: prev.alerts.map((a) => (a.id === editingId ? { ...a, ...alertData } : a)),
            }));
            pushToast('Alert Updated', `${alertData.name || alertData.displayName}`, 'info');
          } else {
            const newAlert: PriceAlert = {
              ...alertData,
              id: `al_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
              createdAt: Date.now(),
              active: true,
            };
            setWorkspace((prev) => ({ ...prev, alerts: [newAlert, ...prev.alerts] }));
            pushToast(
              'Alert Created',
              `${newAlert.displayName} ${newAlert.condition.replace(/_/g, ' ')} @ ${formatPrice(
                newAlert.targetPrice,
                activeSlot.precision
              )}`,
              'info'
            );
          }
        }}
      />

      <ChartSettingsModal
        open={settingsOpen}
        settings={workspace.chartSettings}
        isDark={workspace.theme === 'dark'}
        onChange={(next) => setWorkspace((prev) => ({ ...prev, chartSettings: next }))}
        onClose={() => setSettingsOpen(false)}
      />

      <SymbolDetailModal
        open={detailModal.open}
        symbolInfo={detailModal.symbolInfo}
        initialBars={
          detailModal.symbolInfo.provider === activeSlot.provider &&
          detailModal.symbolInfo.symbol === activeSlot.symbol
            ? slotBarsRef.current[activeSlot.id]
            : undefined
        }
        livePrice={
          detailModal.livePrice ??
          latestPrices[`${detailModal.symbolInfo.provider}:${detailModal.symbolInfo.symbol}`]
        }
        isInWatchlist={workspace.watchlist.some(
          (w) =>
            w.provider === detailModal.symbolInfo.provider &&
            w.symbol === detailModal.symbolInfo.symbol
        )}
        initialTab={detailModal.initialTab}
        onClose={() => setDetailModal((d) => ({ ...d, open: false }))}
        onOpenChart={(sym) => {
          handleSelectSymbol(sym);
          setMobileTab('chart');
        }}
        onToggleWatchlist={(sym) =>
          setWorkspace((prev) => {
            const exists = prev.watchlist.some(
              (w) => w.provider === sym.provider && w.symbol === sym.symbol
            );
            const nextItems = exists
              ? prev.watchlist.filter(
                  (w) => !(w.provider === sym.provider && w.symbol === sym.symbol)
                )
              : [sym, ...prev.watchlist];
            return {
              ...prev,
              watchlist: nextItems,
              watchlists: prev.watchlists.map((wl) =>
                wl.id === prev.activeWatchlistId ? { ...wl, items: nextItems } : wl
              ),
            };
          })
        }
        onCreateAlert={(price) => setAlertModal({ open: true, prefillPrice: price })}
        onPaperTrade={() => {
          handleSelectSymbol(detailModal.symbolInfo);
          setMobileTab('chart');
          setBottomTab('paper');
          setBottomOpen(true);
        }}
      />

      <AnalysisHubSheet
        quickTrade={showQuickTrade}
        invertScale={Boolean(workspace.chartSettings.scales.invert)}
        onToggleQuickTrade={() => setShowQuickTrade((v) => !v)}
        onUpdateSlot={(patch) => updateSlot(activeSlot.id, patch)}
        onToggleInvert={() =>
          setWorkspace((prev) => ({
            ...prev,
            chartSettings: {
              ...prev.chartSettings,
              scales: { ...prev.chartSettings.scales, invert: !prev.chartSettings.scales.invert },
            },
          }))
        }
        onGoToTime={(ms) => canvasHandlesRef.current[activeSlot.id]?.goToTime(ms)}
        open={hubOpen}
        activeSlot={activeSlot}
        layout={workspace.layout}
        sync={workspace.sync}
        namedLayouts={workspace.namedLayouts}
        replayActive={activeSlotIsReplay}
        onClose={() => setHubOpen(false)}
        onChangeLayout={(layout) => setWorkspace((prev) => ({ ...prev, layout }))}
        onToggleSync={(key) =>
          setWorkspace((prev) => ({
            ...prev,
            sync: { ...prev.sync, [key]: !prev.sync[key] },
          }))
        }
        onSaveNamedLayout={(name) =>
          setWorkspace((prev) => ({
            ...prev,
            namedLayouts: [
              {
                id: `nl_${Date.now()}`,
                name,
                savedAt: Date.now(),
                layout: prev.layout,
                slots: prev.slots,
              },
              ...prev.namedLayouts,
            ],
          }))
        }
        onLoadNamedLayout={(id) =>
          setWorkspace((prev) => {
            const found = prev.namedLayouts.find((n) => n.id === id);
            if (!found) return prev;
            return { ...prev, layout: found.layout, slots: found.slots };
          })
        }
        onDeleteNamedLayout={(id) =>
          setWorkspace((prev) => ({
            ...prev,
            namedLayouts: prev.namedLayouts.filter((n) => n.id !== id),
          }))
        }
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenPaperBroker={() => {
          setBottomTab('paper');
          setBottomOpen(true);
        }}
        onOpenIndicators={() => setIndicatorsOpen(true)}
        onOpenCompare={() => setSymbolModal({ open: true, mode: 'compare' })}
        onOpenAlerts={() => setAlertModal({ open: true })}
        onToggleReplay={toggleReplayForActiveSlot}
        onChangeChartType={(ct) => updateSlot(activeSlot.id, { chartType: ct })}
        onOpenObjectTree={openObjectTree}
        onOpenSymbolInfo={(tab) => openSymbolDetailForSlot(activeSlot, tab || 'overview')}
        onOpenPineEditor={() => setPineEditor({ open: true, scriptId: null })}
        onOpenScreener={() => {
          setBottomTab('screener');
          setBottomOpen(true);
        }}
        onOpenHeatmap={() => {
          setBottomTab('heatmap');
          setBottomOpen(true);
        }}
        onTakeSnapshot={handleTakeSnapshot}
        onExportCsv={handleExportCsv}
        onOpenHistory={() => setHistoryOpen(true)}
        onPublishIdea={() =>
          handlePublishIdea({
            title: `${activeSlot.displayName} (${activeSlot.timeframe}) Setup`,
            notes: `Saved ${activeSlot.drawings.length} drawings and ${activeSlot.indicators.length} indicators.`,
            bias: 'neutral',
            provider: activeSlot.provider,
            symbol: activeSlot.symbol,
            displayName: activeSlot.displayName,
            timeframe: activeSlot.timeframe,
            entryPrice: activeCurrentPrice,
            indicators: activeSlot.indicators.map((i) => i.name),
            drawingsCount: activeSlot.drawings.length,
            snapshotSlot: JSON.parse(JSON.stringify(activeSlot)),
          }, canvasHandlesRef.current[activeSlot.id]?.capturePng() ?? null)
        }
      />

      {/* Non-blocking Toast Notifications */}
      <div className="fixed bottom-16 min-[600px]:bottom-12 right-3 min-[600px]:right-14 z-50 flex flex-col gap-2 pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            className="pointer-events-auto w-72 p-3 rounded-lg bg-elevated border border-line shadow-xl flex items-start gap-2.5"
          >
            {t.tone === 'alert' ? (
              <Bell className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-[#089981] shrink-0 mt-0.5" />
            )}
            <div className="flex-1 min-w-0">
              <div className="text-xs font-semibold text-ink">{t.title}</div>
              <div className="text-[11px] text-ink-2 mt-0.5">{t.detail}</div>
            </div>
            <button
              type="button"
              onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
              className="text-ink-3 hover:text-ink"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
