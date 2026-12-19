import React, { useEffect, useMemo, useRef, useState } from 'react';
import { subscribeBrokerQuotes } from '../../services/brokerApi';
import { ProviderBadge } from '../ui/ProviderBadge';
import { groupBySectionRuns, moveWatchlistItem, watchKey } from '../../utils/watchlistOrder';
import { CloudSyncCard } from '../ui/CloudSyncCard';
import {
  Activity,
  BarChart3,
  Bell,
  CandlestickChart,
  ChevronRight,
  Clock,
  Code2,
  Download,
  Flag,
  FolderPlus,
  Grid,
  Moon,
  PlayCircle,
  Plus,
  RefreshCw,
  Send,
  Settings,
  Sun,
  Trash2,
  TrendingDown,
  TrendingUp,
  Upload,
  Wallet,
 GripVertical, Database } from 'lucide-react';
import type {
  ChartSlotConfig,
  CustomScript,
  PaperAccountState,
  PaperPosition,
  ProviderId,
  PublishedIdea,
  SymbolInfo,
  TickerSnapshot,
  WatchlistCollection,
  WatchlistFlag,
  WatchlistItem,
} from '../../types/trading';
import { fetchBinance24hTickers, subscribeBinanceMiniTickers } from '../../services/binanceApi';
import { fetchDerivDailyStats, subscribeDerivTicks } from '../../services/derivApi';
import { formatCompactNumber, formatCurrency, formatPrice, formatSignedPercent } from '../../utils/format';
import { tvDescription, tvTicker } from '../../utils/symbolNames';
import { ChangePill, PriceText } from '../ui/PriceText';

interface MobileQuote {
  price: number;
  changePct: number;
}

const FLAG_CYCLE: WatchlistFlag[] = [null, 'red', 'blue', 'green', 'amber', 'purple'];
const FLAG_COLORS: Record<Exclude<WatchlistFlag, null>, string> = {
  red: '#F23645',
  blue: '#2962FF',
  green: '#089981',
  amber: '#F59E0B',
  purple: '#A855F7',
};

function renderFormattedPriceWithPip(price: number, precision: number) {
  const txt = formatPrice(price, precision);
  if (precision >= 3 && txt.includes('.')) {
    const head = txt.slice(0, -1);
    const tail = txt.slice(-1);
    return (
      <span>
        {head}
        <sup className="text-[10px] opacity-85">{tail}</sup>
      </span>
    );
  }
  return <span>{txt}</span>;
}

function symbolBadge(symbol: string, displayName: string) {
  const palette = ['#F7931A', '#2962FF', '#089981', '#7C3AED', '#E11D48', '#0891B2', '#D97706'];
  let h = 0;
  for (const ch of symbol) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const label = tvTicker(symbol)
    .slice(0, 3)
    .toUpperCase();
  return (
    <span
      title={displayName}
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[11px] font-bold tracking-wide text-white"
      style={{ background: `linear-gradient(160deg, color-mix(in srgb, ${palette[h % palette.length]} 76%, white), ${palette[h % palette.length]})` }}
    >
      {label}
    </span>
  );
}

/* ============================================================================
   1. MOBILE WATCHLIST VIEW
============================================================================ */
interface MobileWatchlistViewProps {
  watchlist: WatchlistItem[];
  watchlists: WatchlistCollection[];
  activeWatchlistId: string;
  activeSlot: ChartSlotConfig;
  onSelectWatchlist: (id: string) => void;
  onCreateWatchlist: (name: string) => void;
  onOpenAddSymbol: () => void;
  onUpdateWatchlistItem: (provider: ProviderId, symbol: string, patch: Partial<WatchlistItem>) => void;
  onRemoveWatchlistItem: (provider: ProviderId, symbol: string) => void;
  /** Saves a new order for the active watchlist. */
  onReorderWatchlist: (items: WatchlistItem[]) => void;
  onOpenSymbolDetail: (item: WatchlistItem, livePrice?: number) => void;
  onOpenChartSymbol: (item: WatchlistItem) => void;
}

/* Drag-to-rearrange list (phone). Hold the handle on the right and drag; the other rows slide out of the way. */
const ARRANGE_ROW = 60;

