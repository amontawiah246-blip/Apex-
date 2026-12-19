import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  Bell,
  CandlestickChart,
  Check,
  Clock,
  Layers,
  Plus,
  RefreshCw,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import type {
  Bar,
  OrderBookSnapshot,
  ProviderId,
  SymbolInfo,
  Timeframe,
  WatchlistItem,
} from '../../types/trading';
import { fetchBinanceKlines, subscribeBinanceDepth } from '../../services/binanceApi';
import { fetchDerivDailyStats, fetchDerivOlderCandles } from '../../services/derivApi';
import { computeTechnicals, type RatingLabel } from '../../engine/technicalsRating';
import { calcATR } from '../../engine/indicators';
import { formatCompactNumber, formatPrice, formatSignedPercent, maxOf, minOf } from '../../utils/format';
import { tvTicker } from '../../utils/symbolNames';

interface SymbolDetailModalProps {
  open: boolean;
  symbolInfo: Pick<SymbolInfo, 'provider' | 'symbol' | 'displayName' | 'precision' | 'category'>;
  initialBars?: Bar[];
  livePrice?: number;
  isInWatchlist: boolean;
  initialTab?: 'overview' | 'technicals' | 'specs';
  onClose: () => void;
  onOpenChart: (sym: Pick<SymbolInfo, 'provider' | 'symbol' | 'displayName' | 'precision'>) => void;
  onToggleWatchlist: (sym: WatchlistItem) => void;
  onCreateAlert: (price?: number) => void;
  onPaperTrade: () => void;
}

type RangeKey = '1D' | '5D' | '1M' | '3M' | 'YTD' | '1Y' | 'All';

const RANGE_MAP: Record<RangeKey, { tf: Timeframe; count: number }> = {
  '1D': { tf: '15m', count: 96 },
  '5D': { tf: '1h', count: 120 },
  '1M': { tf: '4h', count: 180 },
  '3M': { tf: '1d', count: 90 },
  'YTD': { tf: '1d', count: Math.max(30, Math.ceil((Date.now() - new Date(new Date().getFullYear(), 0, 1).getTime()) / 86_400_000)) },
  '1Y': { tf: '1d', count: 365 },
  'All': { tf: '1w', count: 260 },
};

const TECH_TFS: Timeframe[] = ['1m', '5m', '15m', '1h', '4h', '1d'];

function labelColorClass(label: RatingLabel): string {
  if (label === 'Strong Buy' || label === 'Buy') return 'text-accent';
  if (label === 'Strong Sell' || label === 'Sell') return 'text-[#F23645]';
  return 'text-ink-2';
}

const TechnicalGauge: React.FC<{
  title: string;
  score: number;
  label: RatingLabel;
  sellCount: number;
  neutralCount: number;
  buyCount: number;
  size?: 'sm' | 'lg';
}> = ({ title, score, label, sellCount, neutralCount, buyCount, size = 'sm' }) => {
  const clamped = Math.max(-1, Math.min(1, score));
  const angleDeg = -90 + ((clamped + 1) / 2) * 180; // -90 left, 0 top, +90 right
  const w = size === 'lg' ? 210 : 165;
  const h = size === 'lg' ? 124 : 98;
  const cx = w / 2;
  const cy = h - 16;
  const r = size === 'lg' ? 76 : 60;

  const arcSegment = (startDeg: number, endDeg: number, color: string) => {
    const a1 = ((startDeg - 90) * Math.PI) / 180;
    const a2 = ((endDeg - 90) * Math.PI) / 180;
    const x1 = cx + r * Math.cos(a1);
    const y1 = cy + r * Math.sin(a1);
    const x2 = cx + r * Math.cos(a2);
    const y2 = cy + r * Math.sin(a2);
    return (
      <path
        key={startDeg}
        d={`M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`}
        fill="none"
        stroke={color}
        strokeWidth={size === 'lg' ? 9 : 7}
        strokeLinecap="round"
      />
    );
  };

  const needleRad = ((angleDeg - 90) * Math.PI) / 180;
  const nx = cx + (r - 12) * Math.cos(needleRad);
  const ny = cy + (r - 12) * Math.sin(needleRad);

  return (
    <div className="flex flex-col items-center p-3 rounded-2xl border border-line bg-fill">
      <div className="text-xs font-semibold text-ink-2 mb-1">{title}</div>
      <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="overflow-visible">
        {arcSegment(-88, -56, '#F23645')}
        {arcSegment(-51, -19, '#F97316')}
        {arcSegment(-14, 14, '#64748B')}
        {arcSegment(19, 51, '#38BDF8')}
        {arcSegment(56, 88, '#2962FF')}
        <line
          x1={cx}
          y1={cy}
          x2={nx}
          y2={ny}
          stroke="currentColor"
          strokeWidth={2.5}
          strokeLinecap="round"
          className="text-ink transition-all duration-300"
        />
        <circle cx={cx} cy={cy} r={4} className="fill-slate-900 dark:fill-white" />
      </svg>
      <div className={`text-sm font-bold -mt-1 ${labelColorClass(label)}`}>{label}</div>
      <div className="mt-2 grid grid-cols-3 gap-3 text-center text-[11px] font-mono-tabular w-full">
        <div>
          <div className="text-[#F23645] font-semibold">{sellCount}</div>
          <div className="text-[10px] text-ink-3">Sell</div>
        </div>
        <div>
          <div className="text-ink font-semibold">{neutralCount}</div>
          <div className="text-[10px] text-ink-3">Neutral</div>
        </div>
        <div>
          <div className="text-accent font-semibold">{buyCount}</div>
          <div className="text-[10px] text-ink-3">Buy</div>
        </div>
      </div>
    </div>
  );
};

