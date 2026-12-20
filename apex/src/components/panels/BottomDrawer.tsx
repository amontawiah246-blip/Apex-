import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  BookmarkPlus,
  ChevronDown,
  ChevronUp,
  Code2,
  Grid,
  Maximize2,
  Minimize2,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings2,
  Terminal,
  Trash2,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type {
  Bar,
  ChartSlotConfig,
  ChartTimezone,
  CustomScript,
  PaperAccountState,
  PaperOrder,
  PaperPosition,
  PineExecutionResult,
  ProviderId,
  SavedScreen,
  StrategyTesterSettings,
  SymbolInfo,
  TickerSnapshot,
} from '../../types/trading';
import { fetchBinance24hTickers, fetchBinanceKlines } from '../../services/binanceApi';
import { fetchDerivDailyStats, fetchDerivOlderCandles, fetchDerivSymbols } from '../../services/derivApi';
import { calcRSI, calcSMA } from '../../engine/indicators';
import { runStrategyInWorker } from '../../engine/pineRuntime';
import { runPine } from '../../engine/pineRun';
import { isNativePine } from '../../engine/pineTsAdapter';
import {
  formatCompactNumber,
  formatCurrency,
  formatFullTimestamp,
  formatPrice,
  formatSignedPercent,
} from '../../utils/format';
import { tvTicker } from '../../utils/symbolNames';

export type BottomTab = 'paper' | 'script' | 'screener' | 'heatmap';

interface BottomDrawerProps {
  activeTab: BottomTab;
  open: boolean;
  height?: number;
  onResizeHeight?: (h: number) => void;
  activeSlot: ChartSlotConfig;
  latestPrices: Record<string, number>;
  bestQuotes: Record<string, { bid: number; ask: number }>;
  paperAccount: PaperAccountState;
  replayActive: boolean;
  replayPaperAccount: PaperAccountState;
  /** When `replayActive` is true, overrides live market price strictly with the active slot's replay bar close (or null if unavailable). */
  activeMarketPriceOverride?: number | null;
  /** Returns isolated mark price for each displayed position without crossing live/replay contexts. */
  markPriceForPosition?: (pos: PaperPosition) => number;
  timezone: ChartTimezone;
  strategySettings: StrategyTesterSettings;
  savedScreens: SavedScreen[];
  customScripts: CustomScript[];
  prefillOrderPrice: number | null;
  onChangeTab: (t: BottomTab) => void;
  onToggleOpen: () => void;
  onPlacePaperOrder: (order: Omit<PaperOrder, 'id' | 'status' | 'createdAt'>) => void;
  onClosePosition: (posId: string) => void;
  onCancelOrder: (orderId: string) => void;
  onResetPaperAccount: (startingBalance: number, feeRate?: number, slippagePct?: number) => void;
  onUpdatePaperSettings: (feeRate: number, slippagePct: number) => void;
  onUpdateStrategySettings: (next: StrategyTesterSettings) => void;
  onSaveScreen: (screen: SavedScreen) => void;
  onDeleteScreen: (id: string) => void;
  onSaveScript: (script: CustomScript) => void;
  onToggleScriptOnSlot: (scriptId: string, slotId: string) => void;
  onCreateScript: () => void;
  onSelectSymbol: (item: Pick<SymbolInfo, 'provider' | 'symbol' | 'displayName' | 'precision'>) => void;
}

interface ScreenerTechCache {
  rsi14: number | null;
  sma20: number | null;
  sma50: number | null;
  lastClose: number;
}