const ArrangeList: React.FC<{
  items: WatchlistItem[];
  scrollRef: React.RefObject<HTMLDivElement | null>;
  onMove: (key: string, toIndex: number) => void;
}> = ({ items, scrollRef, onMove }) => {
  const [drag, setDrag] = useState<{ key: string; from: number; to: number; dy: number } | null>(null);
  const live = useRef<{ key: string; from: number; startY: number; startScroll: number; y: number; raf: number } | null>(null);

  const frame = () => {
    const d = live.current;
    const box = scrollRef.current;
    if (!d || !box) return;
    const r = box.getBoundingClientRect();
    if (d.y < r.top + 70) box.scrollTop -= 12;
    else if (d.y > r.bottom - 70) box.scrollTop += 12;
    const dy = d.y - d.startY + (box.scrollTop - d.startScroll);
    const to = Math.max(0, Math.min(items.length - 1, Math.round(d.from + dy / ARRANGE_ROW)));
    setDrag({ key: d.key, from: d.from, to, dy });
    d.raf = requestAnimationFrame(frame);
  };
  const stop = (commit: boolean) => {
    const d = live.current;
    if (!d) return;
    cancelAnimationFrame(d.raf);
    live.current = null;
    setDrag((cur) => {
      if (commit && cur && cur.to !== cur.from) onMove(cur.key, cur.to);
      return null;
    });
  };
  useEffect(() => () => { if (live.current) cancelAnimationFrame(live.current.raf); }, []);

  return (
    <div className="ui-group" data-testid="arrange-list">
      {items.map((item, i) => {
        const key = watchKey(item);
        const dragging = drag?.key === key;
        let shift = 0;
        if (drag && !dragging) {
          if (drag.from < drag.to && i > drag.from && i <= drag.to) shift = -ARRANGE_ROW;
          if (drag.from > drag.to && i >= drag.to && i < drag.from) shift = ARRANGE_ROW;
        }
        return (
          <div
            key={key}
            data-arrange-row={key}
            className={`flex items-center gap-3 bg-surface pl-3.5 pr-1 ${dragging ? 'relative z-10 shadow-xl' : ''}`}
            style={{
              height: ARRANGE_ROW,
              transform: `translateY(${dragging ? drag!.dy : shift}px)`,
              transition: dragging ? 'none' : 'transform 160ms ease',
            }}
          >
            {symbolBadge(item.symbol, item.displayName)}
            <div className="min-w-0 flex-1">
              <div className="truncate text-[16px] font-semibold text-ink">{tvTicker(item.symbol)}</div>
              <div className="truncate text-[12px] text-ink-3">{tvDescription(item.symbol, item.displayName)}</div>
            </div>
            <div
              role="button"
              aria-label={`Drag ${tvTicker(item.symbol)} to rearrange`}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                navigator.vibrate?.(8);
                live.current = {
                  key, from: i, startY: e.clientY, y: e.clientY,
                  startScroll: scrollRef.current?.scrollTop ?? 0, raf: requestAnimationFrame(frame),
                };
                setDrag({ key, from: i, to: i, dy: 0 });
              }}
              onPointerMove={(e) => { if (live.current) live.current.y = e.clientY; }}
              onPointerUp={() => stop(true)}
              onPointerCancel={() => stop(false)}
              className="flex h-full w-14 shrink-0 touch-none items-center justify-center text-ink-3"
            >
              <GripVertical className="h-6 w-6" />
            </div>
          </div>
        );
      })}
    </div>
  );
};