function getGlobalMarketSessions(now = new Date()) {
  const utcMin = now.getUTCHours() * 60 + now.getUTCMinutes();
  const day = now.getUTCDay();
  const isWeekend = day === 0 || day === 6;
  const sessions = [
    { name: 'Sydney', tz: 'AEDT', openMin: 22 * 60, closeMin: 7 * 60, wraps: true },
    { name: 'Tokyo', tz: 'JST', openMin: 0, closeMin: 9 * 60, wraps: false },
    { name: 'London', tz: 'GMT', openMin: 8 * 60, closeMin: 16 * 60 + 30, wraps: false },
    { name: 'New York', tz: 'EST', openMin: 13 * 60 + 30, closeMin: 20 * 60, wraps: false },
  ];
  return sessions.map((s) => {
    const isOpen =
      !isWeekend &&
      (s.wraps
        ? utcMin >= s.openMin || utcMin < s.closeMin
        : utcMin >= s.openMin && utcMin < s.closeMin);
    return { ...s, isOpen };
  });
}

async function fetchSymbolBars(provider: ProviderId, symbol: string, tf: Timeframe, count: number): Promise<Bar[]> {
  if (symbol.startsWith('=')) return [];
  if (provider === 'binance') {
    return fetchBinanceKlines(symbol, tf, Math.min(1000, count));
  }
  return fetchDerivOlderCandles(symbol, tf, undefined, Math.min(1000, count));
}

