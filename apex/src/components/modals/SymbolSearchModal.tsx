import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, Calculator, Check, Plus, RefreshCw, Search, X } from 'lucide-react';
import type { SymbolInfo, WatchlistItem } from '../../types/trading';
import { fetchBinanceSymbols, fetchBinanceTradFiSymbols } from '../../services/binanceApi';
import { BYBIT_TRADFI_GROUPS, fetchBybitSymbols, fetchBybitTradFiSymbols } from '../../services/bybitApi';
import { fetchDerivSymbols, hasLiveDerivSymbols } from '../../services/derivApi';
import { BROKERS, fetchBrokerStatus, fetchBrokerSymbols, providerLabel, searchBrokerSymbols, type BrokerId, type BrokerStatus } from '../../services/brokerApi';
import { ProviderBadge } from '../ui/ProviderBadge';
import { inferProviderForToken, parseFormulaExpression } from '../../hooks/useChartData';
import { tvDescription, tvSearchText, tvTicker } from '../../utils/symbolNames';

/** Rows added each time the list is scrolled to its end. */
const PAGE_SIZE = 120;

const PRIORITY = [
  'BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'OTC_NDX', 'OTC_SPC', 'OTC_DJI', 'frxXAUUSD', 'frxXAGUSD',
  'frxEURUSD', 'frxGBPUSD', 'frxUSDJPY', 'R_100', 'R_75', '1HZ100V', 'BOOM1000', 'CRASH1000',
  'BNBUSDT', 'XRPUSDT',
];

/** Favourites first, then every Deriv market, then Binance (USDT pairs before the rest). */
function sortSymbols(list: SymbolInfo[]): SymbolInfo[] {
  const rank = (s: SymbolInfo) => {
    const i = PRIORITY.indexOf(s.symbol);
    if (i !== -1) return i;
    if (s.provider === 'deriv') return 100;
    return s.quoteAsset === 'USDT' ? 101 : 102;
  };
  return [...list].sort((a, b) => rank(a) - rank(b) || a.symbol.localeCompare(b.symbol));
}

interface SymbolSearchModalProps {
  open: boolean;
  mode: 'switch' | 'compare' | 'watchlist';
  watchlist: WatchlistItem[];
  onClose: () => void;
  onSelect: (sym: SymbolInfo) => void;
  onToggleWatchlist: (sym: SymbolInfo) => void;
}

const FORMULA_EXAMPLES = [
  { expr: '=BTCUSDT/ETHUSDT', label: 'BTC / ETH Ratio' },
  { expr: '=frxXAUUSD/frxXAGUSD', label: 'Gold / Silver Ratio' },
  { expr: '=OTC_NDX/OTC_SPC', label: 'NQ / S&P 500 Spread Ratio' },
  { expr: '=1/frxEURUSD', label: 'USD / EUR Inverse' },
];