export const MobileWatchlistView: React.FC<MobileWatchlistViewProps> = ({
  watchlist,
  watchlists,
  activeWatchlistId,
  activeSlot,
  onSelectWatchlist,
  onCreateWatchlist,
  onOpenAddSymbol,
  onUpdateWatchlistItem,
  onRemoveWatchlistItem,
  onReorderWatchlist,
  onOpenSymbolDetail,
  onOpenChartSymbol,
}) => {
  const [arranging, setArranging] = useState(false);
  const listScroll = useRef<HTMLDivElement>(null);
  const [quotes, setQuotes] = useState<Record<string, MobileQuote>>({});
  const [newListOpen, setNewListOpen] = useState(false);
  const [newListName, setNewListName] = useState('');

  /* ---- Press-and-hold drag (like TradingView): hold a row for a moment, then move it anywhere, also into another group. ---- */
  const [drag, setDrag] = useState<{ key: string; from: number; to: number; dy: number; h: number } | null>(null);
  const dragLive = useRef<{ key: string; from: number; startY: number; startScroll: number; y: number; mids: number[]; h: number; raf: number } | null>(null);
  const clickBlockedUntil = useRef(0);
  const watchlistRef = useRef(watchlist);
  watchlistRef.current = watchlist;
  const onReorderRef = useRef(onReorderWatchlist);
  onReorderRef.current = onReorderWatchlist;

  // While a row is being dragged the page must not scroll with the finger: needs a non-passive listener that exists before the touch.
  useEffect(() => {
    const box = listScroll.current;
    if (!box) return;
    const block = (e: TouchEvent) => { if (dragLive.current && e.cancelable) e.preventDefault(); };
    box.addEventListener('touchmove', block, { passive: false });
    return () => box.removeEventListener('touchmove', block);
  }, [arranging]);
  useEffect(() => () => { if (dragLive.current) cancelAnimationFrame(dragLive.current.raf); }, []);

  const startPress = (e: React.PointerEvent, key: string) => {
    if (arranging || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if ((e.target as HTMLElement).closest('button')) return; // the flag button keeps its own tap
    const startX = e.clientX, startY = e.clientY;
    let pos = { x: startX, y: startY };
    let started = false;
    const cleanup = () => {
      window.clearTimeout(timer);
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointercancel', onCancel);
    };
    const finish = (commit: boolean) => {
      cleanup();
      const d = dragLive.current;
      if (!started || !d) return;
      cancelAnimationFrame(d.raf);
      dragLive.current = null;
      clickBlockedUntil.current = Date.now() + 450; // the lift-off must not open the symbol
      setDrag((cur) => {
        const to = cur?.to ?? d.from;
        if (commit && to !== d.from) queueMicrotask(() => onReorderRef.current(moveWatchlistItem(watchlistRef.current, d.key, to)));
        return null;
      });
    };
    const onMove = (ev: PointerEvent) => {
      pos = { x: ev.clientX, y: ev.clientY };
      if (started && dragLive.current) { dragLive.current.y = ev.clientY; return; }
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > 9) cleanup(); // the finger moved first: it is a scroll or a swipe
    };
    const onUp = () => finish(true);
    const onCancel = () => finish(false);
    const timer = window.setTimeout(() => {
      const box = listScroll.current;
      if (!box) { cleanup(); return; }
      const els = Array.from(box.querySelectorAll<HTMLElement>('[data-wl-key]'));
      const from = els.findIndex((el) => el.dataset.wlKey === key);
      if (from < 0) { cleanup(); return; }
      const boxTop = box.getBoundingClientRect().top;
      const mids = els.map((el) => { const r = el.getBoundingClientRect(); return r.top - boxTop + box.scrollTop + r.height / 2; });
      const h = els[from].getBoundingClientRect().height;
      started = true;
      navigator.vibrate?.(12);
      const live = { key, from, startY, startScroll: box.scrollTop, y: pos.y, mids, h, raf: 0 };
      dragLive.current = live;
      const frame = () => {
        const d = dragLive.current;
        if (!d) return;
        const r = box.getBoundingClientRect();
        if (d.y < r.top + 70) box.scrollTop -= 12;
        else if (d.y > r.bottom - 70) box.scrollTop += 12;
        const dy = d.y - d.startY + (box.scrollTop - d.startScroll);
        const centre = d.mids[d.from] + dy;
        let to = 0;
        d.mids.forEach((m, j) => { if (j !== d.from && m < centre) to++; });
        setDrag((cur) => (cur && cur.dy === dy && cur.to === to ? cur : { key: d.key, from: d.from, to, dy, h: d.h }));
        d.raf = requestAnimationFrame(frame);
      };
      setDrag({ key, from, to: from, dy: 0, h });
      live.raf = requestAnimationFrame(frame);
    }, 380);
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
    document.addEventListener('pointercancel', onCancel);
  };

  useEffect(() => {
    const unsub = subscribeBinanceMiniTickers((map) => {
      setQuotes((prev) => {
        const next = { ...prev };
        for (const item of watchlist) {
          if (item.provider !== 'binance') continue;
          const tk = map[item.symbol];
          if (tk) {
            const pct = tk.open > 0 ? ((tk.close - tk.open) / tk.open) * 100 : 0;
            next[`binance:${item.symbol}`] = { price: tk.close, changePct: pct };
          }
        }
        return next;
      });
    });
    return unsub;
  }, [watchlist]);

  useEffect(() => {
    let active = true;
    const derivItems = watchlist.filter((w) => w.provider === 'deriv');
    const unsubs: (() => void)[] = [];
    const baseOpenMap: Record<string, number> = {};

    for (const item of derivItems) {
      fetchDerivDailyStats(item.symbol)
        .then((st) => {
          if (!active || !st) return;
          baseOpenMap[item.symbol] = st.prevClose;
          setQuotes((prev) => ({
            ...prev,
            [`deriv:${item.symbol}`]: {
              price: st.lastPrice,
              changePct: st.changePercent,
            },
          }));
        })
        .catch(() => {});

      const u = subscribeDerivTicks(item.symbol, (quote) => {
        if (!active) return;
        setQuotes((prev) => {
          const key = `deriv:${item.symbol}`;
          const prevOpen = baseOpenMap[item.symbol] || prev[key]?.price || quote;
          const pct = prevOpen > 0 ? ((quote - prevOpen) / prevOpen) * 100 : 0;
          return { ...prev, [key]: { price: quote, changePct: pct } };
        });
      });
      unsubs.push(u);
    }

    return () => {
      active = false;
      unsubs.forEach((u) => u());
    };
  }, [watchlist]);

  // Live prices for broker symbols (Capital.com, Pepperstone, IC Markets, FXCM): one server stream per broker.
  const brokerKey = watchlist.filter((w) => w.provider === 'capital' || w.provider === 'pepperstone' || w.provider === 'icmarkets' || w.provider === 'fxcm').map((w) => `${w.provider}:${w.symbol}`).sort().join('|');
  useEffect(() => {
    if (!brokerKey) return;
    return subscribeBrokerQuotes(watchlist, (provider, symbol, q) => {
      setQuotes((prev) => ({ ...prev, [`${provider}:${symbol}`]: { price: q.price, changePct: q.changePct ?? prev[`${provider}:${symbol}`]?.changePct ?? 0 } }));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brokerKey]);

  // Grouped by neighbours (not merged by name) so the list stays exactly in the order you arranged it.
  const grouped = useMemo(() => groupBySectionRuns(watchlist).map((g) => [g.section, g.items] as const), [watchlist]);

  return (
    <div className="ui-screen flex-1 flex flex-col overflow-hidden bg-page">
      <header className="flex items-end justify-between gap-3 px-5 pb-3 pt-[max(0.875rem,env(safe-area-inset-top))] shrink-0">
        <div className="min-w-0">
          <select
            aria-label="Watchlist"
            value={activeWatchlistId}
            onChange={(e) => onSelectWatchlist(e.target.value)}
            className="ui-title ui-title-select max-w-full truncate border-0 bg-transparent outline-none"
          >
            {watchlists.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
          <p className="text-[12px] text-ink-3">{watchlist.length} symbols · {arranging ? 'drag the handles to rearrange' : drag ? 'drop it where you want it' : 'hold a row to move it · swipe for actions'}</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setArranging((v) => !v)}
            className={`rounded-full px-3.5 py-2 text-[14px] font-semibold ${arranging ? 'bg-accent text-white' : 'bg-fill text-ink'}`}
          >
            {arranging ? 'Done' : 'Arrange'}
          </button>
          <button
            type="button"
            onClick={() => setNewListOpen((v) => !v)}
            aria-label="New watchlist"
            className="ui-round"
          >
            <FolderPlus className="w-[18px] h-[18px]" />
          </button>
          <button type="button" onClick={onOpenAddSymbol} aria-label="Add symbol" className="ui-round ui-round-accent">
            <Plus className="w-5 h-5" />
          </button>
        </div>
      </header>

      {newListOpen && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (newListName.trim()) {
              onCreateWatchlist(newListName.trim());
              setNewListName('');
              setNewListOpen(false);
            }
          }}
          className="ui-card mx-4 mb-3 flex gap-2 p-2.5"
        >
          <input
            autoFocus
            type="text"
            value={newListName}
            onChange={(e) => setNewListName(e.target.value)}
            placeholder="New watchlist name..."
            className="flex-1 min-w-0 rounded-xl border border-transparent bg-fill px-3 py-2 text-sm text-ink"
          />
          <button type="submit" className="rounded-xl bg-accent px-4 py-2 text-[13px] font-semibold text-white">
            Create
          </button>
        </form>
      )}

      <div ref={listScroll} className="flex-1 overflow-y-auto overscroll-contain px-4 pb-5 pt-1 space-y-5">
        {arranging && (
          <ArrangeList
            items={watchlist}
            scrollRef={listScroll}
            onMove={(key, toIndex) => onReorderWatchlist(moveWatchlistItem(watchlist, key, toIndex))}
          />
        )}
        {!arranging && grouped.map(([section, items]) => (
          <section key={section}>
            <h2 className="ui-section">{section}</h2>
            <div className="ui-group" style={{ '--row-inset': '66px', ...(drag ? { overflow: 'visible' } : {}) } as React.CSSProperties}>
              {items.map((item) => {
                const wlKey = watchKey(item);
                const dragging = drag?.key === wlKey;
                const idx = drag ? watchlist.findIndex((w) => watchKey(w) === wlKey) : -1;
                let shift = 0;
                if (drag && !dragging) {
                  if (drag.from < drag.to && idx > drag.from && idx <= drag.to) shift = -drag.h;
                  if (drag.from > drag.to && idx >= drag.to && idx < drag.from) shift = drag.h;
                }
                const q = quotes[`${item.provider}:${item.symbol}`];
                const pct = q?.changePct ?? 0;
                const isActive = activeSlot.provider === item.provider && activeSlot.symbol === item.symbol;
                return (
                  <div
                    key={wlKey}
                    data-wl-key={wlKey}
                    className={`ui-swipe no-scrollbar ${dragging ? 'relative z-20 rounded-2xl bg-surface shadow-2xl' : ''}`}
                    style={{
                      transform: dragging ? `translateY(${drag!.dy}px) scale(1.02)` : shift ? `translateY(${shift}px)` : undefined,
                      transition: dragging ? 'none' : drag ? 'transform 170ms ease' : undefined,
                      touchAction: drag ? 'none' : undefined,
                      userSelect: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none',
                    } as React.CSSProperties}
                    onPointerDown={(e) => startPress(e, wlKey)}
                    onContextMenu={(e) => e.preventDefault()}
                  >
                    <div
                      onClick={() => { if (Date.now() < clickBlockedUntil.current) return; onOpenSymbolDetail(item, q?.price); }}
                      className={`ui-swipe-main flex items-center gap-3 py-2.5 pl-3.5 pr-3.5 active:bg-fill ${
                        isActive ? 'bg-accent/[0.07]' : ''
                      }`}
                    >
                      <div className="relative shrink-0">
                        {symbolBadge(item.symbol, item.displayName)}
                        <button
                          type="button"
                          aria-label="Change flag colour"
                          onClick={(e) => {
                            e.stopPropagation();
                            const idx = FLAG_CYCLE.indexOf(item.flag ?? null);
                            onUpdateWatchlistItem(item.provider, item.symbol, {
                              flag: FLAG_CYCLE[(idx + 1) % FLAG_CYCLE.length],
                            });
                          }}
                          className="absolute -bottom-1.5 -right-1.5 grid h-[22px] w-[22px] place-items-center rounded-full bg-surface text-ink-3 shadow-card"
                        >
                          <Flag
                            className="w-3 h-3"
                            style={item.flag ? { color: FLAG_COLORS[item.flag], fill: FLAG_COLORS[item.flag] } : undefined}
                          />
                        </button>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[16px] font-semibold tracking-[-0.01em] text-ink">
                          {tvTicker(item.symbol)}
                        </div>
                        <div className="flex min-w-0 items-center gap-1.5 text-[12px] text-ink-3">
                          <ProviderBadge provider={item.provider} />
                          <span className="truncate">{tvDescription(item.symbol, item.displayName)}</span>
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="text-[17px] leading-tight text-ink">
                          <PriceText price={q?.price} precision={item.precision} />
                        </div>
                        <div className="mt-1">
                          <ChangePill pct={q ? pct : null} text={q ? formatSignedPercent(pct) : '—'} />
                        </div>
                      </div>
                    </div>
                    <div className="ui-swipe-actions">
                      <button
                        type="button"
                        title="Open Chart"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenChartSymbol(item);
                        }}
                        className="flex w-[72px] flex-col items-center justify-center gap-0.5 bg-accent text-[11px] font-semibold text-white"
                      >
                        <CandlestickChart className="w-5 h-5" />
                        Chart
                      </button>
                      <button
                        type="button"
                        title="Remove"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRemoveWatchlistItem(item.provider, item.symbol);
                        }}
                        className="flex w-[72px] flex-col items-center justify-center gap-0.5 bg-[#F23645] text-[11px] font-semibold text-white"
                      >
                        <Trash2 className="w-5 h-5" />
                        Remove
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
};

/* ============================================================================
   2. MOBILE EXPLORE VIEW (LIVE MOVERS, DERIV INDICES/FX/GOLD, HEATMAP, SESSIONS)
============================================================================ */
interface MobileExploreViewProps {
  onSelectSymbol: (sym: Pick<SymbolInfo, 'provider' | 'symbol' | 'displayName' | 'precision'>) => void;
  onOpenSearch: () => void;
}

const FEATURED_DERIV = [
  { symbol: 'OTC_NDX', displayName: 'US Tech 100 (NQ)', precision: 2, category: 'indices' as const },
  { symbol: 'OTC_SPC', displayName: 'US 500 (SPX)', precision: 2, category: 'indices' as const },
  { symbol: 'frxXAUUSD', displayName: 'Gold / USD', precision: 2, category: 'commodities' as const },
  { symbol: 'frxEURUSD', displayName: 'EUR / USD', precision: 5, category: 'forex' as const },
  { symbol: 'R_100', displayName: 'Volatility 100', precision: 2, category: 'synthetics' as const },
];

export const MobileExploreView: React.FC<MobileExploreViewProps> = ({
  onSelectSymbol,
  onOpenSearch,
}) => {
  const [tickers, setTickers] = useState<TickerSnapshot[]>([]);
  const [derivStats, setDerivStats] = useState<
    Record<string, { lastPrice: number; changePercent: number }>
  >({});
  const [loading, setLoading] = useState(false);

  const loadAll = async () => {
    setLoading(true);
    try {
      const bin = await fetchBinance24hTickers().catch(() => []);
      setTickers(bin);
      const entries = await Promise.all(
        FEATURED_DERIV.map(async (f) => {
          const st = await fetchDerivDailyStats(f.symbol);
          return [f.symbol, st] as const;
        })
      );
      const map: Record<string, { lastPrice: number; changePercent: number }> = {};
      for (const [sym, st] of entries) {
        if (st) map[sym] = { lastPrice: st.lastPrice, changePercent: st.changePercent };
      }
      setDerivStats(map);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const gainers = useMemo(
    () => [...tickers].sort((a, b) => b.changePercent24h - a.changePercent24h).slice(0, 6),
    [tickers]
  );
  const losers = useMemo(
    () => [...tickers].sort((a, b) => a.changePercent24h - b.changePercent24h).slice(0, 6),
    [tickers]
  );
  const heat = useMemo(() => tickers.slice(0, 12), [tickers]);

  const now = new Date();
  const utcMin = now.getUTCHours() * 60 + now.getUTCMinutes();
  const isWknd = now.getUTCDay() === 0 || now.getUTCDay() === 6;
  const sessions = [
    { name: 'Sydney', open: !isWknd && (utcMin >= 22 * 60 || utcMin < 7 * 60) },
    { name: 'Tokyo', open: !isWknd && utcMin < 9 * 60 },
    { name: 'London', open: !isWknd && utcMin >= 8 * 60 && utcMin < 16 * 60 + 30 },
    { name: 'New York', open: !isWknd && utcMin >= 13 * 60 + 30 && utcMin < 20 * 60 },
  ];

  return (
    <div className="ui-screen flex-1 flex flex-col overflow-hidden bg-page">
      <header className="flex items-end justify-between px-5 pb-2 pt-[max(0.875rem,env(safe-area-inset-top))] shrink-0">
        <h1 className="ui-title">Explore</h1>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadAll}
            aria-label="Refresh markets"
            className="ui-round"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={onOpenSearch}
            className="h-9 rounded-full bg-accent px-4 text-[13px] font-semibold text-white"
          >
            Search
          </button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto overscroll-contain px-4 pb-5 pt-2 space-y-6">
        {/* Global Market Sessions */}
        <section>
          <div className="ui-section flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-accent" />
            Global Sessions (UTC {now.toISOString().slice(11, 16)})
          </div>
          <div className="grid grid-cols-2 gap-2">
            {sessions.map((s) => (
              <div key={s.name} className="ui-card flex items-center justify-between px-3.5 py-3 !rounded-2xl">
                <span className="text-xs font-semibold text-ink">{s.name}</span>
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${s.open ? 'bg-[#089981]/15 text-[#089981]' : 'bg-fill text-ink-3'}`}>
                  {s.open ? '● Open' : 'Closed'}
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* Deriv Forex, Gold, NQ & Synthetics Snapshot */}
        <section>
          <div className="ui-section">
            Indices (NQ / SPX), Gold, Forex & Synthetics
          </div>
          <div className="-mx-4 -my-3 flex gap-2.5 overflow-x-auto no-scrollbar px-4 py-3">
            {FEATURED_DERIV.map((f) => {
              const st = derivStats[f.symbol];
              const pct = st?.changePercent ?? 0;
              return (
                <button
                  key={f.symbol}
                  type="button"
                  onClick={() =>
                    onSelectSymbol({
                      provider: 'deriv',
                      symbol: f.symbol,
                      displayName: f.displayName,
                      precision: f.precision,
                    })
                  }
                  className="ui-card shrink-0 w-40 p-3.5 text-left"
                >
                  <div className="text-xs font-bold text-ink truncate">{f.displayName}</div>
                  <div className="text-[10.5px] text-ink-3 mb-1.5">{tvTicker(f.symbol)}</div>
                  <div className="text-sm font-mono-tabular font-bold text-ink">
                    {st ? formatPrice(st.lastPrice, f.precision) : '—'}
                  </div>
                  <div className={`text-[11px] font-mono-tabular font-semibold ${pct >= 0 ? 'text-[#089981]' : 'text-[#F23645]'}`}>
                    {st ? formatSignedPercent(pct) : 'Loading…'}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Live Crypto Heatmap */}
        <section>
          <div className="ui-section">
            24h Crypto Volume Heatmap
          </div>
          <div className="ui-card grid grid-cols-3 gap-1.5 p-1.5">
            {heat.map((c) => {
              const pct = c.changePercent24h;
              const bg =
                pct >= 4 ? 'bg-[#089981]' : pct > 0 ? 'bg-[#089981]/80' : pct <= -4 ? 'bg-[#F23645]' : 'bg-[#F23645]/80';
              return (
                <button
                  key={c.symbol}
                  type="button"
                  onClick={() => onSelectSymbol(c)}
                  className={`${bg} text-white rounded-2xl min-h-[70px] p-2.5 flex flex-col items-center justify-center text-center`}
                >
                  <span className="text-xs font-bold">{c.symbol.replace('USDT', '')}</span>
                  <span className="text-[11px] font-mono-tabular">{formatSignedPercent(pct)}</span>
                  <span className="text-[9.5px] font-mono-tabular opacity-80">${formatCompactNumber(c.quoteVolume24h)}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Live Top Gainers & Losers */}
        <section className="grid grid-cols-1 gap-4">
          <div className="ui-card overflow-hidden">
            <div className="px-4 pb-1.5 pt-3.5 flex items-center gap-1.5 text-[13px] font-bold text-[#089981]">
              <TrendingUp className="w-4 h-4" /> Top 24h Gainers
            </div>
            <div className="divide-y divide-line">
              {gainers.map((g) => (
                <button
                  key={g.symbol}
                  type="button"
                  onClick={() => onSelectSymbol(g)}
                  className="w-full flex items-center justify-between px-4 py-3 text-[13.5px] active:bg-fill"
                >
                  <span className="font-semibold text-ink">{g.displayName}</span>
                  <div className="text-right font-mono-tabular">
                    <span className="text-ink mr-2">{formatPrice(g.lastPrice, g.precision)}</span>
                    <span className="text-[#089981] font-semibold">{formatSignedPercent(g.changePercent24h)}</span>
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="ui-card overflow-hidden">
            <div className="px-4 pb-1.5 pt-3.5 flex items-center gap-1.5 text-[13px] font-bold text-[#F23645]">
              <TrendingDown className="w-4 h-4" /> Top 24h Losers
            </div>
            <div className="divide-y divide-line">
              {losers.map((g) => (
                <button
                  key={g.symbol}
                  type="button"
                  onClick={() => onSelectSymbol(g)}
                  className="w-full flex items-center justify-between px-4 py-3 text-[13.5px] active:bg-fill"
                >
                  <span className="font-semibold text-ink">{g.displayName}</span>
                  <div className="text-right font-mono-tabular">
                    <span className="text-ink mr-2">{formatPrice(g.lastPrice, g.precision)}</span>
                    <span className="text-[#F23645] font-semibold">{formatSignedPercent(g.changePercent24h)}</span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};

/* ============================================================================
   3. MOBILE IDEAS & SCRIPTS VIEW (LOCAL REAL SNAPSHOTS & SCRIPTS)
============================================================================ */
interface MobileCommunityViewProps {
  activeSlot: ChartSlotConfig;
  currentPrice: number;
  publishedIdeas: PublishedIdea[];
  customScripts: CustomScript[];
  onPublishIdea: (idea: Omit<PublishedIdea, 'id' | 'createdAt'>) => void;
  onLoadIdeaSetup: (idea: PublishedIdea) => void;
  onDeleteIdea: (id: string) => void;
  onToggleScript: (scriptId: string) => void;
}

export const MobileCommunityView: React.FC<MobileCommunityViewProps> = ({
  activeSlot,
  currentPrice,
  publishedIdeas,
  customScripts,
  onPublishIdea,
  onLoadIdeaSetup,
  onDeleteIdea,
  onToggleScript,
}) => {
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [bias, setBias] = useState<'long' | 'short' | 'neutral'>('long');

  return (
    <div className="ui-screen flex-1 flex flex-col overflow-hidden bg-page">
      <header className="px-5 pb-2 pt-[max(0.875rem,env(safe-area-inset-top))] shrink-0">
        <h1 className="ui-title">Trade Ideas</h1>
        <p className="text-[12px] text-ink-3">
          Save annotated chart setups & toggle your Pine scripts
        </p>
      </header>

      <div className="flex-1 overflow-y-auto overscroll-contain px-4 pb-5 pt-2 space-y-6">
        {/* Publish Snapshot Idea Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!title.trim()) return;
            onPublishIdea({
              title: title.trim(),
              notes: notes.trim(),
              bias,
              provider: activeSlot.provider,
              symbol: activeSlot.symbol,
              displayName: activeSlot.displayName,
              timeframe: activeSlot.timeframe,
              entryPrice: currentPrice,
              indicators: activeSlot.indicators.map((i) => i.name),
              drawingsCount: activeSlot.drawings.length,
              snapshotSlot: JSON.parse(JSON.stringify(activeSlot)),
            });
            setTitle('');
            setNotes('');
          }}
          className="ui-card p-4 space-y-3"
        >
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-ink">
              Save Current Chart Setup ({activeSlot.displayName} · {activeSlot.timeframe})
            </span>
            <span className="font-mono-tabular text-slate-500">
              {currentPrice > 0 ? formatPrice(currentPrice, activeSlot.precision) : ''}
            </span>
          </div>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Setup title (e.g. NQ Liquidity Sweep Long)..."
            className="w-full rounded-xl border border-transparent bg-fill px-3.5 py-2.5 text-xs text-ink"
          />
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Entry rationale, invalidation, key levels..."
            className="w-full resize-none rounded-xl border border-transparent bg-fill px-3.5 py-2.5 text-xs text-ink"
          />
          <div className="flex items-center justify-between gap-2">
            <div className="flex gap-1 rounded-xl bg-fill p-1">
              {(['long', 'short', 'neutral'] as const).map((b) => (
                <button
                  key={b}
                  type="button"
                  onClick={() => setBias(b)}
                  className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold capitalize ${
                    bias === b
                      ? b === 'long'
                        ? 'bg-[#089981] text-white'
                        : b === 'short'
                        ? 'bg-[#F23645] text-white'
                        : 'bg-slate-600 text-white'
                      : 'text-ink-2'
                  }`}
                >
                  {b}
                </button>
              ))}
            </div>
            <button
              type="submit"
              disabled={!title.trim()}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-accent text-white text-xs font-semibold disabled:opacity-40"
            >
              <Send className="w-3.5 h-3.5" /> Save Setup
            </button>
          </div>
        </form>

        {/* Saved Setups */}
        <section className="space-y-2.5">
          <div className="ui-section">
            Saved Chart Setups ({publishedIdeas.length})
          </div>
          {publishedIdeas.length === 0 ? (
            <div className="ui-card px-6 py-8 text-center text-xs text-ink-3">
              Save your chart drawings & indicators above to build a reusable playbook.
            </div>
          ) : (
            publishedIdeas.map((idea) => (
              <div
                key={idea.id}
                className="ui-card p-4 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${
                          idea.bias === 'long'
                            ? 'bg-[#089981]/15 text-[#089981]'
                            : idea.bias === 'short'
                            ? 'bg-[#F23645]/15 text-[#F23645]'
                            : 'bg-slate-500/15 text-ink-3'
                        }`}
                      >
                        {idea.bias}
                      </span>
                      <span className="text-xs font-bold text-ink">{idea.title}</span>
                    </div>
                    <div className="text-[11px] text-ink-3 mt-0.5">
                      {idea.displayName} · {idea.timeframe} · {idea.drawingsCount} drawings · {idea.indicators.length} studies
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteIdea(idea.id)}
                    className="p-1 text-ink-3 hover:text-[#F23645]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                {idea.notes && <p className="text-xs text-ink">{idea.notes}</p>}
                <button
                  type="button"
                  onClick={() => onLoadIdeaSetup(idea)}
                  className="w-full py-2 rounded-xl bg-accent/10 text-accent text-xs font-semibold hover:bg-accent hover:text-white transition-colors"
                >
                  Load Setup onto Chart
                </button>
              </div>
            ))
          )}
        </section>

        {/* Custom Pine Scripts */}
        <section className="space-y-2">
          <div className="ui-section">
            Pine Script Library
          </div>
          {customScripts.map((sc) => {
            const on = sc.enabledOnSlots.includes(activeSlot.id);
            return (
              <div
                key={sc.id}
                onClick={() => onToggleScript(sc.id)}
                className="ui-card flex items-center justify-between !rounded-2xl p-3.5 cursor-pointer active:bg-fill"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="ui-tile" style={{ '--tile': '#8e5cf7' } as React.CSSProperties}>
                    <Code2 className="w-4 h-4" />
                  </span>
                  <span className="text-xs font-semibold text-ink truncate">{sc.name}</span>
                </div>
                <span className={`rounded-full px-3 py-1 text-xs font-semibold ${on ? 'bg-[#089981]/15 text-[#089981]' : 'bg-accent/10 text-accent'}`}>
                  {on ? 'Active' : 'Apply'}
                </span>
              </div>
            );
          })}
        </section>
      </div>
    </div>
  );
};

/* ============================================================================
   4. MOBILE MENU VIEW
============================================================================ */
interface MobileMenuViewProps {
  isDark: boolean;
  paperAccount: PaperAccountState;
  latestPrices: Record<string, number>;
  accountLabel?: string;
  markPriceForPosition?: (p: PaperPosition) => number;
  onToggleTheme: () => void;
  onOpenSettings: () => void;
  onOpenIndicators: () => void;
  onOpenAlerts: () => void;
  onOpenPaperTrading: () => void;
  onOpenPineEditor: () => void;
  onOpenScreener: () => void;
  onOpenHeatmap: () => void;
  onToggleReplay: () => void;
  onOpenHistory?: () => void;
  onExportWorkspace: () => void;
  onImportWorkspace: (file: File) => void;
}

export const MobileMenuView: React.FC<MobileMenuViewProps> = ({
  isDark,
  paperAccount,
  latestPrices,
  accountLabel,
  markPriceForPosition,
  onToggleTheme,
  onOpenSettings,
  onOpenIndicators,
  onOpenAlerts,
  onOpenPaperTrading,
  onOpenPineEditor,
  onOpenScreener,
  onOpenHeatmap,
  onToggleReplay,
  onOpenHistory,
  onExportWorkspace,
  onImportWorkspace,
}) => {
  const unreal = paperAccount.positions.reduce((acc, p) => {
    const m = markPriceForPosition ? markPriceForPosition(p) : latestPrices[`${p.provider}:${p.symbol}`] || p.entryPrice;
    return acc + (p.side === 'long' ? m - p.entryPrice : p.entryPrice - m) * p.qty;
  }, 0);
  const equity = paperAccount.balance + unreal;

  const row = (label: string, color: string, Icon: typeof Wallet, action: () => void) => ({ label, color, Icon, action });
  const groups = [
    {
      title: 'Trade',
      rows: [
        row('Paper Trading Ticket', '#089981', Wallet, onOpenPaperTrading),
        row('Alerts Manager', '#ff9500', Bell, onOpenAlerts),
        row('Bar Replay Simulator', '#0a84ff', PlayCircle, onToggleReplay),
      ],
    },
    {
      title: 'Analyse',
      rows: [
        row('Indicators & Templates', '#5e5ce6', Activity, onOpenIndicators),
        row('Pine Editor & Strategy Tester', '#8e5cf7', Code2, onOpenPineEditor),
        row('Multi-Market Screener', '#0891b2', BarChart3, onOpenScreener),
        row('Crypto Volume Heatmap', '#e11d48', Grid, onOpenHeatmap),
        ...(onOpenHistory ? [row('Historical Data (years of candles)', '#0a84ff', Database, onOpenHistory)] : []),
      ],
    },
    { title: 'App', rows: [row('Chart Settings', '#8e8e93', Settings, onOpenSettings)] },
  ];

  return (
    <div className="ui-screen flex-1 flex flex-col overflow-y-auto overscroll-contain bg-page px-4 pb-6 space-y-5">
      <h1 className="ui-title shrink-0 px-1 pt-[max(0.875rem,env(safe-area-inset-top))]">Workspace</h1>

      {/* Paper Broker Balance Card */}
      <button
        type="button"
        onClick={onOpenPaperTrading}
        className="ui-equity block shrink-0 rounded-[24px] p-5 text-left text-white"
      >
        <div className="text-[13px] font-medium opacity-80">{accountLabel || 'Paper Trading Equity'}</div>
        <div className="mt-1 text-[32px] font-bold leading-none tracking-tight tabular-nums">{formatCurrency(equity)}</div>
        <div className="mt-4 flex items-center justify-between text-[12.5px] tabular-nums">
          <span className="rounded-full bg-white/[0.18] px-2.5 py-1 font-semibold">Open P&L: {unreal >= 0 ? '+' : ''}{formatCurrency(unreal)}</span>
          <span className="opacity-85">{paperAccount.positions.length} open positions →</span>
        </div>
      </button>

      {/* Appearance */}
      <section>
        <h2 className="ui-section">Appearance</h2>
        <div className="ui-seg" role="group" aria-label="Appearance">
          <button type="button" aria-pressed={!isDark} onClick={() => isDark && onToggleTheme()} className="flex items-center justify-center gap-1.5">
            <Sun className="w-4 h-4" /> Light
          </button>
          <button type="button" aria-pressed={isDark} onClick={() => !isDark && onToggleTheme()} className="flex items-center justify-center gap-1.5">
            <Moon className="w-4 h-4" /> Dark
          </button>
        </div>
      </section>

      {groups.map((g) => (
        <section key={g.title}>
          <h2 className="ui-section">{g.title}</h2>
          <div className="ui-group">
            {g.rows.map(({ label, color, Icon, action }) => (
              <button key={label} type="button" onClick={action} className="flex w-full items-center gap-3 px-3.5 py-3 text-left active:bg-fill">
                <span className="ui-tile" style={{ '--tile': color } as React.CSSProperties}>
                  <Icon className="w-[17px] h-[17px]" />
                </span>
                <span className="flex-1 text-[15.5px] font-medium text-ink">{label}</span>
                <ChevronRight className="w-4 h-4 text-ink-3" />
              </button>
            ))}
          </div>
        </section>
      ))}

      <CloudSyncCard />

      {/* Export / Import */}
      <section>
        <h2 className="ui-section">Backup</h2>
        <div className="grid grid-cols-2 gap-2.5">
          <button type="button" onClick={onExportWorkspace} className="ui-card flex items-center justify-center gap-2 !rounded-2xl py-3.5 text-[13.5px] font-semibold text-accent">
            <Download className="w-4 h-4" /> Export JSON
          </button>
          <label className="ui-card flex items-center justify-center gap-2 !rounded-2xl py-3.5 text-[13.5px] font-semibold text-accent cursor-pointer">
            <Upload className="w-4 h-4" /> Import JSON
            <input
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onImportWorkspace(f);
                e.target.value = '';
              }}
            />
          </label>
        </div>
      </section>
    </div>
  );
};