export const SymbolDetailModal: React.FC<SymbolDetailModalProps> = ({
  open,
  symbolInfo,
  initialBars,
  livePrice,
  isInWatchlist,
  initialTab = 'overview',
  onClose,
  onOpenChart,
  onToggleWatchlist,
  onCreateAlert,
  onPaperTrade,
}) => {
  const [tab, setTab] = useState<'overview' | 'technicals' | 'specs'>(initialTab);
  const [range, setRange] = useState<RangeKey>('1D');
  const [rangeBars, setRangeBars] = useState<Bar[]>(initialBars || []);
  const [rangeLoading, setRangeLoading] = useState(false);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const [techTf, setTechTf] = useState<Timeframe>('15m');
  const [techBars, setTechBars] = useState<Bar[]>(initialBars || []);
  const [techLoading, setTechLoading] = useState(false);

  const [dailyStats, setDailyStats] = useState<{
    lastPrice: number;
    prevClose: number;
    change: number;
    changePercent: number;
    high24h: number;
    low24h: number;
  } | null>(null);
  const [depth, setDepth] = useState<OrderBookSnapshot | null>(null);

  useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  // Fetch Overview Range Bars
  useEffect(() => {
    if (!open) return;
    let active = true;
    setRangeLoading(true);
    setHoverIdx(null);
    const cfg = RANGE_MAP[range];
    fetchSymbolBars(symbolInfo.provider, symbolInfo.symbol, cfg.tf, cfg.count)
      .then((b) => {
        if (active && b.length > 0) setRangeBars(b);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setRangeLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, symbolInfo.provider, symbolInfo.symbol, range]);

  // Fetch Technicals TF Bars
  useEffect(() => {
    if (!open) return;
    let active = true;
    setTechLoading(true);
    fetchSymbolBars(symbolInfo.provider, symbolInfo.symbol, techTf, 250)
      .then((b) => {
        if (active && b.length > 0) setTechBars(b);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setTechLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, symbolInfo.provider, symbolInfo.symbol, techTf]);

  // Fetch daily stats & depth
  useEffect(() => {
    if (!open) return;
    let active = true;
    if (symbolInfo.provider === 'deriv' && !symbolInfo.symbol.startsWith('=')) {
      fetchDerivDailyStats(symbolInfo.symbol)
        .then((st) => {
          if (active && st) setDailyStats(st);
        })
        .catch(() => {});
      return () => {
        active = false;
      };
    } else if (symbolInfo.provider === 'binance' && !symbolInfo.symbol.startsWith('=')) {
      const unsub = subscribeBinanceDepth(symbolInfo.symbol, setDepth);
      return unsub;
    }
  }, [open, symbolInfo.provider, symbolInfo.symbol]);

  const activeBars = rangeBars.length > 0 ? rangeBars : initialBars || [];
  const lastBar = activeBars[activeBars.length - 1];
  const firstBar = activeBars[0];
  const currentPrice = livePrice || dailyStats?.lastPrice || lastBar?.close || 0;
  const rangeChangePct =
    firstBar && firstBar.open > 0 && currentPrice > 0
      ? ((currentPrice - firstBar.open) / firstBar.open) * 100
      : dailyStats?.changePercent ?? 0;

  const hoverBar = hoverIdx !== null && activeBars[hoverIdx] ? activeBars[hoverIdx] : null;
  const displayPrice = hoverBar ? hoverBar.close : currentPrice;

  const techAnalysis = useMemo(() => {
    const src = techBars.length >= 20 ? techBars : activeBars;
    if (src.length < 15) return null;
    return computeTechnicals(src);
  }, [techBars, activeBars]);

  const atr14 = useMemo(() => {
    if (activeBars.length < 16) return null;
    const arr = calcATR(activeBars, 14);
    return arr[arr.length - 1];
  }, [activeBars]);

  const highInRange = activeBars.length > 0 ? maxOf(activeBars.map((b) => b.high)) : 0;
  const lowInRange = activeBars.length > 0 ? minOf(activeBars.map((b) => b.low)) : 0;
  const sessions = getGlobalMarketSessions();

  const sparkline = useMemo(() => {
    if (activeBars.length < 2) return null;
    const w = 640;
    const h = 160;
    const minP = minOf(activeBars.map((b) => b.close));
    const maxP = maxOf(activeBars.map((b) => b.close));
    const span = maxP - minP || 1;
    const pts = activeBars.map((b, i) => {
      const x = (i / (activeBars.length - 1)) * w;
      const y = h - 10 - ((b.close - minP) / span) * (h - 24);
      return { x, y };
    });
    const lineD = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    const areaD = `${lineD} L${w},${h} L0,${h} Z`;
    const isPositive = activeBars[activeBars.length - 1].close >= activeBars[0].open;
    const stroke = isPositive ? '#089981' : '#F23645';
    return { w, h, pts, lineD, areaD, stroke };
  }, [activeBars]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="ui-scrim fixed inset-0 z-50 flex items-stretch justify-center min-[600px]:items-center min-[600px]:p-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
        >
          <motion.div
            onClick={(e) => e.stopPropagation()}
            initial={{ y: 30, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 30, opacity: 0 }}
            transition={{ type: 'spring', damping: 30, stiffness: 320 }}
            className="ui-sheet ui-sheet-full flex w-full flex-col bg-surface min-[600px]:max-h-[90vh] min-[600px]:max-w-3xl overflow-hidden"
          >
            {/* Header */}
            <div data-sheet-handle className="px-5 pt-4 pb-3 border-b border-line">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="font-display text-xl font-bold text-ink truncate">
                      {symbolInfo.displayName}
                    </h2>
                    <span className="text-[11px] font-mono-tabular px-2 py-0.5 rounded bg-fill text-ink-2">
                      {tvTicker(symbolInfo.symbol)}
                    </span>
                    <span className="text-[11px] capitalize text-ink-3">
                      {symbolInfo.provider}
                    </span>
                  </div>
                  <div className="flex items-baseline gap-2.5 mt-1 font-mono-tabular">
                    <span className="text-2xl font-bold text-ink">
                      {displayPrice > 0 ? formatPrice(displayPrice, symbolInfo.precision) : '—'}
                    </span>
                    <span
                      className={`text-sm font-semibold ${
                        rangeChangePct >= 0 ? 'text-[#089981]' : 'text-[#F23645]'
                      }`}
                    >
                      {formatSignedPercent(rangeChangePct)} ({hoverBar ? new Date(hoverBar.time).toLocaleString() : range})
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  data-sheet-close
                  aria-label="Close"
                  className="ui-close"
                >
                  <X className="w-4 h-4" strokeWidth={2.6} />
                </button>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center gap-2 mt-3">
                <button
                  type="button"
                  onClick={() => {
                    onOpenChart(symbolInfo);
                    onClose();
                  }}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-accent hover:bg-accent-strong text-white text-xs font-semibold"
                >
                  <CandlestickChart className="w-4 h-4" />
                  Full Chart
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onCreateAlert(currentPrice || undefined);
                    onClose();
                  }}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-fill text-xs font-semibold text-ink hover:bg-fill-strong"
                >
                  <Bell className="w-4 h-4 text-amber-500" />
                  Create Alert
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onPaperTrade();
                    onClose();
                  }}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-fill text-xs font-semibold text-ink hover:bg-fill-strong"
                >
                  <Wallet className="w-4 h-4 text-[#089981]" />
                  Paper Trade
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onToggleWatchlist({
                      provider: symbolInfo.provider,
                      symbol: symbolInfo.symbol,
                      displayName: symbolInfo.displayName,
                      category: symbolInfo.category || 'crypto',
                      precision: symbolInfo.precision,
                    })
                  }
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-fill text-xs font-semibold text-ink hover:bg-fill-strong"
                >
                  {isInWatchlist ? (
                    <>
                      <Check className="w-4 h-4 text-[#089981]" /> In Watchlist
                    </>
                  ) : (
                    <>
                      <Plus className="w-4 h-4" /> Watchlist
                    </>
                  )}
                </button>
              </div>

              {/* Navigation Tabs */}
              <div className="flex items-center gap-2 mt-3 -mb-3">
                {(
                  [
                    { id: 'overview', label: 'Overview', icon: <TrendingUp className="w-3.5 h-3.5" /> },
                    { id: 'technicals', label: 'Technicals (26)', icon: <Activity className="w-3.5 h-3.5" /> },
                    {
                      id: 'specs',
                      label: symbolInfo.provider === 'binance' ? 'Live Order Book' : 'Specs & Sessions',
                      icon: <Layers className="w-3.5 h-3.5" />,
                    },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTab(t.id)}
                    className={`flex items-center gap-1.5 px-3 py-2.5 text-xs font-semibold border-b-2 transition-colors ${
                      tab === t.id
                        ? 'border-accent text-accent'
                        : 'border-transparent text-ink-2 hover:text-ink'
                    }`}
                  >
                    {t.icon}
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto overscroll-contain p-5 space-y-5">
              {tab === 'overview' && (
                <>
                  {/* Area Sparkline */}
                  <div className="rounded-2xl border border-line bg-fill p-3">
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-1 flex-wrap">
                        {(Object.keys(RANGE_MAP) as RangeKey[]).map((rk) => (
                          <button
                            key={rk}
                            type="button"
                            onClick={() => setRange(rk)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-mono-tabular font-semibold transition-colors ${
                              range === rk
                                ? 'bg-accent text-white'
                                : 'text-ink-2 hover:bg-fill'
                            }`}
                          >
                            {rk}
                          </button>
                        ))}
                      </div>
                      {rangeLoading && <RefreshCw className="w-3.5 h-3.5 animate-spin text-accent" />}
                    </div>

                    {sparkline ? (
                      <div
                        className="relative h-40 w-full cursor-crosshair"
                        onMouseLeave={() => setHoverIdx(null)}
                        onMouseMove={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect();
                          const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                          setHoverIdx(Math.round(ratio * (activeBars.length - 1)));
                        }}
                      >
                        <svg viewBox={`0 0 ${sparkline.w} ${sparkline.h}`} preserveAspectRatio="none" className="w-full h-full">
                          <defs>
                            <linearGradient id="sdAreaGrad" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor={sparkline.stroke} stopOpacity="0.28" />
                              <stop offset="100%" stopColor={sparkline.stroke} stopOpacity="0.01" />
                            </linearGradient>
                          </defs>
                          <path d={sparkline.areaD} fill="url(#sdAreaGrad)" />
                          <path d={sparkline.lineD} fill="none" stroke={sparkline.stroke} strokeWidth="2.2" />
                          {hoverIdx !== null && sparkline.pts[hoverIdx] && (
                            <>
                              <line
                                x1={sparkline.pts[hoverIdx].x}
                                y1={0}
                                x2={sparkline.pts[hoverIdx].x}
                                y2={sparkline.h}
                                stroke="rgba(148,163,184,0.45)"
                                strokeDasharray="3 3"
                              />
                              <circle
                                cx={sparkline.pts[hoverIdx].x}
                                cy={sparkline.pts[hoverIdx].y}
                                r={4.5}
                                fill={sparkline.stroke}
                                stroke="#fff"
                                strokeWidth={1.5}
                              />
                            </>
                          )}
                        </svg>
                      </div>
                    ) : (
                      <div className="h-40 flex items-center justify-center text-xs text-ink-3">
                        Loading price history…
                      </div>
                    )}
                  </div>

                  {/* Key Statistics */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {[
                      {
                        label: `${range} High`,
                        val: highInRange > 0 ? formatPrice(highInRange, symbolInfo.precision) : '—',
                      },
                      {
                        label: `${range} Low`,
                        val: lowInRange > 0 ? formatPrice(lowInRange, symbolInfo.precision) : '—',
                      },
                      {
                        label: 'ATR (14)',
                        val: atr14 !== null ? formatPrice(atr14, symbolInfo.precision) : '—',
                      },
                      {
                        label: 'Technicals',
                        val: techAnalysis ? techAnalysis.summary.label : '—',
                        accent: techAnalysis ? labelColorClass(techAnalysis.summary.label) : '',
                      },
                    ].map((st) => (
                      <div
                        key={st.label}
                        className="p-3 rounded-xl border border-line bg-fill"
                      >
                        <div className="text-[11px] text-ink-3">{st.label}</div>
                        <div className={`text-sm font-mono-tabular font-bold mt-0.5 ${st.accent || 'text-ink'}`}>
                          {st.val}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Classic Pivots Quick Strip */}
                  {techAnalysis?.pivots[0] && (
                    <div className="rounded-xl border border-line p-3">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-semibold text-ink">
                          Classic Pivot Levels ({techTf})
                        </span>
                        <button type="button" onClick={() => setTab('technicals')} className="text-xs text-accent hover:underline">
                          Full Technicals →
                        </button>
                      </div>
                      <div className="grid grid-cols-7 gap-1 text-center font-mono-tabular text-[11px]">
                        {[
                          ['S3', techAnalysis.pivots[0].s3],
                          ['S2', techAnalysis.pivots[0].s2],
                          ['S1', techAnalysis.pivots[0].s1],
                          ['P', techAnalysis.pivots[0].p],
                          ['R1', techAnalysis.pivots[0].r1],
                          ['R2', techAnalysis.pivots[0].r2],
                          ['R3', techAnalysis.pivots[0].r3],
                        ].map(([lbl, v]) => (
                          <div key={String(lbl)} className="p-1.5 rounded bg-fill">
                            <div className="text-[10px] text-ink-3">{lbl}</div>
                            <div className="font-semibold text-ink truncate">
                              {formatPrice(Number(v), symbolInfo.precision)}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Global Sessions */}
                  <div className="rounded-xl border border-line p-3">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-ink mb-2">
                      <Clock className="w-3.5 h-3.5 text-accent" />
                      Global Market Sessions (UTC)
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {sessions.map((s) => (
                        <div key={s.name} className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-fill text-xs">
                          <span className="font-medium text-ink">{s.name}</span>
                          <span className={`text-[11px] font-semibold ${s.isOpen ? 'text-[#089981]' : 'text-ink-3'}`}>
                            {s.isOpen ? 'Open' : 'Closed'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}

              {tab === 'technicals' && (
                <>
                  {/* Timeframe Bar */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1 flex-wrap">
                      {TECH_TFS.map((tf) => (
                        <button
                          key={tf}
                          type="button"
                          onClick={() => setTechTf(tf)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-mono-tabular font-semibold transition-colors ${
                            techTf === tf
                              ? 'bg-accent text-white'
                              : 'bg-fill text-ink-2'
                          }`}
                        >
                          {tf}
                        </button>
                      ))}
                    </div>
                    {techLoading && <RefreshCw className="w-4 h-4 animate-spin text-accent" />}
                  </div>

                  {!techAnalysis ? (
                    <div className="py-12 text-center text-xs text-ink-3">
                      Computing 26 real-time technical indicators…
                    </div>
                  ) : (
                    <>
                      {/* 3 Speedometer Gauges */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
                        <TechnicalGauge
                          title="Oscillators"
                          score={techAnalysis.oscillators.score}
                          label={techAnalysis.oscillators.label}
                          sellCount={techAnalysis.oscillators.sellCount}
                          neutralCount={techAnalysis.oscillators.neutralCount}
                          buyCount={techAnalysis.oscillators.buyCount}
                        />
                        <TechnicalGauge
                          title="Summary"
                          size="lg"
                          score={techAnalysis.summary.score}
                          label={techAnalysis.summary.label}
                          sellCount={techAnalysis.summary.sellCount}
                          neutralCount={techAnalysis.summary.neutralCount}
                          buyCount={techAnalysis.summary.buyCount}
                        />
                        <TechnicalGauge
                          title="Moving Averages"
                          score={techAnalysis.movingAverages.score}
                          label={techAnalysis.movingAverages.label}
                          sellCount={techAnalysis.movingAverages.sellCount}
                          neutralCount={techAnalysis.movingAverages.neutralCount}
                          buyCount={techAnalysis.movingAverages.buyCount}
                        />
                      </div>

                      {/* Indicator Breakdown Tables */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {[
                          { title: 'Oscillators (11)', rows: techAnalysis.oscillators.rows },
                          { title: 'Moving Averages (15)', rows: techAnalysis.movingAverages.rows },
                        ].map((tbl) => (
                          <div key={tbl.title} className="rounded-xl border border-line overflow-hidden">
                            <div className="px-3 py-2 bg-fill text-xs font-semibold text-ink border-b border-line">
                              {tbl.title}
                            </div>
                            <table className="w-full text-xs">
                              <thead className="text-[10px] text-ink-3 border-b border-line">
                                <tr>
                                  <th className="px-3 py-1.5 text-left">Name</th>
                                  <th className="px-3 py-1.5 text-right">Value</th>
                                  <th className="px-3 py-1.5 text-right">Action</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-line">
                                {tbl.rows.map((r) => (
                                  <tr key={r.name}>
                                    <td className="px-3 py-1.5 text-ink">{r.name}</td>
                                    <td className="px-3 py-1.5 text-right font-mono-tabular text-ink-2">
                                      {r.value !== null ? formatPrice(r.value, Math.min(4, symbolInfo.precision)) : '—'}
                                    </td>
                                    <td
                                      className={`px-3 py-1.5 text-right font-semibold ${
                                        r.signal === 'Buy'
                                          ? 'text-accent'
                                          : r.signal === 'Sell'
                                          ? 'text-[#F23645]'
                                          : 'text-ink-3'
                                      }`}
                                    >
                                      {r.signal}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        ))}
                      </div>

                      {/* Pivot Points Table */}
                      <div className="rounded-xl border border-line overflow-x-auto">
                        <div className="px-3 py-2 bg-fill text-xs font-semibold text-ink border-b border-line">
                          Pivot Points ({techTf})
                        </div>
                        <table className="w-full text-xs font-mono-tabular">
                          <thead className="text-[10px] text-ink-3 border-b border-line">
                            <tr>
                              <th className="px-3 py-1.5 text-left font-sans">Method</th>
                              <th className="px-2 py-1.5 text-right">S3</th>
                              <th className="px-2 py-1.5 text-right">S2</th>
                              <th className="px-2 py-1.5 text-right">S1</th>
                              <th className="px-2 py-1.5 text-right">P</th>
                              <th className="px-2 py-1.5 text-right">R1</th>
                              <th className="px-2 py-1.5 text-right">R2</th>
                              <th className="px-2 py-1.5 text-right">R3</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-line">
                            {techAnalysis.pivots.map((pv) => (
                              <tr key={pv.method}>
                                <td className="px-3 py-1.5 font-sans font-medium text-ink">{pv.method}</td>
                                <td className="px-2 py-1.5 text-right">{formatPrice(pv.s3, symbolInfo.precision)}</td>
                                <td className="px-2 py-1.5 text-right">{formatPrice(pv.s2, symbolInfo.precision)}</td>
                                <td className="px-2 py-1.5 text-right">{formatPrice(pv.s1, symbolInfo.precision)}</td>
                                <td className="px-2 py-1.5 text-right font-semibold text-accent">{formatPrice(pv.p, symbolInfo.precision)}</td>
                                <td className="px-2 py-1.5 text-right">{formatPrice(pv.r1, symbolInfo.precision)}</td>
                                <td className="px-2 py-1.5 text-right">{formatPrice(pv.r2, symbolInfo.precision)}</td>
                                <td className="px-2 py-1.5 text-right">{formatPrice(pv.r3, symbolInfo.precision)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                </>
              )}

              {tab === 'specs' && (
                <>
                  {symbolInfo.provider === 'binance' && depth ? (
                    <div className="rounded-xl border border-line p-3 font-mono-tabular text-xs">
                      <div className="font-sans font-semibold text-ink mb-2">
                        Live Binance Level 2 Depth · {symbolInfo.symbol}
                      </div>
                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <div className="flex justify-between text-[10px] text-ink-3 pb-1">
                            <span>Bid Size</span>
                            <span>Bid Price</span>
                          </div>
                          {depth.bids.slice(0, 12).map((b, i) => (
                            <div key={i} className="flex justify-between py-0.5 text-[#089981]">
                              <span className="text-ink">{formatCompactNumber(b.size)}</span>
                              <span>{formatPrice(b.price, symbolInfo.precision)}</span>
                            </div>
                          ))}
                        </div>
                        <div>
                          <div className="flex justify-between text-[10px] text-ink-3 pb-1">
                            <span>Ask Price</span>
                            <span>Ask Size</span>
                          </div>
                          {depth.asks.slice(0, 12).map((a, i) => (
                            <div key={i} className="flex justify-between py-0.5 text-[#F23645]">
                              <span>{formatPrice(a.price, symbolInfo.precision)}</span>
                              <span className="text-ink">{formatCompactNumber(a.size)}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="rounded-xl border border-line p-4 grid grid-cols-2 gap-3 text-xs">
                        <div>
                          <div className="text-ink-3">Instrument</div>
                          <div className="font-semibold text-ink mt-0.5">{symbolInfo.displayName}</div>
                        </div>
                        <div>
                          <div className="text-ink-3">Ticker Code</div>
                          <div className="font-mono-tabular font-semibold text-ink mt-0.5">{tvTicker(symbolInfo.symbol)}</div>
                        </div>
                        <div>
                          <div className="text-ink-3">Data Feed</div>
                          <div className="font-semibold text-ink mt-0.5 capitalize">{symbolInfo.provider} Public API</div>
                        </div>
                        <div>
                          <div className="text-ink-3">Decimal Precision</div>
                          <div className="font-mono-tabular font-semibold text-ink mt-0.5">{symbolInfo.precision} decimals</div>
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