export const SymbolSearchModal: React.FC<SymbolSearchModalProps> = ({
  open,
  mode,
  watchlist,
  onClose,
  onSelect,
  onToggleWatchlist,
}) => {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<
    'all' | 'deriv' | 'binancefx' | 'bybit' | 'bybittf' | BrokerId | 'crypto' | 'forex' | 'commodities' | 'indices' | 'stocks' | 'synthetics'
  >('all');
  const [brokerStatus, setBrokerStatus] = useState<Partial<Record<BrokerId, BrokerStatus>>>({});
  const [brokerSymbols, setBrokerSymbols] = useState<Partial<Record<BrokerId, SymbolInfo[]>>>({});
  const [brokerErr, setBrokerErr] = useState<Partial<Record<BrokerId, string>>>({});
  const [loadingBroker, setLoadingBroker] = useState(false);
  const [binanceSymbols, setBinanceSymbols] = useState<SymbolInfo[]>([]);
  const [derivSymbols, setDerivSymbols] = useState<SymbolInfo[]>([]);
  const [derivLive, setDerivLive] = useState(hasLiveDerivSymbols);
  const [loadingDeriv, setLoadingDeriv] = useState(false);
  const [loadingBinance, setLoadingBinance] = useState(false);
  const [tradFiSymbols, setTradFiSymbols] = useState<SymbolInfo[]>([]);
  const [tradFiErr, setTradFiErr] = useState('');
  const [bybitSymbols, setBybitSymbols] = useState<SymbolInfo[]>([]);
  const [bybitErr, setBybitErr] = useState('');
  const [bybitTfSymbols, setBybitTfSymbols] = useState<SymbolInfo[]>([]);
  const [bybitTfErr, setBybitTfErr] = useState('');
  const [bybitTfGroup, setBybitTfGroup] = useState<string>('all');
  const [loadingBybit, setLoadingBybit] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const loading = loadingDeriv || loadingBinance || loadingBroker || loadingBybit;

  useEffect(() => {
    if (open) setQuery('');
  }, [open]);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [query, filter, open]);

  // The two lists load separately, so a slow provider never hides the other one.
  const loadDeriv = useCallback(() => {
    setLoadingDeriv(true);
    fetchDerivSymbols()
      .then((list) => {
        setDerivSymbols(list);
        setDerivLive(hasLiveDerivSymbols());
      })
      .catch(() => setDerivLive(false))
      .finally(() => setLoadingDeriv(false));
  }, []);

  useEffect(() => {
    if (!open) return;
    loadDeriv();
  }, [open, loadDeriv]);

  useEffect(() => {
    if (!open || binanceSymbols.length > 0) return;
    setLoadingBinance(true);
    fetchBinanceSymbols()
      .then(setBinanceSymbols)
      .catch(() => {})
      .finally(() => setLoadingBinance(false));
  }, [open, binanceSymbols.length]);

  // Binance TradFi (gold, silver, oil, US ETFs and stocks): public Binance Futures data, no key needed.
  useEffect(() => {
    if (!open || tradFiSymbols.length > 0) return;
    fetchBinanceTradFiSymbols()
      .then((l) => { setTradFiSymbols(l); setTradFiErr(l.length ? '' : 'Binance returned no TradFi contracts.'); })
      .catch((e) => setTradFiErr(e?.message || 'Could not reach Binance Futures.'));
  }, [open, tradFiSymbols.length]);

  // Bybit (public market data, no key): crypto markets and the TradFi list load separately so one failing never hides the other.
  useEffect(() => {
    if (!open || bybitSymbols.length > 0) return;
    setLoadingBybit(true);
    fetchBybitSymbols()
      .then((l) => { setBybitSymbols(l); setBybitErr(l.length ? '' : 'Bybit returned no markets.'); })
      .catch((e) => setBybitErr(e?.message || 'Could not reach Bybit.'))
      .finally(() => setLoadingBybit(false));
  }, [open, bybitSymbols.length]);

  useEffect(() => {
    if (!open || bybitTfSymbols.length > 0) return;
    fetchBybitTradFiSymbols()
      .then((l) => { setBybitTfSymbols(l); setBybitTfErr(l.length ? '' : 'Bybit returned no TradFi contracts.'); })
      .catch((e) => setBybitTfErr(e?.message || 'Could not reach Bybit.'));
  }, [open, bybitTfSymbols.length]);

  // Broker feeds (Pepperstone, IC Markets, Capital.com, FXCM): ask the server which ones are set up, then load their symbols.
  useEffect(() => {
    if (!open) return;
    let alive = true;
    setLoadingBroker(true);
    fetchBrokerStatus()
      .then(async (st) => {
        if (!alive) return;
        setBrokerStatus(st);
        await Promise.all(
          BROKERS.filter((b) => st[b.id]?.configured).map(async (b) => {
            try {
              const list = await fetchBrokerSymbols(b.id);
              if (alive) { setBrokerSymbols((p) => ({ ...p, [b.id]: list })); setBrokerErr((p) => ({ ...p, [b.id]: '' })); }
            } catch (e: any) {
              if (alive) setBrokerErr((p) => ({ ...p, [b.id]: e?.message || String(e) }));
            }
          })
        );
      })
      .catch(() => {})
      .finally(() => { if (alive) setLoadingBroker(false); });
    return () => { alive = false; };
  }, [open]);

  // Capital.com has thousands of markets: whatever the typed text matches is also searched at Capital.com itself,
  // so a market missing from the downloaded list can still be found and added.
  const capitalReady = !!brokerStatus.capital?.configured;
  useEffect(() => {
    const q = query.trim();
    if (!open || !capitalReady || q.length < 2 || q.startsWith('=')) return;
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => {
      searchBrokerSymbols('capital', q, ctrl.signal)
        .then((found) => {
          if (!found.length) return;
          setBrokerSymbols((prev) => {
            const have = new Set((prev.capital || []).map((x) => x.symbol));
            const extra = found.filter((x) => !have.has(x.symbol));
            return extra.length ? { ...prev, capital: [...(prev.capital || []), ...extra] } : prev;
          });
        })
        .catch(() => { /* the downloaded list still works */ });
    }, 350);
    return () => { window.clearTimeout(timer); ctrl.abort(); };
  }, [open, query, capitalReady]);

  const symbols = useMemo(
    () => sortSymbols([...derivSymbols, ...binanceSymbols, ...tradFiSymbols, ...bybitSymbols, ...bybitTfSymbols, ...Object.values(brokerSymbols).flat().filter(Boolean) as SymbolInfo[]]),
    [derivSymbols, binanceSymbols, tradFiSymbols, bybitSymbols, bybitTfSymbols, brokerSymbols]
  );

  const parsedFormula = useMemo(() => {
    if (!query.trim().startsWith('=')) return null;
    return parseFormulaExpression(query);
  }, [query]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.startsWith('=')) return [];
    return symbols.filter((s) => {
        if (filter === 'deriv' || filter === 'binancefx' || filter === 'bybit' || filter === 'bybittf' || BROKERS.some((b) => b.id === filter)) {
          if (s.provider !== filter) return false;
          if (filter === 'bybittf' && bybitTfGroup !== 'all' && s.submarketDisplay !== bybitTfGroup) return false;
        } else if (filter !== 'all' && s.category !== filter) return false;
        if (!q) return true;
        return (
          s.symbol.toLowerCase().includes(q) ||
          tvSearchText(s.symbol).includes(q) ||
          s.displayName.toLowerCase().includes(q) ||
          (s.marketDisplay || '').toLowerCase().includes(q) ||
          (s.submarketDisplay || '').toLowerCase().includes(q) ||
          (s.aliases || []).some((al) => al.toLowerCase().includes(q))
        );
      });
  }, [symbols, query, filter, bybitTfGroup]);

  const openFormula = (expr: string) => {
    const clean = expr.startsWith('=') ? expr.replace(/\s+/g, '') : `=${expr.replace(/\s+/g, '')}`;
    const pf = parseFormulaExpression(clean);
    if (!pf) return;
    const lhsProvider = inferProviderForToken(pf.lhs);
    onSelect({
      symbol: clean,
      displayName: clean.slice(1),
      provider: lhsProvider,
      category: lhsProvider === 'binance' ? 'crypto' : 'indices',
      precision: 4,
      marketDisplay: 'Spread Formula',
      isFormula: true,
    });
    onClose();
  };

  const title =
    mode === 'compare' ? 'Compare symbol' : mode === 'watchlist' ? 'Add to watchlist' : 'Symbol Search';

  const avatar = (sym: SymbolInfo) => {
    const palette = ['#F7931A', '#2962FF', '#089981', '#7C3AED', '#E11D48', '#0891B2', '#D97706', '#4F46E5'];
    let h = 0;
    for (const ch of sym.symbol) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const base = tvTicker(sym.symbol)
      ;
    const label = base.slice(0, base.length > 3 ? 3 : base.length).toUpperCase();
    return (
      <span
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white shadow-sm"
        style={{ background: `linear-gradient(135deg, ${palette[h % palette.length]}, ${palette[(h + 3) % palette.length]})` }}
      >
        {label}
      </span>
    );
  };

  const tabs = [
    { id: 'all', label: 'All' },
    { id: 'deriv', label: 'Deriv' },
    { id: 'binancefx', label: 'Binance TradFi' },
    { id: 'bybit', label: 'Bybit' },
    { id: 'bybittf', label: 'Bybit TradFi' },
    ...BROKERS.map((b) => ({ id: b.id, label: b.label })),
    { id: 'crypto', label: 'Crypto' },
    { id: 'forex', label: 'Forex' },
    { id: 'commodities', label: 'Commodities' },
    { id: 'indices', label: 'Indices' },
    { id: 'stocks', label: 'Stocks' },
    { id: 'synthetics', label: 'Synthetics' },
  ] as const;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="ui-scrim fixed inset-0 z-50 flex items-stretch justify-center min-[600px]:items-start min-[600px]:p-4 min-[600px]:pt-14"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
        >
          <motion.div
            onClick={(e) => e.stopPropagation()}
            initial={{ y: 24, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 24, opacity: 0 }}
            transition={{ type: 'spring', damping: 30, stiffness: 320 }}
            className="ui-sheet ui-sheet-full flex w-full flex-col bg-surface min-[600px]:max-h-[80vh] min-[600px]:max-w-2xl"
          >
            {/* Header & Search bar */}
            <div data-sheet-handle className="px-4 pt-4 pb-2">
              <div className="flex items-center justify-between mb-3 px-1">
                <span className="font-display text-[20px] font-bold tracking-tight text-ink">{title}</span>
                <button type="button" data-sheet-close onClick={onClose} aria-label="Close" className="ui-close">
                  <X className="w-4 h-4" strokeWidth={2.6} />
                </button>
              </div>
              <div className="flex items-center gap-2">
                <button type="button" onClick={onClose} aria-label="Back" className="min-[600px]:hidden rounded-full p-2 text-ink active:scale-90 transition-transform">
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <div className="flex flex-1 items-center gap-2 rounded-2xl bg-fill px-3.5 py-2.5 ring-1 ring-inset ring-transparent focus-within:ring-accent/50">
                  <Search className="w-[18px] h-[18px] text-ink-3 shrink-0" />
                  <input
                    autoFocus
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && parsedFormula) {
                        openFormula(query);
                      }
                    }}
                    placeholder="Search symbols, or =A/B for math"
                    className="ui-bare min-w-0 flex-1 bg-transparent text-[14.5px] text-ink outline-none placeholder:text-ink-2"
                  />
                  {loading ? (
                    <RefreshCw className="w-4 h-4 animate-spin text-accent" />
                  ) : (
                    query && (
                      <button type="button" aria-label="Clear" onClick={() => setQuery('')}>
                        <X className="w-4 h-4 text-ink-3" />
                      </button>
                    )
                  )}
                </div>
              </div>
            </div>

            {/* Category tabs */}
            <div className="no-scrollbar flex gap-1.5 overflow-x-auto px-4 pb-2.5 pt-0.5">
              {tabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setFilter(t.id)}
                  className={`shrink-0 rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-all duration-150 ${
                    filter === t.id
                      ? 'bg-accent text-white'
                      : 'text-ink-2 hover:bg-fill'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* Bybit TradFi groups */}
            {filter === 'bybittf' && (
              <div className="no-scrollbar flex gap-1.5 overflow-x-auto px-4 pb-2.5">
                {['all', ...BYBIT_TRADFI_GROUPS].map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setBybitTfGroup(g)}
                    className={`shrink-0 rounded-full px-3 py-1 text-[12px] font-medium transition-all duration-150 ${
                      bybitTfGroup === g ? 'bg-ink text-surface' : 'bg-fill text-ink-2'
                    }`}
                  >
                    {g === 'all' ? 'All TradFi' : g}
                  </button>
                ))}
              </div>
            )}

            {/* Formula builder or Symbol Results */}
            <div
              className="flex-1 overflow-y-auto overscroll-contain border-t border-line"
              onScroll={(e) => {
                const el = e.currentTarget;
                if (
                  el.scrollHeight - el.scrollTop - el.clientHeight < 600 &&
                  visibleCount < filtered.length
                ) {
                  setVisibleCount((n) => n + PAGE_SIZE);
                }
              }}
            >
              {!derivLive && !loadingDeriv && !query.startsWith('=') && (
                <div className="flex items-center justify-between gap-3 bg-amber-500/10 px-4 py-2 text-[12px] text-amber-600 dark:text-amber-400">
                  <span>Deriv's full market list did not load. Showing a short built-in list.</span>
                  <button type="button" onClick={loadDeriv} className="shrink-0 font-semibold underline">
                    Retry
                  </button>
                </div>
              )}
              {query.trim().startsWith('=') ? (
                <div className="p-4 space-y-4">
                  <div className="rounded-2xl border border-accent/30 bg-accent/5 p-4 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-full bg-accent/15 text-accent flex items-center justify-center shrink-0">
                        <Calculator className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-ink truncate font-mono-tabular">
                          {parsedFormula ? `${parsedFormula.lhs} ${parsedFormula.op} ${parsedFormula.rhs}` : 'Type formula: =SYMBOL1 / SYMBOL2'}
                        </div>
                        <div className="text-xs text-ink-2">
                          Supports +, -, *, / across Binance & Deriv feeds or constants
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={!parsedFormula || mode !== 'switch'}
                      onClick={() => openFormula(query)}
                      className="px-4 py-2 rounded-xl bg-accent text-white text-xs font-semibold disabled:opacity-40 shrink-0"
                    >
                      Open Spread Chart
                    </button>
                  </div>

                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-ink-3 mb-2">
                      Popular Ratio & Spread Formulas
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {FORMULA_EXAMPLES.map((ex) => (
                        <button
                          key={ex.expr}
                          type="button"
                          onClick={() => openFormula(ex.expr)}
                          className="flex items-center justify-between p-3 rounded-xl border border-line hover:border-accent text-left"
                        >
                          <div>
                            <div className="text-xs font-mono-tabular font-semibold text-ink">
                              {ex.expr}
                            </div>
                            <div className="text-[11px] text-ink-2">{ex.label}</div>
                          </div>
                          <Plus className="w-4 h-4 text-accent" />
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : filtered.length === 0 ? (
                <div className="py-16 text-center text-sm text-ink-2 px-4">
                  {filter === 'bybit' ? (
                    bybitErr ? `Bybit could not load: ${bybitErr} Bybit may be blocked on this network; try again or switch network.`
                    : 'Loading Bybit markets…'
                  ) : filter === 'bybittf' ? (
                    bybitTfErr ? `Bybit TradFi could not load: ${bybitTfErr} Bybit may be blocked on this network; try again or switch network.`
                    : bybitTfSymbols.length ? 'No matching TradFi contracts in this group.' : 'Loading Bybit TradFi contracts…'
                  ) : filter === 'binancefx' ? (
                    tradFiErr ? `Binance TradFi could not load: ${tradFiErr} Binance may be blocked on this network; try again or switch network.`
                    : 'Loading Binance TradFi contracts…'
                  ) : BROKERS.some((b) => b.id === filter) ? (() => {
                    const id = filter as BrokerId;
                    const st = brokerStatus[id];
                    if (loading && !st) return 'Checking the broker connection…';
                    if (st && !st.configured) return `${providerLabel(id)} is not connected yet. Missing in the server secrets: ${(st.missing || []).join(', ')}. See BROKERS_SETUP.md.`;
                    if (brokerErr[id]) return `${providerLabel(id)} could not load its symbols: ${brokerErr[id]}`;
                    return loading ? `Loading ${providerLabel(id)} symbols…` : 'No matching symbols found.';
                  })() : loading
                    ? 'Loading live instruments from Binance, Deriv & your brokers…'
                    : 'No matching symbols found. Try NQ, Gold, EURUSD, Volatility 100, or start with = for math.'}
                </div>
              ) : (
                filtered.slice(0, visibleCount).map((s) => {
                  const inList = watchlist.some((w) => w.provider === s.provider && w.symbol === s.symbol);
                  const isClosed = s.exchangeIsOpen === false;
                  return (
                    <div
                      key={`${s.provider}:${s.symbol}`}
                      onClick={() => {
                        onSelect(s);
                        onClose();
                      }}
                      className="flex cursor-pointer items-center gap-3 px-4 py-2.5 transition-colors active:bg-fill min-[600px]:hover:bg-fill"
                    >
                      {avatar(s)}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-[15px] font-semibold text-ink">
                            {tvTicker(s.symbol)}
                          </span>
                          <ProviderBadge provider={s.provider} />
                          {isClosed && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-500 font-medium">
                              Closed
                            </span>
                          )}
                        </div>
                        <div className="truncate text-[12.5px] text-ink-2">
                          {tvDescription(s.symbol, s.displayName)}
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="text-[12.5px] font-semibold text-ink">
                          {(s.marketDisplay || '').split('·')[0].trim() || providerLabel(s.provider)}
                        </div>
                        <div className="text-[11px] capitalize text-ink-2">
                          {s.submarketDisplay || s.category}
                        </div>
                      </div>
                      <button
                        type="button"
                        aria-label={inList ? 'Remove from watchlist' : 'Add to watchlist'}
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleWatchlist(s);
                        }}
                        className="rounded-full p-2 text-ink hover:bg-fill active:scale-90 transition-transform"
                      >
                        {inList ? <Check className="w-5 h-5 text-[#089981]" /> : <Plus className="w-5 h-5" />}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
