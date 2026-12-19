import React, { useEffect, useMemo, useState } from 'react';
import { providerLabel, subscribeBrokerQuotes } from '../../services/brokerApi';
import { ProviderBadge } from '../ui/ProviderBadge';
import { ChangePill, PriceText } from '../ui/PriceText';
import {
  ArrowDown,
  ArrowUp,
  Bell,
  BookOpen,
  Edit3,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Flag,
  FolderPlus,
  Gauge,
  Layers,
  List,
  Lock,
  Plus,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { groupBySectionRuns, moveWatchlistItemBefore, watchKey } from '../../utils/watchlistOrder';
import type {
  AlertTriggerEntry,
  Bar,
  ChartSlotConfig,
  ChartTimezone,
  OrderBookSnapshot,
  PriceAlert,
  ProviderId,
  SymbolInfo,
  TickerSnapshot,
  WatchlistCollection,
  WatchlistFlag,
  WatchlistItem,
} from '../../types/trading';
import {
  fetchBinance24hTickers,
  subscribeBinanceDepth,
  subscribeBinanceMiniTickers,
} from '../../services/binanceApi';
import { subscribeBybitTickers } from '../../services/bybitApi';
import { fetchDerivDailyStats, subscribeDerivTicks } from '../../services/derivApi';
import {
  formatCompactNumber,
  formatFullTimestamp,
  formatPrice,
  formatSignedPercent,
} from '../../utils/format';
import { tvTicker } from '../../utils/symbolNames';

interface RightPanelProps {
  activeSlot: ChartSlotConfig;
  watchlist: WatchlistItem[];
  watchlists: WatchlistCollection[];
  activeWatchlistId: string;
  alerts: PriceAlert[];
  alertHistory: AlertTriggerEntry[];
  timezone: ChartTimezone;
  hoverBar: Bar | null;
  hoverIndVals: Record<string, { label: string; color: string; value: number | null }[]>;
  collapsed: boolean;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
  onToggleCollapse: () => void;
  onSelectSymbol: (item: Pick<SymbolInfo, 'provider' | 'symbol' | 'displayName' | 'precision'>) => void;
  onRemoveWatchlistItem: (provider: ProviderId, symbol: string) => void;
  /** Saves a new order for the active watchlist. */
  onReorderWatchlist?: (items: WatchlistItem[]) => void;
  onUpdateWatchlistItem: (
    provider: ProviderId,
    symbol: string,
    patch: Partial<WatchlistItem>
  ) => void;
  onSelectWatchlist: (id: string) => void;
  onCreateWatchlist: (name: string) => void;
  onOpenAddSymbol: () => void;
  onOpenAlertModal: (prefillPrice?: number, editing?: PriceAlert) => void;
  onToggleAlert: (id: string) => void;
  onDeleteAlert: (id: string) => void;
  onClearAlertHistory: () => void;
  onUpdateSlot: (patch: Partial<ChartSlotConfig>) => void;
  onPickOrderBookPrice: (price: number) => void;
  onOpenSymbolDetail?: (item: Pick<SymbolInfo, 'provider' | 'symbol' | 'displayName' | 'precision' | 'category'>) => void;
  requestedTab?: RightTab;
}

export type RightTab = 'watchlist' | 'datawindow' | 'orderbook' | 'alerts' | 'objects';

interface LiveQuote {
  price: number;
  changePct?: number;
  high24h?: number;
  low24h?: number;
  vol24h?: number;
  prevPrice?: number;
}

const FLAG_CYCLE: WatchlistFlag[] = [null, 'red', 'blue', 'green', 'amber', 'purple'];
const FLAG_COLOR_MAP: Record<Exclude<WatchlistFlag, null>, string> = {
  red: '#F23645',
  blue: '#2962FF',
  green: '#089981',
  amber: '#F59E0B',
  purple: '#A855F7',
};

export const RightPanel: React.FC<RightPanelProps> = ({
  activeSlot,
  watchlist,
  watchlists,
  activeWatchlistId,
  alerts,
  alertHistory,
  timezone,
  hoverBar,
  hoverIndVals,
  collapsed,
  mobileOpen,
  onCloseMobile,
  onToggleCollapse,
  onSelectSymbol,
  onRemoveWatchlistItem,
  onReorderWatchlist,
  onUpdateWatchlistItem,
  onSelectWatchlist,
  onCreateWatchlist,
  onOpenAddSymbol,
  onOpenAlertModal,
  onToggleAlert,
  onDeleteAlert,
  onClearAlertHistory,
  onUpdateSlot,
  onPickOrderBookPrice,
  onOpenSymbolDetail,
  requestedTab,
}) => {
  const [tab, setTab] = useState<RightTab>('watchlist');
  useEffect(() => {
    if (requestedTab) setTab(requestedTab);
  }, [requestedTab]);
  const [quotes, setQuotes] = useState<Record<string, LiveQuote>>({});
  const [depth, setDepth] = useState<OrderBookSnapshot | null>(null);
  const [sortBy, setSortBy] = useState<'none' | 'symbol' | 'last' | 'chg'>('none');
  const [sortAsc, setSortAsc] = useState(true);
  const [newListMode, setNewListMode] = useState(false);
  const [newListName, setNewListName] = useState('');
  const [activeTickerDetail, setActiveTickerDetail] = useState<TickerSnapshot | null>(null);
  const [alertSubTab, setAlertSubTab] = useState<'active' | 'log'>('active');

  // Prices are only streamed while the panel can be seen; a hidden panel must not re-render.
  const wideQuery = '(min-width: 600px)';
  const [isWide, setIsWide] = useState(() => window.matchMedia(wideQuery).matches);
  useEffect(() => {
    const query = window.matchMedia(wideQuery);
    const update = () => setIsWide(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  const panelVisible = Boolean(mobileOpen) || (isWide && !collapsed);

  // Stream live Binance miniTickers for watchlist
  useEffect(() => {
    if (!panelVisible) return;
    const unsub = subscribeBinanceMiniTickers((map) => {
      setQuotes((prev) => {
        const next = { ...prev };
        for (const item of watchlist) {
          if (item.provider !== 'binance') continue;
          const tk = map[item.symbol];
          if (tk) {
            const pct = tk.open > 0 ? ((tk.close - tk.open) / tk.open) * 100 : 0;
            next[`binance:${item.symbol}`] = {
              price: tk.close,
              changePct: pct,
              high24h: tk.high,
              low24h: tk.low,
              vol24h: tk.volume,
              prevPrice: prev[`binance:${item.symbol}`]?.price,
            };
          }
        }
        return next;
      });
    });
    return unsub;
  }, [watchlist, panelVisible]);

  // Stream live Binance TradFi (futures) miniTickers for watchlist
  useEffect(() => {
    if (!panelVisible || !watchlist.some((w) => w.provider === 'binancefx')) return;
    const unsub = subscribeBinanceMiniTickers((map) => {
      setQuotes((prev) => {
        const next = { ...prev };
        for (const item of watchlist) {
          if (item.provider !== 'binancefx') continue;
          const tk = map[item.symbol];
          if (!tk) continue;
          const key = `binancefx:${item.symbol}`;
          next[key] = {
            price: tk.close,
            changePct: tk.open > 0 ? ((tk.close - tk.open) / tk.open) * 100 : 0,
            high24h: tk.high,
            low24h: tk.low,
            vol24h: tk.volume,
            prevPrice: prev[key]?.price,
          };
        }
        return next;
      });
    }, 'futures');
    return unsub;
  }, [watchlist, panelVisible]);

  // Poll live Bybit + Bybit TradFi prices for watchlist
  useEffect(() => {
    if (!panelVisible) return;
    const items = watchlist.filter((w) => w.provider === 'bybit' || w.provider === 'bybittf');
    if (!items.length) return;
    const unsub = subscribeBybitTickers(items.map((w) => w.symbol), (map) => {
      setQuotes((prev) => {
        const next = { ...prev };
        for (const item of items) {
          const q = map[item.symbol];
          if (!q) continue;
          const key = `${item.provider}:${item.symbol}`;
          next[key] = {
            price: q.price,
            changePct: q.changePct,
            high24h: q.high24h,
            low24h: q.low24h,
            vol24h: q.vol24h,
            prevPrice: prev[key]?.price,
          };
        }
        return next;
      });
    });
    return unsub;
  }, [watchlist, panelVisible]);

  // Live prices for broker symbols (Capital.com, Pepperstone, IC Markets, FXCM): one server stream per broker.
  const brokerKey = watchlist.filter((w) => w.provider === 'capital' || w.provider === 'pepperstone' || w.provider === 'icmarkets' || w.provider === 'fxcm').map((w) => `${w.provider}:${w.symbol}`).sort().join('|');
  useEffect(() => {
    if (!panelVisible || !brokerKey) return;
    const unsub = subscribeBrokerQuotes(watchlist, (provider, symbol, q) => {
      setQuotes((prev) => {
        const key = `${provider}:${symbol}`;
        return { ...prev, [key]: { ...prev[key], price: q.price, changePct: q.changePct ?? prev[key]?.changePct, high24h: q.high ?? prev[key]?.high24h, low24h: q.low ?? prev[key]?.low24h, prevPrice: q.prevClose ?? prev[key]?.prevPrice } };
      });
    });
    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brokerKey, panelVisible]);

  // Load Binance 24h details for active symbol card
  useEffect(() => {
    if (activeSlot.provider !== 'binance') {
      setActiveTickerDetail(null);
      return;
    }
    let mounted = true;
    fetchBinance24hTickers()
      .then((list) => {
        if (!mounted) return;
        const found = list.find((t) => t.symbol === activeSlot.symbol) || null;
        setActiveTickerDetail(found);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [activeSlot.provider, activeSlot.symbol]);

  // Stream live Deriv ticks + 24h daily stats for Deriv watchlist items
  useEffect(() => {
    if (!panelVisible) return;
    let active = true;
    const derivItems = watchlist.filter((w) => w.provider === 'deriv');
    const unsubs: (() => void)[] = [];
    const baseCloseMap: Record<string, number> = {};

    for (const item of derivItems) {
      fetchDerivDailyStats(item.symbol)
        .then((st) => {
          if (!active || !st) return;
          baseCloseMap[item.symbol] = st.prevClose;
          setQuotes((prev) => ({
            ...prev,
            [`deriv:${item.symbol}`]: {
              price: prev[`deriv:${item.symbol}`]?.price || st.lastPrice,
              changePct: st.changePercent,
              high24h: st.high24h,
              low24h: st.low24h,
              prevPrice: st.prevClose,
            },
          }));
        })
        .catch(() => {});

      const u = subscribeDerivTicks(item.symbol, (quote) => {
        if (!active) return;
        setQuotes((prev) => {
          const key = `deriv:${item.symbol}`;
          const prevBase = baseCloseMap[item.symbol] || prev[key]?.prevPrice || quote;
          const pct = prevBase > 0 ? ((quote - prevBase) / prevBase) * 100 : 0;
          return {
            ...prev,
            [key]: {
              ...prev[key],
              price: quote,
              changePct: pct,
              prevPrice: prevBase,
            },
          };
        });
      });
      unsubs.push(u);
    }
    return () => {
      active = false;
      unsubs.forEach((u) => u());
    };
  }, [watchlist, panelVisible]);

  // Stream live Binance L2 Order Book when Order Book tab is open
  useEffect(() => {
    const visible = mobileOpen || !collapsed;
    if (tab !== 'orderbook' || !visible || activeSlot.provider !== 'binance') {
      setDepth(null);
      return;
    }
    const unsub = subscribeBinanceDepth(activeSlot.symbol, setDepth);
    return unsub;
  }, [tab, collapsed, mobileOpen, activeSlot.provider, activeSlot.symbol]);

  const sortedWatchlist = useMemo(() => {
    const copy = [...watchlist];
    if (sortBy === 'symbol') {
      copy.sort((a, b) =>
        sortAsc
          ? a.displayName.localeCompare(b.displayName)
          : b.displayName.localeCompare(a.displayName)
      );
    } else if (sortBy === 'last') {
      copy.sort((a, b) => {
        const pa = quotes[`${a.provider}:${a.symbol}`]?.price || 0;
        const pb = quotes[`${b.provider}:${b.symbol}`]?.price || 0;
        return sortAsc ? pa - pb : pb - pa;
      });
    } else if (sortBy === 'chg') {
      copy.sort((a, b) => {
        const ca = quotes[`${a.provider}:${a.symbol}`]?.changePct || 0;
        const cb = quotes[`${b.provider}:${b.symbol}`]?.changePct || 0;
        return sortAsc ? ca - cb : cb - ca;
      });
    }
    return copy;
  }, [watchlist, sortBy, sortAsc, quotes]);

  const groupedWatchlist = useMemo(() => {
    if (sortBy !== 'none') {
      return [{ section: 'Sorted Watchlist', items: sortedWatchlist }];
    }
    return groupBySectionRuns(sortedWatchlist);
  }, [sortedWatchlist, sortBy]);

  // Drag and drop to arrange the watchlist (only while it is in your own order, not sorted).
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [dropAt, setDropAt] = useState<{ key: string; after: boolean } | null>(null);
  const canArrange = sortBy === 'none' && Boolean(onReorderWatchlist);
  const finishDrop = () => {
    if (dragKey && dropAt && onReorderWatchlist) {
      const idx = watchlist.findIndex((w) => watchKey(w) === dropAt.key);
      const before = dropAt.after ? (watchlist[idx + 1] ? watchKey(watchlist[idx + 1]) : null) : dropAt.key;
      const next = moveWatchlistItemBefore(watchlist, dragKey, before);
      if (next !== watchlist) onReorderWatchlist(next);
    }
    setDragKey(null);
    setDropAt(null);
  };

  const sortedDrawings = useMemo(
    () =>
      [...activeSlot.drawings].sort(
        (a, b) => (b.z ?? 0) - (a.z ?? 0)
      ),
    [activeSlot.drawings]
  );

  const tabItems = [
    { id: 'watchlist' as const, icon: <List className="w-4 h-4" />, label: 'Watchlist' },
    { id: 'datawindow' as const, icon: <FileSpreadsheet className="w-4 h-4" />, label: 'Data Window' },
    { id: 'orderbook' as const, icon: <BookOpen className="w-4 h-4" />, label: 'Order Book' },
    { id: 'alerts' as const, icon: <Bell className="w-4 h-4" />, label: 'Alerts' },
    { id: 'objects' as const, icon: <Layers className="w-4 h-4" />, label: 'Object Tree' },
  ];

  const activeLiveQuote = quotes[`${activeSlot.provider}:${activeSlot.symbol}`];

  const panelBody = (
    <div className="flex-1 flex flex-col bg-surface overflow-hidden">
      {/* Panel Header */}
      <div className="h-9 flex items-center justify-between px-3 border-b border-line shrink-0">
        <span className="text-xs font-display font-semibold text-ink truncate">
          {tab === 'watchlist'
            ? 'Watchlist'
            : tab === 'datawindow'
            ? 'Data Window'
            : tab === 'orderbook'
            ? `Order Book · ${tvTicker(activeSlot.symbol)}`
            : tab === 'alerts'
            ? 'Alerts & Trigger Log'
            : 'Object Tree'}
        </span>
        <div className="flex items-center gap-1">
          {tab === 'watchlist' && (
            <>
              <button
                type="button"
                onClick={() => setNewListMode((v) => !v)}
                title="Create New Watchlist"
                className="p-1 rounded text-slate-500 hover:text-accent hover:bg-fill"
              >
                <FolderPlus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={onOpenAddSymbol}
                title="Add Symbol to Watchlist"
                className="p-1 rounded text-slate-500 hover:text-accent hover:bg-fill"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </>
          )}
          {tab === 'alerts' && (
            <button
              type="button"
              onClick={() => onOpenAlertModal()}
              title="Create Alert"
              className="p-1 rounded text-slate-500 hover:text-accent hover:bg-fill"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          )}
          {mobileOpen && (
            <button
              type="button"
              onClick={onCloseMobile}
              className="p-1 text-ink-3 min-[600px]:hidden"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Panel Content */}
      <div className="flex-1 overflow-y-auto">
        {tab === 'watchlist' && (
          <div className="flex flex-col h-full">
            {/* Multiple Watchlists Selector */}
            <div className="px-2.5 py-1.5 border-b border-line flex items-center gap-1.5">
              <select
                value={activeWatchlistId}
                onChange={(e) => onSelectWatchlist(e.target.value)}
                className="flex-1 px-2 py-1 text-xs rounded border border-line bg-fill text-ink"
              >
                {watchlists.map((wl) => (
                  <option key={wl.id} value={wl.id}>
                    {wl.name} ({wl.items.length})
                  </option>
                ))}
              </select>
              {sortBy !== 'none' && (
                <button
                  type="button"
                  onClick={() => setSortBy('none')}
                  className="text-[10px] text-accent hover:underline whitespace-nowrap"
                >
                  Grouped
                </button>
              )}
            </div>

            {newListMode && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (newListName.trim()) {
                    onCreateWatchlist(newListName.trim());
                    setNewListName('');
                    setNewListMode(false);
                  }
                }}
                className="px-2.5 py-1.5 border-b border-line flex gap-1.5"
              >
                <input
                  autoFocus
                  type="text"
                  value={newListName}
                  onChange={(e) => setNewListName(e.target.value)}
                  placeholder="New watchlist name..."
                  className="flex-1 px-2 py-1 text-xs rounded border border-line bg-fill"
                />
                <button
                  type="submit"
                  className="px-2 py-1 rounded bg-accent text-white text-xs font-semibold"
                >
                  Add
                </button>
              </form>
            )}

            {/* Sortable Header */}
            <div className="grid grid-cols-12 px-3 py-1.5 text-[10px] font-medium text-ink-2 border-b border-line">
              <button
                type="button"
                onClick={() => {
                  setSortAsc(sortBy === 'symbol' ? !sortAsc : true);
                  setSortBy('symbol');
                }}
                className="col-span-4 text-left hover:text-ink"
              >
                Symbol {sortBy === 'symbol' ? (sortAsc ? '↑' : '↓') : ''}
              </button>
              <button
                type="button"
                onClick={() => {
                  setSortAsc(sortBy === 'last' ? !sortAsc : false);
                  setSortBy('last');
                }}
                className="col-span-4 text-right hover:text-ink"
              >
                Last {sortBy === 'last' ? (sortAsc ? '↑' : '↓') : ''}
              </button>
              <button
                type="button"
                onClick={() => {
                  setSortAsc(sortBy === 'chg' ? !sortAsc : false);
                  setSortBy('chg');
                }}
                className="col-span-4 text-right hover:text-ink"
              >
                Chg % {sortBy === 'chg' ? (sortAsc ? '↑' : '↓') : ''}
              </button>
            </div>

            {sortBy !== 'none' && onReorderWatchlist && (
              <button
                type="button"
                onClick={() => setSortBy('none')}
                className="border-b border-line px-3 py-1.5 text-left text-[11px] font-semibold text-accent hover:bg-fill"
              >
                Sorted view: back to my own order (then drag symbols to rearrange)
              </button>
            )}
            <div className="flex-1 overflow-y-auto divide-y divide-line">
              {groupedWatchlist.map((grp) => (
                <div key={`${grp.section}-${grp.items[0] ? watchKey(grp.items[0]) : ''}`}>
                  <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider bg-fill text-ink-2">
                    {grp.section}
                  </div>
                  {grp.items.map((item) => {
                    const q = quotes[`${item.provider}:${item.symbol}`];
                    const isSelected =
                      activeSlot.provider === item.provider && activeSlot.symbol === item.symbol;
                    const pct = q?.changePct ?? 0;
                    return (
                      <div
                        key={`${item.provider}:${item.symbol}`}
                        draggable={canArrange}
                        title={canArrange ? 'Drag to rearrange' : undefined}
                        onDragStart={(e) => {
                          setDragKey(watchKey(item));
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/plain', watchKey(item));
                        }}
                        onDragOver={(e) => {
                          if (!dragKey) return;
                          e.preventDefault();
                          const r = e.currentTarget.getBoundingClientRect();
                          setDropAt({ key: watchKey(item), after: e.clientY > r.top + r.height / 2 });
                        }}
                        onDrop={(e) => { e.preventDefault(); finishDrop(); }}
                        onDragEnd={() => { setDragKey(null); setDropAt(null); }}
                        onClick={() => {
                          onSelectSymbol(item);
                          onCloseMobile?.();
                        }}
                        className={`group grid grid-cols-12 items-center px-3 py-1.5 text-xs cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-accent/10'
                            : 'hover:bg-fill'
                        } ${dragKey === watchKey(item) ? 'opacity-40' : ''} ${
                          dropAt?.key === watchKey(item) && dragKey !== watchKey(item)
                            ? dropAt.after ? 'shadow-[inset_0_-2px_0_var(--accent-primary)]' : 'shadow-[inset_0_2px_0_var(--accent-primary)]'
                            : ''
                        }`}
                      >
                        <div className="col-span-4 min-w-0 pr-1 flex items-center gap-1.5">
                          <button
                            type="button"
                            title="Cycle Color Flag"
                            onClick={(e) => {
                              e.stopPropagation();
                              const idx = FLAG_CYCLE.indexOf(item.flag ?? null);
                              const nextFlag = FLAG_CYCLE[(idx + 1) % FLAG_CYCLE.length];
                              onUpdateWatchlistItem(item.provider, item.symbol, { flag: nextFlag });
                            }}
                            className="shrink-0 p-0.5 text-ink-2 hover:text-slate-500"
                          >
                            <Flag
                              className="w-3 h-3"
                              style={
                                item.flag
                                  ? { color: FLAG_COLOR_MAP[item.flag], fill: FLAG_COLOR_MAP[item.flag] }
                                  : undefined
                              }
                            />
                          </button>
                          <div className="min-w-0">
                            <div className="font-semibold text-ink truncate">
                              {item.displayName}
                            </div>
                            <div className="flex items-center gap-1 min-w-0 text-[10px] text-ink-2" title={`${providerLabel(item.provider)} · ${tvTicker(item.symbol)}`}>
                              <ProviderBadge provider={item.provider} />
                              <span className="truncate">{tvTicker(item.symbol)}</span>
                            </div>
                          </div>
                        </div>
                        <div className="col-span-4 min-w-0 pr-1 text-right text-ink whitespace-nowrap">
                          <PriceText price={q?.price} precision={item.precision} />
                        </div>
                        <div className="col-span-4 min-w-0 flex items-center justify-end gap-1">
                          <ChangePill pct={q ? pct : null} text={q ? formatSignedPercent(pct) : '—'} />
                          <button
                            type="button"
                            title="Remove from watchlist"
                            onClick={(e) => {
                              e.stopPropagation();
                              onRemoveWatchlistItem(item.provider, item.symbol);
                            }}
                            className="opacity-70 min-[600px]:opacity-0 min-[600px]:group-hover:opacity-100 text-ink-3 hover:text-[#F23645]"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>

            {/* Active Symbol Details Summary Card */}
            <div className="p-2.5 border-t border-line bg-fill text-[11px] shrink-0">
              <div className="flex items-center justify-between mb-1">
                <span className="font-display font-semibold text-ink truncate pr-2">
                  {activeSlot.displayName}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  {onOpenSymbolDetail && (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenSymbolDetail({
                          provider: activeSlot.provider,
                          symbol: activeSlot.symbol,
                          displayName: activeSlot.displayName,
                          precision: activeSlot.precision,
                          category: activeSlot.provider === 'binance' ? 'crypto' : 'forex',
                        })
                      }
                      className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-accent/12 text-accent hover:bg-accent hover:text-white text-[10px] font-semibold transition-colors"
                    >
                      <Gauge className="w-3 h-3" />
                      Technicals
                    </button>
                  )}
                  <span className="text-[10px] text-ink-3 uppercase">
                    {providerLabel(activeSlot.provider)}
                  </span>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 font-mono-tabular text-[10.5px]">
                <div className="flex justify-between">
                  <span className="text-ink-3">Last</span>
                  <span className="text-ink">
                    {activeLiveQuote
                      ? formatPrice(activeLiveQuote.price, activeSlot.precision)
                      : activeTickerDetail
                      ? formatPrice(activeTickerDetail.lastPrice, activeSlot.precision)
                      : '—'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-ink-3">24h Chg</span>
                  <span
                    className={
                      (activeTickerDetail?.changePercent24h ?? activeLiveQuote?.changePct ?? 0) >= 0
                        ? 'text-[#089981]'
                        : 'text-[#F23645]'
                    }
                  >
                    {activeTickerDetail
                      ? formatSignedPercent(activeTickerDetail.changePercent24h)
                      : activeLiveQuote?.changePct !== undefined
                      ? formatSignedPercent(activeLiveQuote.changePct)
                      : '—'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-ink-3">24h High</span>
                  <span>
                    {activeTickerDetail
                      ? formatPrice(activeTickerDetail.high24h, activeSlot.precision)
                      : activeLiveQuote?.high24h
                      ? formatPrice(activeLiveQuote.high24h, activeSlot.precision)
                      : '—'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-ink-3">24h Low</span>
                  <span>
                    {activeTickerDetail
                      ? formatPrice(activeTickerDetail.low24h, activeSlot.precision)
                      : activeLiveQuote?.low24h
                      ? formatPrice(activeLiveQuote.low24h, activeSlot.precision)
                      : '—'}
                  </span>
                </div>
                <div className="flex justify-between col-span-2">
                  <span className="text-ink-3">24h Quote Vol</span>
                  <span>
                    {activeTickerDetail
                      ? `$${formatCompactNumber(activeTickerDetail.quoteVolume24h)}`
                      : 'Tick Stream'}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === 'datawindow' && (
          <div className="p-3 space-y-3 text-xs">
            <div className="font-semibold text-ink flex items-center justify-between">
              <span>{activeSlot.displayName}</span>
              <span className="text-[11px] font-mono-tabular text-ink-3">
                {activeSlot.timeframe}
              </span>
            </div>
            {!hoverBar ? (
              <div className="py-8 text-center text-ink-3">
                Hover or tap any candle on the chart to inspect exact OHLCV & indicator values.
              </div>
            ) : (
              <>
                <div className="space-y-1 p-2.5 rounded border border-line bg-fill font-mono-tabular">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-ink-3 font-sans">Time</span>
                    <span>{formatFullTimestamp(hoverBar.time, timezone)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ink-3 font-sans">Open</span>
                    <span>{formatPrice(hoverBar.open, activeSlot.precision)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ink-3 font-sans">High</span>
                    <span>{formatPrice(hoverBar.high, activeSlot.precision)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ink-3 font-sans">Low</span>
                    <span>{formatPrice(hoverBar.low, activeSlot.precision)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ink-3 font-sans">Close</span>
                    <span>{formatPrice(hoverBar.close, activeSlot.precision)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ink-3 font-sans">
                      {hoverBar.isTickVolume ? 'Tick Vol' : 'Volume'}
                    </span>
                    <span>{formatCompactNumber(hoverBar.volume)}</span>
                  </div>
                </div>

                {activeSlot.indicators.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[10px] font-semibold uppercase text-ink-3">
                      Active Indicators
                    </div>
                    {activeSlot.indicators.map((ind) => {
                      const vals = hoverIndVals[ind.id] || [];
                      return (
                        <div
                          key={ind.id}
                          className="p-2 rounded border border-line bg-fill space-y-0.5"
                        >
                          <div className="font-semibold text-ink">
                            {ind.name} ({Object.values(ind.params).join(', ')})
                          </div>
                          {vals.map((v, i) => (
                            <div key={i} className="flex justify-between font-mono-tabular text-[11px]">
                              <span className="text-ink-3">{v.label}</span>
                              <span style={{ color: v.color }}>
                                {v.value !== null ? v.value.toFixed(4) : '—'}
                              </span>
                            </div>
                          ))}
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {tab === 'orderbook' && (
          <div className="p-2">
            {activeSlot.provider !== 'binance' ? (
              <div className="p-4 text-center text-xs text-ink-2">
                <p className="mb-2">
                  Level 2 Order Book depth is available for Binance Spot instruments. Deriv synthetic & forex feeds stream quote ticks without exchange order book depth.
                </p>
                <button
                  type="button"
                  onClick={() =>
                    onSelectSymbol({
                      provider: 'binance',
                      symbol: 'BTCUSDT',
                      displayName: 'BTC/USDT',
                      precision: 2,
                    })
                  }
                  className="px-3 py-1.5 rounded bg-accent text-white text-xs font-medium"
                >
                  Switch to BTC/USDT
                </button>
              </div>
            ) : !depth ? (
              <div className="p-4 text-center text-xs text-ink-2">
                Streaming live Level 2 depth...
              </div>
            ) : (
              <div className="text-[11px] font-mono-tabular">
                <div className="grid grid-cols-3 text-[10px] text-ink-2 pb-1 px-1">
                  <span>Price</span>
                  <span className="text-right">Size</span>
                  <span className="text-right">Total</span>
                </div>
                <div className="flex flex-col-reverse">
                  {depth.asks.slice(0, 14).map((lvl, idx) => {
                    const maxTotal = depth.asks[Math.min(13, depth.asks.length - 1)]?.total || 1;
                    const pct = Math.min(100, (lvl.total / maxTotal) * 100);
                    return (
                      <div
                        key={`a_${idx}`}
                        onClick={() => onPickOrderBookPrice(lvl.price)}
                        className="relative grid grid-cols-3 px-1 py-0.5 cursor-pointer hover:bg-fill"
                      >
                        <div
                          className="absolute right-0 top-0 bottom-0 bg-[#F23645]/12 pointer-events-none"
                          style={{ width: `${pct}%` }}
                        />
                        <span className="relative text-[#F23645]">
                          {formatPrice(lvl.price, activeSlot.precision)}
                        </span>
                        <span className="relative text-right text-ink">
                          {lvl.size.toFixed(4)}
                        </span>
                        <span className="relative text-right text-ink-2">
                          {formatCompactNumber(lvl.total)}
                        </span>
                      </div>
                    );
                  })}
                </div>

                {depth.asks[0] && depth.bids[0] && (
                  <div className="my-1.5 py-1 px-2 rounded bg-fill flex items-center justify-between text-[10px] text-ink-2">
                    <span>Spread</span>
                    <span>
                      {formatPrice(depth.asks[0].price - depth.bids[0].price, activeSlot.precision)} (
                      {(((depth.asks[0].price - depth.bids[0].price) / depth.asks[0].price) * 100).toFixed(
                        3
                      )}
                      %)
                    </span>
                  </div>
                )}

                <div>
                  {depth.bids.slice(0, 14).map((lvl, idx) => {
                    const maxTotal = depth.bids[Math.min(13, depth.bids.length - 1)]?.total || 1;
                    const pct = Math.min(100, (lvl.total / maxTotal) * 100);
                    return (
                      <div
                        key={`b_${idx}`}
                        onClick={() => onPickOrderBookPrice(lvl.price)}
                        className="relative grid grid-cols-3 px-1 py-0.5 cursor-pointer hover:bg-fill"
                      >
                        <div
                          className="absolute right-0 top-0 bottom-0 bg-[#089981]/12 pointer-events-none"
                          style={{ width: `${pct}%` }}
                        />
                        <span className="relative text-[#089981]">
                          {formatPrice(lvl.price, activeSlot.precision)}
                        </span>
                        <span className="relative text-right text-ink">
                          {lvl.size.toFixed(4)}
                        </span>
                        <span className="relative text-right text-ink-2">
                          {formatCompactNumber(lvl.total)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'alerts' && (
          <div className="p-2.5 space-y-2">
            <div className="flex items-center gap-1.5 border-b border-line pb-1.5 text-xs">
              <button
                type="button"
                onClick={() => setAlertSubTab('active')}
                className={`px-2 py-0.5 rounded ${
                  alertSubTab === 'active'
                    ? 'bg-accent text-white font-semibold'
                    : 'text-slate-500'
                }`}
              >
                Alerts ({alerts.length})
              </button>
              <button
                type="button"
                onClick={() => setAlertSubTab('log')}
                className={`px-2 py-0.5 rounded ${
                  alertSubTab === 'log'
                    ? 'bg-accent text-white font-semibold'
                    : 'text-slate-500'
                }`}
              >
                Trigger Log ({alertHistory.length})
              </button>
            </div>

            {alertSubTab === 'active' ? (
              alerts.length === 0 ? (
                <div className="py-8 px-3 text-center">
                  <p className="text-xs text-ink-2 mb-3">
                    No alerts configured. Click + above to create a price, indicator, or drawing alert.
                  </p>
                  <button
                    type="button"
                    onClick={() => onOpenAlertModal()}
                    className="px-3 py-1.5 rounded bg-accent text-white text-xs font-medium"
                  >
                    Create First Alert
                  </button>
                </div>
              ) : (
                alerts.map((al) => (
                  <div
                    key={al.id}
                    className="p-2.5 rounded border border-line bg-fill"
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-semibold text-ink truncate pr-2">
                        {al.name || al.displayName}
                      </span>
                      <span
                        className={`text-[10px] font-medium shrink-0 ${
                          al.active
                            ? 'text-[#089981]'
                            : al.triggeredAt
                            ? 'text-amber-500'
                            : 'text-ink-3'
                        }`}
                      >
                        {al.active ? 'Active' : al.triggeredAt ? 'Triggered' : 'Paused'}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono-tabular text-ink-2 mb-1">
                      {al.sourceLabel || 'Price'} · {al.condition.replace(/_/g, ' ')} @{' '}
                      {formatPrice(al.targetPrice, 2)}
                    </div>
                    {al.note && (
                      <div className="text-[11px] text-ink-2 mb-1.5 truncate">
                        {al.note}
                      </div>
                    )}
                    <div className="flex items-center justify-between text-[10px] text-ink-3">
                      <span>{al.frequency.replace(/_/g, ' ')}</span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenAlertModal(undefined, al)}
                          className="text-ink-3 hover:text-accent"
                          title="Edit Alert"
                        >
                          <Edit3 className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleAlert(al.id)}
                          className="text-accent hover:underline"
                        >
                          {al.active ? 'Pause' : 'Resume'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteAlert(al.id)}
                          className="text-ink-3 hover:text-[#F23645]"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )
            ) : alertHistory.length === 0 ? (
              <div className="py-8 text-center text-xs text-ink-3">
                No alert triggers logged yet.
              </div>
            ) : (
              <div className="space-y-1.5">
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={onClearAlertHistory}
                    className="text-[10px] text-ink-3 hover:text-[#F23645]"
                  >
                    Clear Log
                  </button>
                </div>
                {alertHistory.map((h) => (
                  <div
                    key={h.id}
                    className="p-2 rounded border border-line bg-fill text-[11px]"
                  >
                    <div className="flex justify-between font-mono-tabular text-[10px] text-ink-3 mb-0.5">
                      <span>{formatFullTimestamp(h.time, timezone)}</span>
                      <span>{formatPrice(h.price, activeSlot.precision)}</span>
                    </div>
                    <div className="text-ink">{h.message}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'objects' && (
          <div className="p-2.5 space-y-3">
            <div>
              <div className="text-[10px] font-semibold text-ink-2 mb-1.5">
                Indicators ({activeSlot.indicators.length})
              </div>
              {activeSlot.indicators.length === 0 ? (
                <div className="text-xs text-ink-3">No indicators active</div>
              ) : (
                <div className="space-y-1">
                  {activeSlot.indicators.map((ind) => (
                    <div
                      key={ind.id}
                      className="flex items-center justify-between px-2 py-1.5 rounded bg-fill text-xs"
                    >
                      <span className="truncate text-ink">
                        {ind.name} ({Object.values(ind.params).join(', ')})
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateSlot({
                              indicators: activeSlot.indicators.map((x) =>
                                x.id === ind.id ? { ...x, visible: !x.visible } : x
                              ),
                            })
                          }
                          className="text-slate-500 hover:text-ink"
                        >
                          {ind.visible ? (
                            <Eye className="w-3.5 h-3.5" />
                          ) : (
                            <EyeOff className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateSlot({
                              indicators: activeSlot.indicators.filter((x) => x.id !== ind.id),
                            })
                          }
                          className="text-slate-500 hover:text-[#F23645]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <div className="text-[10px] font-semibold text-ink-2 mb-1.5">
                Drawings ({activeSlot.drawings.length})
              </div>
              {sortedDrawings.length === 0 ? (
                <div className="text-xs text-ink-3">No drawings placed on this chart</div>
              ) : (
                <div className="space-y-1">
                  {sortedDrawings.map((drw) => (
                    <div
                      key={drw.id}
                      className="flex items-center justify-between px-2 py-1.5 rounded bg-fill text-xs"
                    >
                      <div className="flex items-center gap-1.5 truncate pr-2">
                        <span
                          className="w-2.5 h-2.5 rounded-sm shrink-0"
                          style={{ backgroundColor: drw.style.color }}
                        />
                        <span className="truncate text-ink capitalize">
                          {drw.text || drw.type.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          title="Bring Forward"
                          onClick={() =>
                            onUpdateSlot({
                              drawings: activeSlot.drawings.map((x) =>
                                x.id === drw.id ? { ...x, z: (x.z ?? 0) + 1 } : x
                              ),
                            })
                          }
                          className="text-ink-3 hover:text-ink"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          title="Send Back"
                          onClick={() =>
                            onUpdateSlot({
                              drawings: activeSlot.drawings.map((x) =>
                                x.id === drw.id ? { ...x, z: (x.z ?? 0) - 1 } : x
                              ),
                            })
                          }
                          className="text-ink-3 hover:text-ink"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateSlot({
                              drawings: activeSlot.drawings.map((x) =>
                                x.id === drw.id ? { ...x, locked: !x.locked } : x
                              ),
                            })
                          }
                          className="text-slate-500 hover:text-ink"
                        >
                          {drw.locked ? (
                            <Lock className="w-3.5 h-3.5" />
                          ) : (
                            <Unlock className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateSlot({
                              drawings: activeSlot.drawings.map((x) =>
                                x.id === drw.id
                                  ? { ...x, visible: x.visible === false ? true : false }
                                  : x
                              ),
                            })
                          }
                          className="text-slate-500 hover:text-ink"
                        >
                          {drw.visible === false ? (
                            <EyeOff className="w-3.5 h-3.5" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateSlot({
                              drawings: activeSlot.drawings.filter((x) => x.id !== drw.id),
                            })
                          }
                          className="text-slate-500 hover:text-[#F23645]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );

  const tabRail = (
    <div className="w-10 flex flex-col items-center py-2 gap-1.5 bg-surface border-l border-line shrink-0">
      {tabItems.map((t) => {
        const active = !collapsed && tab === t.id;
        return (
          <button
            key={t.id}
            type="button"
            title={t.label}
            onClick={() => {
              if (tab === t.id && !collapsed) onToggleCollapse();
              else {
                setTab(t.id);
                if (collapsed) onToggleCollapse();
              }
            }}
            className={`w-8 h-8 flex items-center justify-center rounded transition-colors ${
              active
                ? 'bg-accent text-white'
                : 'text-ink-2 hover:text-ink hover:bg-fill'
            }`}
          >
            {t.icon}
          </button>
        );
      })}
    </div>
  );

  return (
    <>
      {/* Desktop Right Panel (>=600px) */}
      <div className="hidden min-[600px]:flex h-full shrink-0">
        {!collapsed && (
          <div className="w-[290px] h-full flex border-l border-line overflow-hidden">
            {panelBody}
          </div>
        )}
        {tabRail}
      </div>

      {/* Mobile Slide-Up Panels Sheet (<600px) */}
      {mobileOpen && (
        <div
          className="ui-scrim fixed inset-0 z-50 flex flex-col justify-end min-[600px]:hidden"
          onClick={onCloseMobile}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="ui-sheet ui-sheet-in !h-[84dvh] bg-surface flex flex-col overflow-hidden"
          >
            <div data-sheet-handle className="no-scrollbar flex shrink-0 items-center gap-1 overflow-x-auto px-3 pb-2.5">
              <button type="button" data-sheet-close onClick={onCloseMobile} className="sr-only">Close</button>
              {tabItems.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-full whitespace-nowrap ${
                    tab === t.id
                      ? 'bg-accent text-white font-semibold'
                      : 'text-ink-2'
                  }`}
                >
                  {t.icon}
                  <span>{t.label}</span>
                </button>
              ))}
            </div>
            {panelBody}
          </div>
        </div>
      )}
    </>
  );
};