export const BottomDrawer: React.FC<BottomDrawerProps> = ({
  activeTab,
  open,
  height = 260,
  onResizeHeight,
  activeSlot,
  latestPrices,
  bestQuotes,
  paperAccount,
  replayActive,
  replayPaperAccount,
  activeMarketPriceOverride,
  markPriceForPosition,
  timezone,
  strategySettings,
  savedScreens,
  customScripts,
  prefillOrderPrice,
  onChangeTab,
  onToggleOpen,
  onPlacePaperOrder,
  onClosePosition,
  onCancelOrder,
  onResetPaperAccount,
  onUpdatePaperSettings,
  onUpdateStrategySettings,
  onSaveScreen,
  onDeleteScreen,
  onSaveScript,
  onToggleScriptOnSlot,
  onCreateScript,
  onSelectSymbol,
}) => {
  const activeAccount = replayActive ? replayPaperAccount : paperAccount;
  const [draggingResize, setDraggingResize] = useState(false);
  const [maximized, setMaximized] = useState(false);

  // Paper trading form state
  const [orderSide, setOrderSide] = useState<'buy' | 'sell'>('buy');
  const [orderType, setOrderType] = useState<'market' | 'limit' | 'stop' | 'stop_limit'>('market');
  const [qtyStr, setQtyStr] = useState('0.1');
  const [limitStr, setLimitStr] = useState('');
  const [stopTriggerStr, setStopTriggerStr] = useState('');
  const [slStr, setSlStr] = useState('');
  const [tpStr, setTpStr] = useState('');
  const [leverage, setLeverage] = useState(1);
  const [paperSubTab, setPaperSubTab] = useState<'positions' | 'orders' | 'history' | 'equity'>('positions');
  const [showPaperCfg, setShowPaperCfg] = useState(false);
  const [startBalInput, setStartBalInput] = useState(String(activeAccount.initialBalance || 100000));
  const [feePctInput, setFeePctInput] = useState(String((activeAccount.feeRate ?? 0.001) * 100));
  const [slipPctInput, setSlipPctInput] = useState(String((activeAccount.slippagePct ?? 0.0002) * 100));

  useEffect(() => {
    if (prefillOrderPrice !== null) {
      setOrderType('limit');
      setLimitStr(String(prefillOrderPrice));
    }
  }, [prefillOrderPrice]);

  // Script & Backtest state
  const [selectedScriptId, setSelectedScriptId] = useState(customScripts[0]?.id || '');
  const selectedScript = useMemo(
    () => customScripts.find((s) => s.id === selectedScriptId) || customScripts[0],
    [customScripts, selectedScriptId]
  );
  const [codeDraft, setCodeDraft] = useState(selectedScript?.code || '');
  const [scriptSubView, setScriptSubView] = useState<'editor' | 'report' | 'trades' | 'props'>('editor');
  const [backtestResult, setBacktestResult] = useState<PineExecutionResult | null>(null);
  const [backtesting, setBacktesting] = useState(false);
  const [pineConsoleOpen, setPineConsoleOpen] = useState(false);
  const [pineLogs, setPineLogs] = useState<string[]>([
    'Pine Runtime ready. Edit indicator or strategy code and click "Add to Chart" or "Run Backtest".',
  ]);
  const [scriptMenuOpen, setScriptMenuOpen] = useState(false);
  const [renamingScript, setRenamingScript] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');

  useEffect(() => {
    if (selectedScript) {
      setCodeDraft(selectedScript.code);
    }
  }, [selectedScript?.id]);

  // Screener & Heatmap state
  const [screenerData, setScreenerData] = useState<TickerSnapshot[]>([]);
  const [derivList, setDerivList] = useState<SymbolInfo[]>([]);
  const [screenerLoading, setScreenerLoading] = useState(false);
  const [screenerSearch, setScreenerSearch] = useState('');
  const [screenerMarket, setScreenerMarket] = useState<'all' | 'binance' | 'deriv_syn' | 'deriv_fx'>('all');
  const [quoteFilter, setQuoteFilter] = useState<string>('ALL');
  const [minChangeFilter, setMinChangeFilter] = useState<string>('');
  const [minVolFilter, setMinVolFilter] = useState<string>('');
  const [rsiFilter, setRsiFilter] = useState<'any' | 'overbought' | 'oversold'>('any');
  const [maCrossFilter, setMaCrossFilter] = useState<'any' | 'above_sma20' | 'below_sma20' | 'golden_cross'>('any');
  const [sortCol, setSortCol] = useState<'quoteVolume24h' | 'changePercent24h' | 'lastPrice'>('quoteVolume24h');
  const [sortAsc, setSortAsc] = useState(false);
  const [techCache, setTechCache] = useState<Record<string, ScreenerTechCache>>({});
  const [derivStatsCache, setDerivStatsCache] = useState<
    Record<string, { lastPrice: number; changePercent: number }>
  >({});
  const derivStatsLoadingRef = useRef(new Set<string>());
  const techLoadingRef = useRef(new Set<string>());
  const [newScreenName, setNewScreenName] = useState('');

  const loadMarketDirectory = async () => {
    setScreenerLoading(true);
    try {
      const [tickers, derivSyms] = await Promise.all([
        fetchBinance24hTickers().catch(() => []),
        fetchDerivSymbols().catch(() => []),
      ]);
      setScreenerData(tickers);
      setDerivList(derivSyms);
    } finally {
      setScreenerLoading(false);
    }
  };

  useEffect(() => {
    if (open && (activeTab === 'screener' || activeTab === 'heatmap') && screenerData.length === 0) {
      loadMarketDirectory();
    }
  }, [open, activeTab, screenerData.length]);

  const activePriceKey = `${activeSlot.provider}:${activeSlot.symbol}`;
  const currentMarketPrice = replayActive
    ? activeMarketPriceOverride && activeMarketPriceOverride > 0
      ? activeMarketPriceOverride
      : 0
    : latestPrices[activePriceKey] || 0;
  const currentQuote = replayActive ? undefined : bestQuotes[activePriceKey];

  const resolveMark = (pos: PaperPosition) =>
    markPriceForPosition
      ? markPriceForPosition(pos)
      : latestPrices[`${pos.provider}:${pos.symbol}`] || pos.entryPrice;

  const { unrealizedPnl, totalRealized } = useMemo(() => {
    let u = 0;
    for (const pos of activeAccount.positions) {
      const mark = markPriceForPosition
        ? markPriceForPosition(pos)
        : latestPrices[`${pos.provider}:${pos.symbol}`] || pos.entryPrice;
      const diff = pos.side === 'long' ? mark - pos.entryPrice : pos.entryPrice - mark;
      u += diff * pos.qty;
    }
    const r = activeAccount.history.reduce((acc, h) => acc + h.realizedPnl, 0);
    return { unrealizedPnl: u, totalRealized: r };
  }, [activeAccount.positions, activeAccount.history, latestPrices, markPriceForPosition]);

  const totalEquity = activeAccount.balance + unrealizedPnl;

  const handleOrderSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const qty = parseFloat(qtyStr);
    if (!Number.isFinite(qty) || qty <= 0) return;

    const bestFill =
      orderSide === 'buy'
        ? currentQuote?.ask || currentMarketPrice
        : currentQuote?.bid || currentMarketPrice;

    const limitPrice = orderType === 'market' ? bestFill : parseFloat(limitStr);
    if (!Number.isFinite(limitPrice) || limitPrice <= 0) return;
    const stopPrice = orderType === 'stop_limit' ? parseFloat(stopTriggerStr) : undefined;
    if (orderType === 'stop_limit' && (!stopPrice || !Number.isFinite(stopPrice) || stopPrice <= 0)) return;

    const stopLoss = slStr ? parseFloat(slStr) : undefined;
    const takeProfit = tpStr ? parseFloat(tpStr) : undefined;

    onPlacePaperOrder({
      provider: activeSlot.provider,
      symbol: activeSlot.symbol,
      displayName: activeSlot.displayName,
      side: orderSide,
      type: orderType,
      qty,
      limitPrice,
      stopPrice,
      stopLoss: stopLoss && Number.isFinite(stopLoss) ? stopLoss : undefined,
      takeProfit: takeProfit && Number.isFinite(takeProfit) ? takeProfit : undefined,
      leverage,
    });
  };

  const handleRunBacktest = async () => {
    if (!selectedScript) return;
    const updated: CustomScript = {
      ...selectedScript,
      code: codeDraft,
      updatedAt: Date.now(),
    };
    onSaveScript(updated);
    setBacktesting(true);
    try {
      let bars: Bar[] = [];
      if (activeSlot.provider === 'binance') {
        bars = await fetchBinanceKlines(activeSlot.symbol, activeSlot.timeframe, 1000);
      } else {
        bars = await fetchDerivOlderCandles(
          activeSlot.symbol,
          activeSlot.timeframe,
          Math.floor(Date.now() / 1000),
          1000
        );
      }
      if (bars.length > 0) {
        const tick = Math.pow(10, -activeSlot.precision);
        // Native Pine v5/v6 runs on PineTS; old JS-style scripts keep the sandboxed worker.
        const res = isNativePine(updated.code)
          ? await runPine(updated.id, updated.name, updated.code, bars, { timeframe: activeSlot.timeframe, symbol: activeSlot.symbol, inputs: updated.inputs })
          : await runStrategyInWorker(updated.id, updated.name, updated.code, bars, strategySettings, tick);
        setBacktestResult(res);
        setPineLogs((prev) => [
          ...prev.slice(-19),
          res.error
            ? `[ERROR] ${res.error}`
            : `[OK] Executed "${updated.name}" on ${bars.length} bars of ${activeSlot.symbol}: ${res.plots.length} plots${
                res.strategy ? `, ${res.strategy.totalTrades} trades (${res.strategy.netProfit >= 0 ? '+' : ''}${formatCurrency(res.strategy.netProfit)})` : ''
              }`,
        ]);
        if (res.error) setPineConsoleOpen(true);
        if (res.isStrategy && !res.error) setScriptSubView('report');
      }
    } finally {
      setBacktesting(false);
    }
  };

  const prefilteredScreenerRows = useMemo(() => {
    const q = screenerSearch.trim().toLowerCase();
    const minChg = minChangeFilter !== '' ? parseFloat(minChangeFilter) : null;
    const minVol = minVolFilter !== '' ? parseFloat(minVolFilter) : null;

    const binanceRows = screenerData.map((t) => ({
      provider: 'binance' as ProviderId,
      symbol: t.symbol,
      displayName: t.displayName,
      category: t.category,
      lastPrice: t.lastPrice,
      changePercent24h: t.changePercent24h,
      high24h: t.high24h,
      low24h: t.low24h,
      quoteVolume24h: t.quoteVolume24h,
      precision: t.precision,
    }));

    const derivRows = derivList.map((d) => {
      const ds = derivStatsCache[d.symbol];
      return {
        provider: 'deriv' as ProviderId,
        symbol: d.symbol,
        displayName: d.displayName,
        category: d.category,
        lastPrice: latestPrices[`deriv:${d.symbol}`] || ds?.lastPrice || 0,
        changePercent24h: ds?.changePercent ?? 0,
        high24h: 0,
        low24h: 0,
        quoteVolume24h: 0,
        precision: d.precision,
      };
    });

    let combined =
      screenerMarket === 'binance'
        ? binanceRows
        : screenerMarket === 'deriv_syn'
        ? derivRows.filter((r) => r.category === 'synthetics')
        : screenerMarket === 'deriv_fx'
        ? derivRows.filter(
            (r) =>
              r.category === 'forex' || r.category === 'commodities' || r.category === 'indices'
          )
        : [...binanceRows.slice(0, 150), ...derivRows];

    if (quoteFilter !== 'ALL') {
      combined = combined.filter((r) => r.symbol.endsWith(quoteFilter));
    }
    if (minChg !== null && Number.isFinite(minChg)) {
      combined = combined.filter((r) => r.changePercent24h >= minChg);
    }
    if (minVol !== null && Number.isFinite(minVol)) {
      combined = combined.filter((r) => r.quoteVolume24h >= minVol);
    }
    if (q) {
      combined = combined.filter(
        (r) =>
          r.symbol.toLowerCase().includes(q) ||
          r.displayName.toLowerCase().includes(q) ||
          r.category.toLowerCase().includes(q)
      );
    }

    combined.sort((a, b) => {
      const av = a[sortCol];
      const bv = b[sortCol];
      return sortAsc ? av - bv : bv - av;
    });

    return combined.slice(0, 80);
  }, [
    screenerData,
    derivList,
    screenerSearch,
    screenerMarket,
    quoteFilter,
    minChangeFilter,
    minVolFilter,
    sortCol,
    sortAsc,
    latestPrices,
    derivStatsCache,
  ]);

  // Lazy-fetch Deriv 24h stats + RSI(14) & SMA(20)/SMA(50) for visible screener rows
  useEffect(() => {
    if (!open || activeTab !== 'screener') return;

    const derivTargets = prefilteredScreenerRows
      .filter((r) => r.provider === 'deriv')
      .slice(0, 12);
    for (const row of derivTargets) {
      if (derivStatsCache[row.symbol] || derivStatsLoadingRef.current.has(row.symbol)) continue;
      derivStatsLoadingRef.current.add(row.symbol);
      fetchDerivDailyStats(row.symbol)
        .then((st) => {
          if (!st) return;
          setDerivStatsCache((prev) => ({
            ...prev,
            [row.symbol]: { lastPrice: st.lastPrice, changePercent: st.changePercent },
          }));
        })
        .catch(() => {})
        .finally(() => {
          derivStatsLoadingRef.current.delete(row.symbol);
        });
    }

    const needTech = rsiFilter !== 'any' || maCrossFilter !== 'any';
    const targets = prefilteredScreenerRows
      .filter((r) => r.provider === 'binance')
      .slice(0, needTech ? 20 : 8);

    for (const row of targets) {
      const cacheKey = `${row.symbol}:1h`;
      if (techCache[cacheKey] || techLoadingRef.current.has(cacheKey)) continue;
      techLoadingRef.current.add(cacheKey);
      fetchBinanceKlines(row.symbol, '1h', 80)
        .then((bars) => {
          if (bars.length < 52) return;
          const closes = bars.map((b) => b.close);
          const rsiArr = calcRSI(closes, 14);
          const sma20Arr = calcSMA(closes, 20);
          const sma50Arr = calcSMA(closes, 50);
          const last = bars.length - 1;
          setTechCache((prev) => ({
            ...prev,
            [cacheKey]: {
              rsi14: rsiArr[last],
              sma20: sma20Arr[last],
              sma50: sma50Arr[last],
              lastClose: closes[last],
            },
          }));
        })
        .catch(() => {})
        .finally(() => {
          techLoadingRef.current.delete(cacheKey);
        });
    }
  }, [open, activeTab, prefilteredScreenerRows, rsiFilter, maCrossFilter, techCache, derivStatsCache]);

  const filteredScreenerRows = useMemo(() => {
    if (rsiFilter === 'any' && maCrossFilter === 'any') return prefilteredScreenerRows;
    return prefilteredScreenerRows.filter((row) => {
      const t = techCache[`${row.symbol}:1h`];
      if (!t) return false;
      if (rsiFilter === 'overbought' && (t.rsi14 === null || t.rsi14 < 70)) return false;
      if (rsiFilter === 'oversold' && (t.rsi14 === null || t.rsi14 > 35)) return false;
      if (maCrossFilter === 'above_sma20' && (t.sma20 === null || t.lastClose <= t.sma20))
        return false;
      if (maCrossFilter === 'below_sma20' && (t.sma20 === null || t.lastClose >= t.sma20))
        return false;
      if (
        maCrossFilter === 'golden_cross' &&
        (t.sma20 === null || t.sma50 === null || t.sma20 <= t.sma50)
      )
        return false;
      return true;
    });
  }, [prefilteredScreenerRows, techCache, rsiFilter, maCrossFilter]);

  const heatmapCoins = useMemo(() => screenerData.slice(0, 32), [screenerData]);

  const isScriptEnabledOnActive = selectedScript
    ? selectedScript.enabledOnSlots.includes(activeSlot.id)
    : false;

  const clampedHeight = maximized
    ? Math.max(360, Math.round(typeof window !== 'undefined' ? window.innerHeight * 0.62 : 480))
    : Math.max(160, Math.min(520, height));

  const startResizeY = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!onResizeHeight) return;
    e.preventDefault();
    const startY = e.clientY;
    const startH = clampedHeight;
    setMaximized(false);
    setDraggingResize(true);
    const onMove = (ev: PointerEvent) => {
      const next = Math.max(160, Math.min(520, Math.round(startH + (startY - ev.clientY))));
      onResizeHeight(next);
    };
    const onUp = () => {
      setDraggingResize(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <section
      data-testid="bottom-drawer"
      style={open && typeof window !== 'undefined' && window.innerWidth >= 600 ? { height: `${clampedHeight}px` } : undefined}
      className={`ui-drawer flex flex-col bg-surface border-t border-line shrink-0 ${
        open ? 'ui-sheet ui-sheet-in max-[599px]:h-[90dvh]' : 'h-[34px]'
      }`}
    >
      {/* Desktop vertical drag-resize handle */}
      {open && onResizeHeight && (
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize bottom panel"
          data-dragging={draggingResize ? 'true' : undefined}
          onPointerDown={startResizeY}
          className="hidden min-[600px]:block tv-resizer-y"
        />
      )}

      {/* Tab Bar */}
      <div data-sheet-handle className="ui-drawer-bar h-[34px] flex items-center justify-between gap-2 px-2 border-b border-line select-none shrink-0 overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-0.5 h-full shrink-0">
          {[
            {
              id: 'paper' as const,
              label: replayActive ? 'Replay Trading' : 'Trading Panel',
              icon: <Wallet className="w-3.5 h-3.5" />,
            },
            {
              id: 'script' as const,
              label: 'Strategy & Pine',
              icon: <Code2 className="w-3.5 h-3.5" />,
            },
            { id: 'screener' as const, label: 'Screener', icon: <BarChart3 className="w-3.5 h-3.5" /> },
            { id: 'heatmap' as const, label: 'Heatmap', icon: <Grid className="w-3.5 h-3.5" /> },
          ].map((t) => {
            const active = open && activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  if (active) onToggleOpen();
                  else {
                    onChangeTab(t.id);
                    if (!open) onToggleOpen();
                  }
                }}
                className={`relative h-full flex items-center gap-1.5 px-2.5 text-[12px] font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'text-accent'
                    : 'text-ink-2 hover:text-ink'
                }`}
              >
                {t.icon}
                <span>{t.label}</span>
                {active && (
                  <span className="absolute bottom-0 inset-x-1 h-[2px] bg-accent" />
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 text-xs shrink-0">
          <div className="hidden md:flex items-center gap-3 font-mono-tabular text-[11px]">
            {replayActive && (
              <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 dark:text-amber-400 font-semibold">
                REPLAY PAPER
              </span>
            )}
            <span className="text-ink-2 whitespace-nowrap">
              <span className="hidden lg:inline">Equity </span>
              <span className="text-ink font-semibold">
                {formatCurrency(totalEquity)}
              </span>
            </span>
            <span className="hidden lg:inline text-ink-2 whitespace-nowrap">
              Open P&L{' '}
              <span className={unrealizedPnl >= 0 ? 'text-[#089981]' : 'text-[#F23645]'}>
                {unrealizedPnl >= 0 ? '+' : ''}
                {formatCurrency(unrealizedPnl)}
              </span>
            </span>
          </div>
          {open && (
            <button
              type="button"
              onClick={() => setMaximized((m) => !m)}
              className="hidden min-[600px]:inline-flex shrink-0 h-6 w-6 items-center justify-center rounded text-ink-2 hover:text-ink hover:bg-fill"
              title={maximized ? 'Restore panel height' : 'Maximize panel'}
              aria-label={maximized ? 'Restore panel height' : 'Maximize panel'}
            >
              {maximized ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setMaximized(false);
              onToggleOpen();
            }}
            data-sheet-close={open ? true : undefined}
            className="shrink-0 h-6 w-6 inline-flex items-center justify-center rounded text-ink-2 hover:text-ink hover:bg-fill"
            title={open ? 'Collapse Panel' : 'Expand Panel'}
            aria-label={open ? 'Collapse Panel' : 'Expand Panel'}
          >
            {open ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Drawer Content */}
      {open && (
        <div className="flex-1 overflow-hidden">
          {/* 1. PAPER TRADING */}
          {activeTab === 'paper' && (
            <div className="ui-paper h-full flex flex-col sm:flex-row overflow-hidden">
              {/* Order Ticket */}
              <form
                onSubmit={handleOrderSubmit}
                className="ui-ticket w-full sm:w-72 p-2.5 border-b sm:border-b-0 sm:border-r border-line flex flex-col gap-1.5 overflow-y-auto shrink-0"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-ink">
                    {activeSlot.displayName}
                  </span>
                  <span className="text-[11px] font-mono-tabular text-ink-2">
                    {currentQuote
                      ? `${formatPrice(currentQuote.bid, activeSlot.precision)} / ${formatPrice(
                          currentQuote.ask,
                          activeSlot.precision
                        )}`
                      : currentMarketPrice > 0
                      ? formatPrice(currentMarketPrice, activeSlot.precision)
                      : '—'}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-1 p-0.5 rounded-xl bg-fill">
                  <button
                    type="button"
                    onClick={() => setOrderSide('buy')}
                    className={`py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                      orderSide === 'buy'
                        ? 'bg-[#089981] text-white'
                        : 'text-ink-2'
                    }`}
                  >
                    Buy / Long
                  </button>
                  <button
                    type="button"
                    onClick={() => setOrderSide('sell')}
                    className={`py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                      orderSide === 'sell'
                        ? 'bg-[#F23645] text-white'
                        : 'text-ink-2'
                    }`}
                  >
                    Sell / Short
                  </button>
                </div>

                <div className="grid grid-cols-4 gap-1 text-[10.5px]">
                  {(['market', 'limit', 'stop', 'stop_limit'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => {
                        setOrderType(t);
                        if (t !== 'market' && !limitStr && currentMarketPrice > 0) {
                          setLimitStr(String(currentMarketPrice));
                        }
                        if (t === 'stop_limit' && !stopTriggerStr && currentMarketPrice > 0) {
                          setStopTriggerStr(String(currentMarketPrice));
                        }
                      }}
                      className={`py-1 rounded-lg border text-center ${
                        orderType === t
                          ? 'border-accent text-accent bg-accent/10 font-medium'
                          : 'border-line text-ink-2'
                      }`}
                    >
                      {t === 'stop_limit' ? 'Stop-Lim' : t.charAt(0).toUpperCase() + t.slice(1)}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="text-[10px] text-ink-2">
                    Quantity
                    <input
                      type="number"
                      step="any"
                      min="0.0001"
                      value={qtyStr}
                      onChange={(e) => setQtyStr(e.target.value)}
                      className="mt-0.5 w-full px-2 py-1 text-xs font-mono-tabular rounded-lg border border-transparent bg-fill text-ink"
                    />
                  </label>
                  <label className="text-[10px] text-ink-2">
                    Leverage
                    <select
                      value={leverage}
                      onChange={(e) => setLeverage(Number(e.target.value))}
                      className="mt-0.5 w-full px-2 py-1 text-xs font-mono-tabular rounded-lg border border-transparent bg-fill text-ink"
                    >
                      {[1, 2, 5, 10, 20, 50].map((lv) => (
                        <option key={lv} value={lv}>
                          {lv}x
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                {orderType === 'stop_limit' && (
                  <label className="text-[10px] text-ink-2">
                    Stop Trigger Price
                    <input
                      type="number"
                      step="any"
                      value={stopTriggerStr}
                      onChange={(e) => setStopTriggerStr(e.target.value)}
                      className="mt-0.5 w-full px-2 py-1 text-xs font-mono-tabular rounded-lg border border-transparent bg-fill text-ink"
                    />
                  </label>
                )}

                {orderType !== 'market' && (
                  <label className="text-[10px] text-ink-2">
                    {orderType === 'stop' ? 'Stop Trigger Price' : 'Limit Price'}
                    <input
                      type="number"
                      step="any"
                      value={limitStr}
                      onChange={(e) => setLimitStr(e.target.value)}
                      className="mt-0.5 w-full px-2 py-1 text-xs font-mono-tabular rounded-lg border border-transparent bg-fill text-ink"
                    />
                  </label>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <label className="text-[10px] text-ink-2">
                    Take Profit (OCO)
                    <input
                      type="number"
                      step="any"
                      placeholder="Optional"
                      value={tpStr}
                      onChange={(e) => setTpStr(e.target.value)}
                      className="mt-0.5 w-full px-2 py-1 text-xs font-mono-tabular rounded-lg border border-transparent bg-fill text-ink"
                    />
                  </label>
                  <label className="text-[10px] text-ink-2">
                    Stop Loss (OCO)
                    <input
                      type="number"
                      step="any"
                      placeholder="Optional"
                      value={slStr}
                      onChange={(e) => setSlStr(e.target.value)}
                      className="mt-0.5 w-full px-2 py-1 text-xs font-mono-tabular rounded-lg border border-transparent bg-fill text-ink"
                    />
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={currentMarketPrice <= 0}
                  className={`mt-1 py-2 shrink-0 rounded-xl text-xs font-semibold text-white transition-colors ${
                    orderSide === 'buy'
                      ? 'bg-[#089981] hover:bg-[#078470]'
                      : 'bg-[#F23645] hover:bg-[#DC2636]'
                  } disabled:opacity-40`}
                >
                  {orderSide === 'buy' ? 'Place Buy Order' : 'Place Sell Order'}
                </button>
              </form>

              {/* Positions / Orders / History / Equity */}
              <div className="ui-positions flex-1 flex flex-col overflow-hidden">
                <div className="h-9 flex items-center justify-between px-3 border-b border-line shrink-0 overflow-x-auto no-scrollbar gap-2">
                  <div className="flex items-center gap-3 text-xs shrink-0">
                    {[
                      { id: 'positions' as const, label: `Positions (${activeAccount.positions.length})` },
                      {
                        id: 'orders' as const,
                        label: `Orders (${activeAccount.orders.filter((o) => o.status === 'pending').length})`,
                      },
                      { id: 'history' as const, label: `History (${activeAccount.history.length})` },
                      { id: 'equity' as const, label: 'Equity Curve' },
                    ].map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => setPaperSubTab(st.id)}
                        className={`py-1 font-medium transition-colors whitespace-nowrap ${
                          paperSubTab === st.id
                            ? 'text-accent border-b-2 border-accent'
                            : 'text-ink-2 hover:text-ink'
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-3 text-[11px] font-mono-tabular shrink-0">
                    <span className="text-ink-2">
                      Cash{' '}
                      <span className="text-ink">
                        {formatCurrency(activeAccount.balance)}
                      </span>
                    </span>
                    <span className="text-ink-2">
                      Realized{' '}
                      <span className={totalRealized >= 0 ? 'text-[#089981]' : 'text-[#F23645]'}>
                        {formatCurrency(totalRealized)}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowPaperCfg((v) => !v)}
                      title="Account Balance, Fee & Slippage Settings"
                      className="p-1 text-slate-500 hover:text-accent"
                    >
                      <Settings2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {showPaperCfg && (
                  <div className="px-3 py-2 border-b border-line bg-fill flex flex-wrap items-center gap-3 text-xs">
                    <label className="flex items-center gap-1 text-slate-500">
                      Balance $
                      <input
                        type="number"
                        value={startBalInput}
                        onChange={(e) => setStartBalInput(e.target.value)}
                        className="w-20 px-1.5 py-0.5 rounded border border-line bg-surface font-mono-tabular text-ink"
                      />
                    </label>
                    <label className="flex items-center gap-1 text-slate-500">
                      Fee %
                      <input
                        type="number"
                        step="0.01"
                        value={feePctInput}
                        onChange={(e) => setFeePctInput(e.target.value)}
                        className="w-16 px-1.5 py-0.5 rounded border border-line bg-surface font-mono-tabular text-ink"
                      />
                    </label>
                    <label className="flex items-center gap-1 text-slate-500">
                      Slip %
                      <input
                        type="number"
                        step="0.01"
                        value={slipPctInput}
                        onChange={(e) => setSlipPctInput(e.target.value)}
                        className="w-16 px-1.5 py-0.5 rounded border border-line bg-surface font-mono-tabular text-ink"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        onUpdatePaperSettings(
                          Math.max(0, (parseFloat(feePctInput) || 0) / 100),
                          Math.max(0, (parseFloat(slipPctInput) || 0) / 100)
                        );
                        setShowPaperCfg(false);
                      }}
                      className="px-2 py-0.5 rounded bg-accent text-white font-semibold"
                    >
                      Save Fees
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onResetPaperAccount(
                          Math.max(100, parseFloat(startBalInput) || 100000),
                          Math.max(0, (parseFloat(feePctInput) || 0) / 100),
                          Math.max(0, (parseFloat(slipPctInput) || 0) / 100)
                        );
                        setShowPaperCfg(false);
                      }}
                      className="flex items-center gap-1 px-2 py-0.5 rounded border border-[#F23645]/40 text-[#F23645]"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Reset Account
                    </button>
                  </div>
                )}

                <div className="flex-1 overflow-auto">
                  {paperSubTab === 'positions' && (
                    <table className="w-full text-xs text-left">
                      <thead className="sticky top-0 bg-fill text-[10px] text-ink-2">
                        <tr>
                          <th className="px-3 py-1.5">Symbol</th>
                          <th className="px-3 py-1.5">Side</th>
                          <th className="px-3 py-1.5 text-right">Qty</th>
                          <th className="px-3 py-1.5 text-right">Entry</th>
                          <th className="px-3 py-1.5 text-right">Mark</th>
                          <th className="px-3 py-1.5 text-right">TP / SL</th>
                          <th className="px-3 py-1.5 text-right">Unrealized P&L</th>
                          <th className="px-3 py-1.5 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line font-mono-tabular">
                        {activeAccount.positions.length === 0 ? (
                          <tr>
                            <td colSpan={8} className="px-3 py-8 text-center text-ink-3 font-sans">
                              No open {replayActive ? 'replay ' : ''}paper positions.
                            </td>
                          </tr>
                        ) : (
                          activeAccount.positions.map((pos) => {
                            const mark = resolveMark(pos);
                            const pnl =
                              (pos.side === 'long' ? mark - pos.entryPrice : pos.entryPrice - mark) *
                              pos.qty;
                            const pct =
                              pos.entryPrice > 0
                                ? ((pos.side === 'long'
                                    ? mark - pos.entryPrice
                                    : pos.entryPrice - mark) /
                                    pos.entryPrice) *
                                  100 *
                                  pos.leverage
                                : 0;
                            return (
                              <tr key={pos.id} className="hover:bg-fill">
                                <td className="px-3 py-1.5 font-sans font-semibold text-ink">
                                  {pos.displayName}
                                </td>
                                <td
                                  className={`px-3 py-1.5 font-semibold uppercase ${
                                    pos.side === 'long' ? 'text-[#089981]' : 'text-[#F23645]'
                                  }`}
                                >
                                  {pos.side} {pos.leverage}x
                                </td>
                                <td className="px-3 py-1.5 text-right">{pos.qty}</td>
                                <td className="px-3 py-1.5 text-right">
                                  {formatPrice(pos.entryPrice, 4)}
                                </td>
                                <td className="px-3 py-1.5 text-right">{formatPrice(mark, 4)}</td>
                                <td className="px-3 py-1.5 text-right text-[11px] text-slate-500">
                                  {pos.takeProfit ? formatPrice(pos.takeProfit, 2) : '—'} /{' '}
                                  {pos.stopLoss ? formatPrice(pos.stopLoss, 2) : '—'}
                                </td>
                                <td
                                  className={`px-3 py-1.5 text-right font-semibold ${
                                    pnl >= 0 ? 'text-[#089981]' : 'text-[#F23645]'
                                  }`}
                                >
                                  {pnl >= 0 ? '+' : ''}
                                  {formatCurrency(pnl)} ({formatSignedPercent(pct)})
                                </td>
                                <td className="px-3 py-1.5 text-right font-sans">
                                  <button
                                    type="button"
                                    onClick={() => onClosePosition(pos.id)}
                                    className="px-2 py-0.5 rounded border border-line hover:bg-[#F23645] hover:text-white hover:border-[#F23645] text-[11px] transition-colors"
                                  >
                                    Close
                                  </button>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  )}

                  {paperSubTab === 'orders' && (
                    <table className="w-full text-xs text-left">
                      <thead className="sticky top-0 bg-fill text-[10px] text-ink-2">
                        <tr>
                          <th className="px-3 py-1.5">Symbol</th>
                          <th className="px-3 py-1.5">Type</th>
                          <th className="px-3 py-1.5">Side</th>
                          <th className="px-3 py-1.5 text-right">Qty</th>
                          <th className="px-3 py-1.5 text-right">Trigger / Limit</th>
                          <th className="px-3 py-1.5 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line font-mono-tabular">
                        {activeAccount.orders.filter((o) => o.status === 'pending').length === 0 ? (
                          <tr>
                            <td colSpan={6} className="px-3 py-8 text-center text-ink-3 font-sans">
                              No pending orders.
                            </td>
                          </tr>
                        ) : (
                          activeAccount.orders
                            .filter((o) => o.status === 'pending')
                            .map((ord) => (
                              <tr key={ord.id}>
                                <td className="px-3 py-1.5 font-sans font-semibold">
                                  {ord.displayName}
                                </td>
                                <td className="px-3 py-1.5 uppercase">{ord.type}</td>
                                <td
                                  className={`px-3 py-1.5 uppercase ${
                                    ord.side === 'buy' ? 'text-[#089981]' : 'text-[#F23645]'
                                  }`}
                                >
                                  {ord.side}
                                </td>
                                <td className="px-3 py-1.5 text-right">{ord.qty}</td>
                                <td className="px-3 py-1.5 text-right">
                                  {ord.stopPrice ? `${formatPrice(ord.stopPrice, 2)} → ` : ''}
                                  {formatPrice(ord.limitPrice || 0, 4)}
                                </td>
                                <td className="px-3 py-1.5 text-right font-sans">
                                  <button
                                    type="button"
                                    onClick={() => onCancelOrder(ord.id)}
                                    className="text-[#F23645] hover:underline text-[11px]"
                                  >
                                    Cancel
                                  </button>
                                </td>
                              </tr>
                            ))
                        )}
                      </tbody>
                    </table>
                  )}

                  {paperSubTab === 'history' && (
                    <table className="w-full text-xs text-left">
                      <thead className="sticky top-0 bg-fill text-[10px] text-ink-2">
                        <tr>
                          <th className="px-3 py-1.5">Symbol</th>
                          <th className="px-3 py-1.5">Side</th>
                          <th className="px-3 py-1.5 text-right">Qty</th>
                          <th className="px-3 py-1.5 text-right">Entry</th>
                          <th className="px-3 py-1.5 text-right">Exit</th>
                          <th className="px-3 py-1.5 text-right">Fees</th>
                          <th className="px-3 py-1.5 text-right">Net P&L</th>
                          <th className="px-3 py-1.5 text-right">Closed</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line font-mono-tabular">
                        {activeAccount.history.length === 0 ? (
                          <tr>
                            <td colSpan={8} className="px-3 py-8 text-center text-ink-3 font-sans">
                              Closed trades will appear here.
                            </td>
                          </tr>
                        ) : (
                          activeAccount.history.map((h) => (
                            <tr key={h.id}>
                              <td className="px-3 py-1.5 font-sans font-semibold">{h.displayName}</td>
                              <td
                                className={
                                  h.side === 'long'
                                    ? 'px-3 py-1.5 text-[#089981]'
                                    : 'px-3 py-1.5 text-[#F23645]'
                                }
                              >
                                {h.side.toUpperCase()}
                              </td>
                              <td className="px-3 py-1.5 text-right">{h.qty}</td>
                              <td className="px-3 py-1.5 text-right">{formatPrice(h.entryPrice, 4)}</td>
                              <td className="px-3 py-1.5 text-right">{formatPrice(h.exitPrice, 4)}</td>
                              <td className="px-3 py-1.5 text-right text-ink-3">
                                {formatCurrency(h.feePaid || 0)}
                              </td>
                              <td
                                className={`px-3 py-1.5 text-right font-semibold ${
                                  h.realizedPnl >= 0 ? 'text-[#089981]' : 'text-[#F23645]'
                                }`}
                              >
                                {h.realizedPnl >= 0 ? '+' : ''}
                                {formatCurrency(h.realizedPnl)}
                              </td>
                              <td className="px-3 py-1.5 text-right text-slate-500 text-[11px]">
                                {formatFullTimestamp(h.closedAt, timezone)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  )}

                  {paperSubTab === 'equity' && (
                    <div className="h-full p-3 flex flex-col">
                      <div className="text-[11px] text-ink-2 mb-2">
                        Paper Account Equity Curve ({activeAccount.equityHistory.length} snapshots)
                      </div>
                      <div className="flex-1 rounded border border-line bg-fill p-2">
                        <svg viewBox="0 0 600 100" preserveAspectRatio="none" className="w-full h-full">
                          {(() => {
                            const pts = activeAccount.equityHistory;
                            if (pts.length < 2) return null;
                            const minE = Math.min(...pts.map((p) => p.equity));
                            const maxE = Math.max(...pts.map((p) => p.equity));
                            const span = maxE - minE || 1;
                            const d = pts
                              .map((p, idx) => {
                                const x = (idx / (pts.length - 1)) * 600;
                                const y = 92 - ((p.equity - minE) / span) * 84;
                                return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
                              })
                              .join(' ');
                            const col =
                              totalEquity >= activeAccount.initialBalance ? '#089981' : '#F23645';
                            return <path d={d} fill="none" stroke={col} strokeWidth="2.2" />;
                          })()}
                        </svg>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 2. PINE SCRIPT EDITOR & STRATEGY TESTER */}
          {activeTab === 'script' && (
            <div className="h-full flex flex-col overflow-hidden">
              <div className="h-9 flex items-center justify-between px-3 border-b border-line shrink-0 overflow-x-auto no-scrollbar gap-2">
                <div className="flex items-center gap-2 shrink-0">
                  {renamingScript && selectedScript ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (renameDraft.trim()) {
                          onSaveScript({
                            ...selectedScript,
                            name: renameDraft.trim(),
                            code: codeDraft,
                            updatedAt: Date.now(),
                          });
                        }
                        setRenamingScript(false);
                      }}
                      className="flex items-center gap-1"
                    >
                      <input
                        autoFocus
                        type="text"
                        value={renameDraft}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        className="px-2 py-0.5 text-xs rounded border border-accent bg-fill"
                      />
                      <button type="submit" className="px-2 py-0.5 text-xs rounded bg-accent text-white">
                        Save
                      </button>
                    </form>
                  ) : (
                    <div className="relative flex items-center gap-1">
                      <select
                        value={selectedScript?.id || ''}
                        onChange={(e) => setSelectedScriptId(e.target.value)}
                        className="px-2 py-1 text-xs font-medium rounded border border-line bg-fill text-ink"
                      >
                        {customScripts.map((sc) => (
                          <option key={sc.id} value={sc.id}>
                            {sc.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => setScriptMenuOpen((v) => !v)}
                        className="px-1.5 py-1 text-xs rounded border border-line text-slate-500 hover:text-ink"
                        title="Script actions"
                      >
                        ▾
                      </button>
                      {scriptMenuOpen && selectedScript && (
                        <div className="absolute left-0 top-8 z-30 w-40 rounded-lg border border-line bg-elevated shadow-xl py-1 text-xs">
                          <button
                            type="button"
                            onClick={() => {
                              onSaveScript({ ...selectedScript, code: codeDraft, updatedAt: Date.now() });
                              setPineLogs((p) => [...p.slice(-19), `[SAVED] ${selectedScript.name}`]);
                              setScriptMenuOpen(false);
                            }}
                            className="w-full text-left px-3 py-1.5 hover:bg-fill"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRenameDraft(selectedScript.name);
                              setRenamingScript(true);
                              setScriptMenuOpen(false);
                            }}
                            className="w-full text-left px-3 py-1.5 hover:bg-fill"
                          >
                            Rename
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onCreateScript();
                              setScriptMenuOpen(false);
                            }}
                            className="w-full text-left px-3 py-1.5 hover:bg-fill"
                          >
                            Create new
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={onCreateScript}
                    className="flex items-center gap-1 px-2 py-1 text-xs rounded border border-line hover:bg-fill"
                  >
                    <Plus className="w-3 h-3" />
                    New
                  </button>

                  <div className="w-px h-4 bg-fill mx-1" />

                  {(['editor', 'report', 'trades', 'props'] as const).map((sv) => (
                    <button
                      key={sv}
                      type="button"
                      onClick={() => setScriptSubView(sv)}
                      className={`px-2 py-1 text-xs rounded whitespace-nowrap ${
                        scriptSubView === sv
                          ? 'bg-accent/15 text-accent font-semibold'
                          : 'text-ink-2'
                      }`}
                    >
                      {sv === 'editor'
                        ? 'Code Editor'
                        : sv === 'report'
                        ? 'Performance Summary'
                        : sv === 'trades'
                        ? 'List of Trades'
                        : 'Properties'}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setPineConsoleOpen((v) => !v)}
                    title="Toggle Pine Console"
                    className={`flex items-center gap-1 px-2 py-1 text-xs rounded border ${
                      pineConsoleOpen
                        ? 'border-accent bg-accent/15 text-accent'
                        : 'border-line text-ink-2'
                    }`}
                  >
                    <Terminal className="w-3 h-3" />
                    <span className="hidden sm:inline">Console</span>
                  </button>
                  {selectedScript && (
                    <button
                      type="button"
                      onClick={() => {
                        onSaveScript({ ...selectedScript, code: codeDraft, updatedAt: Date.now() });
                        onToggleScriptOnSlot(selectedScript.id, activeSlot.id);
                        setPineLogs((p) => [
                          ...p.slice(-19),
                          `[${isScriptEnabledOnActive ? 'REMOVED' : 'APPLIED'}] "${selectedScript.name}" on ${activeSlot.symbol}`,
                        ]);
                      }}
                      className={`px-2.5 py-1 text-xs font-medium rounded border transition-colors ${
                        isScriptEnabledOnActive
                          ? 'border-[#089981] bg-[#089981]/15 text-[#089981]'
                          : 'border-line text-ink hover:border-accent'
                      }`}
                    >
                      {isScriptEnabledOnActive ? 'Active on Chart' : 'Add to Chart'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleRunBacktest}
                    disabled={backtesting}
                    className="flex items-center gap-1 px-3 py-1 text-xs font-semibold rounded bg-accent text-white hover:bg-accent-strong disabled:opacity-40"
                  >
                    <Play className="w-3 h-3" />
                    {backtesting ? 'Sandboxed...' : 'Run Backtest'}
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-auto p-2.5 flex flex-col gap-2">
                {scriptSubView === 'editor' && (
                  <div className="flex-1 flex flex-col gap-1.5 min-h-0">
                    {backtestResult?.error && (
                      <div className="px-2.5 py-1 rounded bg-[#F23645]/15 text-[#F23645] text-xs font-mono-tabular">
                        Script Error: {backtestResult.error}
                      </div>
                    )}
                    <div className="flex-1 flex rounded border border-line bg-fill overflow-hidden min-h-0">
                      <div
                        aria-hidden="true"
                        className="w-10 py-2.5 px-1.5 text-right font-mono-tabular text-xs leading-relaxed text-ink-2 bg-surface border-r border-line select-none overflow-hidden"
                      >
                        {codeDraft.split('\n').map((_, idx) => (
                          <div key={idx}>{idx + 1}</div>
                        ))}
                      </div>
                      <textarea
                        value={codeDraft}
                        onChange={(e) => setCodeDraft(e.target.value)}
                        spellCheck={false}
                        className="flex-1 w-full p-2.5 bg-transparent text-ink font-mono-tabular text-xs leading-relaxed resize-none focus:outline-none overflow-y-auto"
                      />
                    </div>
                  </div>
                )}

                {pineConsoleOpen && (
                  <div className="h-20 shrink-0 rounded border border-line bg-slate-950 text-slate-300 font-mono-tabular text-[11px] p-2 overflow-y-auto">
                    {pineLogs.map((ln, idx) => (
                      <div key={idx} className={ln.startsWith('[ERROR]') ? 'text-[#F23645]' : ln.startsWith('[OK]') ? 'text-[#089981]' : ''}>
                        {ln}
                      </div>
                    ))}
                  </div>
                )}

                {scriptSubView === 'props' && (
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                    <label className="text-ink-2">
                      Initial Capital ($)
                      <input
                        type="number"
                        value={strategySettings.initialCapital}
                        onChange={(e) =>
                          onUpdateStrategySettings({
                            ...strategySettings,
                            initialCapital: Math.max(100, Number(e.target.value) || 10000),
                          })
                        }
                        className="mt-1 w-full px-2 py-1.5 rounded border border-line bg-fill text-ink font-mono-tabular"
                      />
                    </label>
                    <label className="text-ink-2">
                      Order Size Mode
                      <select
                        value={strategySettings.orderSizeType}
                        onChange={(e) =>
                          onUpdateStrategySettings({
                            ...strategySettings,
                            orderSizeType: e.target.value as StrategyTesterSettings['orderSizeType'],
                          })
                        }
                        className="mt-1 w-full px-2 py-1.5 rounded border border-line bg-fill text-ink"
                      >
                        <option value="percent_equity">% of Equity</option>
                        <option value="cash">Fixed Cash ($)</option>
                        <option value="qty">Fixed Contracts / Qty</option>
                      </select>
                    </label>
                    <label className="text-ink-2">
                      Order Size Value
                      <input
                        type="number"
                        step="any"
                        value={strategySettings.orderSizeValue}
                        onChange={(e) =>
                          onUpdateStrategySettings({
                            ...strategySettings,
                            orderSizeValue: Math.max(0.001, Number(e.target.value) || 10),
                          })
                        }
                        className="mt-1 w-full px-2 py-1.5 rounded border border-line bg-fill text-ink font-mono-tabular"
                      />
                    </label>
                    <label className="text-ink-2">
                      Commission ({strategySettings.commissionType === 'percent' ? '%' : '$'})
                      <input
                        type="number"
                        step="0.01"
                        value={strategySettings.commissionValue}
                        onChange={(e) =>
                          onUpdateStrategySettings({
                            ...strategySettings,
                            commissionValue: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        className="mt-1 w-full px-2 py-1.5 rounded border border-line bg-fill text-ink font-mono-tabular"
                      />
                    </label>
                    <label className="text-ink-2">
                      Slippage (Ticks)
                      <input
                        type="number"
                        min={0}
                        value={strategySettings.slippageTicks}
                        onChange={(e) =>
                          onUpdateStrategySettings({
                            ...strategySettings,
                            slippageTicks: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        className="mt-1 w-full px-2 py-1.5 rounded border border-line bg-fill text-ink font-mono-tabular"
                      />
                    </label>
                    <label className="text-ink-2">
                      Leverage
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={strategySettings.leverage}
                        onChange={(e) =>
                          onUpdateStrategySettings({
                            ...strategySettings,
                            leverage: Math.max(1, Number(e.target.value) || 1),
                          })
                        }
                        className="mt-1 w-full px-2 py-1.5 rounded border border-line bg-fill text-ink font-mono-tabular"
                      />
                    </label>
                    <label className="flex items-center gap-2 pt-5 text-ink col-span-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={strategySettings.decideOnBarClose}
                        onChange={(e) =>
                          onUpdateStrategySettings({
                            ...strategySettings,
                            decideOnBarClose: e.target.checked,
                          })
                        }
                        className="accent-accent"
                      />
                      Recalculate on Bar Close only (no intra-bar repaint)
                    </label>
                  </div>
                )}

                {scriptSubView === 'report' && (
                  <div className="h-full flex flex-col gap-2.5">
                    {!backtestResult?.strategy ? (
                      <div className="py-10 text-center text-xs text-ink-2">
                        Click &ldquo;Run Backtest&rdquo; to execute in the sandboxed Web Worker across 1,000 live historical bars on {activeSlot.displayName}.
                      </div>
                    ) : (
                      <>
                        <div className="grid grid-cols-2 md:grid-cols-5 lg:grid-cols-9 gap-2">
                          {[
                            {
                              label: 'Net Profit',
                              val: formatCurrency(backtestResult.strategy.netProfit),
                              sub: formatSignedPercent(backtestResult.strategy.netProfitPercent),
                              pos: backtestResult.strategy.netProfit >= 0,
                            },
                            {
                              label: 'Trades',
                              val: String(backtestResult.strategy.totalTrades),
                              sub: `${backtestResult.strategy.winningTrades}W / ${backtestResult.strategy.losingTrades}L`,
                            },
                            {
                              label: 'Win Rate',
                              val: `${backtestResult.strategy.winRate.toFixed(1)}%`,
                              sub: 'Closed',
                              pos: backtestResult.strategy.winRate >= 50,
                            },
                            {
                              label: 'Profit Factor',
                              val: backtestResult.strategy.profitFactor.toFixed(2),
                              sub: 'Gross P / L',
                              pos: backtestResult.strategy.profitFactor >= 1,
                            },
                            {
                              label: 'Max Drawdown',
                              val: formatCurrency(backtestResult.strategy.maxDrawdown),
                              sub: `${backtestResult.strategy.maxDrawdownPercent.toFixed(2)}%`,
                              pos: false,
                            },
                            {
                              label: 'Sharpe Ratio',
                              val: backtestResult.strategy.sharpeRatio.toFixed(2),
                              sub: 'Annualized',
                              pos: backtestResult.strategy.sharpeRatio >= 1,
                            },
                            {
                              label: 'Avg Trade',
                              val: formatCurrency(backtestResult.strategy.avgTrade),
                              sub: formatSignedPercent(backtestResult.strategy.avgTradePercent),
                              pos: backtestResult.strategy.avgTrade >= 0,
                            },
                            {
                              label: 'Buy & Hold',
                              val: formatSignedPercent(backtestResult.strategy.buyHoldReturnPercent),
                              sub: 'Benchmark',
                              pos: backtestResult.strategy.buyHoldReturnPercent >= 0,
                            },
                            {
                              label: 'Commissions',
                              val: formatCurrency(backtestResult.strategy.commissionsPaid),
                              sub: 'Paid',
                            },
                          ].map((kpi) => (
                            <div
                              key={kpi.label}
                              className="p-2 rounded border border-line bg-fill"
                            >
                              <div className="text-[10px] text-ink-2 truncate">
                                {kpi.label}
                              </div>
                              <div
                                className={`text-xs font-semibold font-mono-tabular mt-0.5 truncate ${
                                  kpi.pos === undefined
                                    ? 'text-ink'
                                    : kpi.pos
                                    ? 'text-[#089981]'
                                    : 'text-[#F23645]'
                                }`}
                              >
                                {kpi.val}
                              </div>
                              <div className="text-[9.5px] font-mono-tabular text-ink-3 truncate">
                                {kpi.sub}
                              </div>
                            </div>
                          ))}
                        </div>

                        <div className="flex-1 min-h-[76px] rounded border border-line bg-fill p-2 flex flex-col">
                          <div className="text-[10px] text-ink-2 mb-1">
                            Equity Curve ({formatCurrency(strategySettings.initialCapital)} Initial Capital)
                          </div>
                          <svg viewBox="0 0 600 80" preserveAspectRatio="none" className="w-full flex-1">
                            {(() => {
                              const pts = backtestResult.strategy!.equityCurve;
                              if (pts.length < 2) return null;
                              const minE = Math.min(...pts.map((p) => p.equity));
                              const maxE = Math.max(...pts.map((p) => p.equity));
                              const span = maxE - minE || 1;
                              const d = pts
                                .map((p, idx) => {
                                  const x = (idx / (pts.length - 1)) * 600;
                                  const y = 76 - ((p.equity - minE) / span) * 70;
                                  return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
                                })
                                .join(' ');
                              const col =
                                backtestResult.strategy!.netProfit >= 0 ? '#089981' : '#F23645';
                              return <path d={d} fill="none" stroke={col} strokeWidth="2" />;
                            })()}
                          </svg>
                        </div>
                      </>
                    )}
                  </div>
                )}

                {scriptSubView === 'trades' && (
                  <table className="w-full text-xs text-left">
                    <thead className="sticky top-0 bg-fill text-[10px] text-ink-2">
                      <tr>
                        <th className="px-3 py-1.5">#</th>
                        <th className="px-3 py-1.5">Side</th>
                        <th className="px-3 py-1.5">Signal</th>
                        <th className="px-3 py-1.5 text-right">Entry Price</th>
                        <th className="px-3 py-1.5 text-right">Exit Price</th>
                        <th className="px-3 py-1.5 text-right">Comm.</th>
                        <th className="px-3 py-1.5 text-right">Net P&L</th>
                        <th className="px-3 py-1.5 text-right">Return %</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line font-mono-tabular">
                      {!backtestResult?.strategy?.trades.length ? (
                        <tr>
                          <td colSpan={8} className="px-3 py-8 text-center text-ink-3 font-sans">
                            No backtest trades generated yet.
                          </td>
                        </tr>
                      ) : (
                        backtestResult.strategy.trades.map((tr, idx) => (
                          <tr key={tr.id}>
                            <td className="px-3 py-1.5">{idx + 1}</td>
                            <td
                              className={
                                tr.side === 'long'
                                  ? 'px-3 py-1.5 text-[#089981]'
                                  : 'px-3 py-1.5 text-[#F23645]'
                              }
                            >
                              {tr.side.toUpperCase()}
                            </td>
                            <td className="px-3 py-1.5 font-sans text-ink">
                              {tr.entryComment || 'Signal'}
                            </td>
                            <td className="px-3 py-1.5 text-right">
                              {formatPrice(tr.entryPrice, activeSlot.precision)}
                            </td>
                            <td className="px-3 py-1.5 text-right">
                              {formatPrice(tr.exitPrice, activeSlot.precision)}
                            </td>
                            <td className="px-3 py-1.5 text-right text-ink-3">
                              {formatCurrency(tr.commission || 0)}
                            </td>
                            <td
                              className={`px-3 py-1.5 text-right font-semibold ${
                                tr.pnl >= 0 ? 'text-[#089981]' : 'text-[#F23645]'
                              }`}
                            >
                              {tr.pnl >= 0 ? '+' : ''}
                              {formatCurrency(tr.pnl)}
                            </td>
                            <td
                              className={`px-3 py-1.5 text-right ${
                                tr.pnlPercent >= 0 ? 'text-[#089981]' : 'text-[#F23645]'
                              }`}
                            >
                              {formatSignedPercent(tr.pnlPercent)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}

          {/* 3. MARKET SCREENER */}
          {activeTab === 'screener' && (
            <div className="h-full flex flex-col overflow-hidden">
              <div className="ui-filters px-3 py-1.5 border-b border-line flex flex-wrap items-center justify-between gap-2 shrink-0 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-ink-3 absolute left-2 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={screenerSearch}
                      onChange={(e) => setScreenerSearch(e.target.value)}
                      placeholder="Filter symbol..."
                      className="pl-7 pr-2 py-1 text-xs w-36 rounded border border-line bg-fill text-ink focus:outline-none"
                    />
                  </div>
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'binance', label: 'Binance' },
                      { id: 'deriv_syn', label: 'Synthetics' },
                      { id: 'deriv_fx', label: 'Forex/Gold' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setScreenerMarket(m.id)}
                      className={`px-2 py-1 text-xs rounded ${
                        screenerMarket === m.id
                          ? 'bg-accent/15 text-accent font-semibold'
                          : 'text-ink-2'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}

                  <select
                    value={quoteFilter}
                    onChange={(e) => setQuoteFilter(e.target.value)}
                    className="px-1.5 py-1 text-xs rounded border border-line bg-fill"
                  >
                    <option value="ALL">All Quotes</option>
                    <option value="USDT">USDT</option>
                    <option value="USDC">USDC</option>
                    <option value="BTC">BTC</option>
                    <option value="ETH">ETH</option>
                  </select>

                  <select
                    value={rsiFilter}
                    onChange={(e) => setRsiFilter(e.target.value as typeof rsiFilter)}
                    className="px-1.5 py-1 text-xs rounded border border-line bg-fill"
                  >
                    <option value="any">RSI(14): Any</option>
                    <option value="overbought">RSI &gt;= 70</option>
                    <option value="oversold">RSI &lt;= 35</option>
                  </select>

                  <select
                    value={maCrossFilter}
                    onChange={(e) => setMaCrossFilter(e.target.value as typeof maCrossFilter)}
                    className="px-1.5 py-1 text-xs rounded border border-line bg-fill"
                  >
                    <option value="any">MA(1h): Any</option>
                    <option value="above_sma20">Price &gt; SMA20</option>
                    <option value="below_sma20">Price &lt; SMA20</option>
                    <option value="golden_cross">SMA20 &gt; SMA50</option>
                  </select>

                  <select
                    value=""
                    onChange={(e) => {
                      const scr = savedScreens.find((s) => s.id === e.target.value);
                      if (!scr) return;
                      setQuoteFilter(scr.quoteAsset || 'ALL');
                      setMinChangeFilter(scr.minChangePct !== undefined ? String(scr.minChangePct) : '');
                      setMinVolFilter(scr.minVolume !== undefined ? String(scr.minVolume) : '');
                      setRsiFilter(scr.rsiFilter || 'any');
                      setMaCrossFilter(scr.maCross || 'any');
                    }}
                    className="px-1.5 py-1 text-xs rounded border border-line bg-fill"
                  >
                    <option value="">Saved Screens...</option>
                    {savedScreens.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={newScreenName}
                    onChange={(e) => setNewScreenName(e.target.value)}
                    placeholder="Save screen..."
                    className="w-24 px-1.5 py-1 text-xs rounded border border-line bg-fill"
                  />
                  <button
                    type="button"
                    disabled={!newScreenName.trim()}
                    onClick={() => {
                      onSaveScreen({
                        id: `scr_${Date.now()}`,
                        name: newScreenName.trim(),
                        quoteAsset: quoteFilter,
                        minChangePct: minChangeFilter ? parseFloat(minChangeFilter) : undefined,
                        minVolume: minVolFilter ? parseFloat(minVolFilter) : undefined,
                        rsiFilter,
                        maCross: maCrossFilter,
                        timeframe: '1h',
                      });
                      setNewScreenName('');
                    }}
                    className="p-1 rounded bg-accent text-white disabled:opacity-40"
                    title="Save Current Screen Filter"
                  >
                    <BookmarkPlus className="w-3.5 h-3.5" />
                  </button>
                  {savedScreens.length > 0 && (
                    <button
                      type="button"
                      title="Delete last saved screen"
                      onClick={() => onDeleteScreen(savedScreens[savedScreens.length - 1].id)}
                      className="p-1 text-ink-3 hover:text-[#F23645]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={loadMarketDirectory}
                    className="flex items-center gap-1 text-xs text-slate-500 hover:text-accent"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${screenerLoading ? 'animate-spin' : ''}`} />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-auto">
                <table className="w-full text-xs text-left">
                  <thead className="sticky top-0 bg-fill text-[10px] text-ink-2">
                    <tr>
                      <th className="px-3 py-1.5">Instrument</th>
                      <th className="px-3 py-1.5">Provider</th>
                      <th
                        onClick={() => {
                          setSortCol('lastPrice');
                          setSortAsc(sortCol === 'lastPrice' ? !sortAsc : false);
                        }}
                        className="px-3 py-1.5 text-right cursor-pointer"
                      >
                        Last Price
                      </th>
                      <th
                        onClick={() => {
                          setSortCol('changePercent24h');
                          setSortAsc(sortCol === 'changePercent24h' ? !sortAsc : false);
                        }}
                        className="px-3 py-1.5 text-right cursor-pointer"
                      >
                        24h Chg %
                      </th>
                      <th className="px-3 py-1.5 text-right">RSI(14) 1h</th>
                      <th
                        onClick={() => {
                          setSortCol('quoteVolume24h');
                          setSortAsc(sortCol === 'quoteVolume24h' ? !sortAsc : false);
                        }}
                        className="px-3 py-1.5 text-right cursor-pointer"
                      >
                        24h Volume
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line font-mono-tabular">
                    {filteredScreenerRows.map((r) => {
                      const tech = techCache[`${r.symbol}:1h`];
                      return (
                        <tr
                          key={`${r.provider}:${r.symbol}`}
                          onClick={() => onSelectSymbol(r)}
                          className="cursor-pointer hover:bg-fill"
                        >
                          <td className="px-3 py-1.5 font-sans">
                            <span className="font-semibold text-ink">
                              {r.displayName}
                            </span>{' '}
                            <span className="text-[11px] text-ink-3">{tvTicker(r.symbol)}</span>
                          </td>
                          <td className="px-3 py-1.5 font-sans text-ink-2 capitalize">
                            {r.provider} · {r.category}
                          </td>
                          <td className="px-3 py-1.5 text-right">
                            {r.lastPrice > 0 ? formatPrice(r.lastPrice, r.precision) : 'Live on Click'}
                          </td>
                          <td
                            className={`px-3 py-1.5 text-right font-semibold ${
                              r.changePercent24h > 0
                                ? 'text-[#089981]'
                                : r.changePercent24h < 0
                                ? 'text-[#F23645]'
                                : 'text-ink-3'
                            }`}
                          >
                            {r.lastPrice > 0 ? formatSignedPercent(r.changePercent24h) : '—'}
                          </td>
                          <td className="px-3 py-1.5 text-right text-slate-500">
                            {tech?.rsi14 !== null && tech?.rsi14 !== undefined
                              ? tech.rsi14.toFixed(1)
                              : '—'}
                          </td>
                          <td className="px-3 py-1.5 text-right text-ink">
                            {r.quoteVolume24h > 0 ? `$${formatCompactNumber(r.quoteVolume24h)}` : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 4. CRYPTO HEATMAP */}
          {activeTab === 'heatmap' && (
            <div className="h-full flex flex-col p-2.5 overflow-auto">
              <div className="flex items-center justify-between mb-2 shrink-0">
                <div className="text-xs text-ink-2 flex items-center gap-2">
                  <TrendingUp className="w-3.5 h-3.5 text-accent" />
                  <span>Top 32 Binance Spot Pairs · Sized by 24h Volume · Click tile to chart</span>
                </div>
                <button
                  type="button"
                  onClick={loadMarketDirectory}
                  className="text-xs text-accent hover:underline"
                >
                  Refresh Live Feed
                </button>
              </div>
              {heatmapCoins.length === 0 ? (
                <div className="flex-1 flex items-center justify-center text-xs text-slate-500">
                  Loading live 24h Binance market heatmap...
                </div>
              ) : (
                <div className="flex-1 flex flex-wrap gap-1 content-stretch">
                  {heatmapCoins.map((c) => {
                    const pct = c.changePercent24h;
                    const bgCol =
                      pct >= 5
                        ? 'bg-[#089981]'
                        : pct >= 1.5
                        ? 'bg-[#089981]/80'
                        : pct > 0
                        ? 'bg-[#089981]/55'
                        : pct <= -5
                        ? 'bg-[#F23645]'
                        : pct <= -1.5
                        ? 'bg-[#F23645]/80'
                        : pct < 0
                        ? 'bg-[#F23645]/55'
                        : 'bg-slate-600';
                    const weight = Math.max(
                      8,
                      Math.min(26, Math.sqrt(c.quoteVolume24h / 1_000_000) * 1.1)
                    );
                    return (
                      <button
                        key={c.symbol}
                        type="button"
                        onClick={() => onSelectSymbol(c)}
                        style={{
                          flexGrow: Math.round(weight),
                          flexBasis: `${Math.max(80, weight * 7)}px`,
                        }}
                        className={`${bgCol} text-white rounded p-2 flex flex-col items-center justify-center text-center hover:brightness-110 transition-all min-h-[56px]`}
                      >
                        <span className="font-display font-bold text-xs leading-tight">
                          {c.symbol.replace('USDT', '')}
                        </span>
                        <span className="font-mono-tabular text-[11px] font-medium leading-tight">
                          {formatSignedPercent(pct)}
                        </span>
                        <span className="font-mono-tabular text-[9.5px] opacity-80 leading-tight">
                          ${formatCompactNumber(c.quoteVolume24h)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
