import { useCallback, useEffect, useRef, useState } from 'react';
import type { Bar, CompareOverlay, ConnectionStatus, ProviderId, Timeframe } from '../types/trading';
import { getDataSource } from '../services/marketDataAdapter';
import { fetchBinanceAggTrades, type AggTrade } from '../services/binanceApi';
import { subscribeDerivCandles } from '../services/derivApi';

const NO_BARS: Bar[] = [];

function mergeBars(existing: Bar[], incoming: Bar[]): Bar[] {
  const map = new Map<number, Bar>();
  for (const b of existing) map.set(b.time, b);
  for (const b of incoming) {
    const prev = map.get(b.time);
    map.set(b.time, {
      ...b,
      volume: prev && b.isTickVolume ? Math.max(prev.volume, b.volume) : b.volume,
    });
  }
  const sorted = Array.from(map.values()).sort((a, b) => a.time - b.time);
  for (let i = 0; i < sorted.length - 1; i++) {
    sorted[i] = { ...sorted[i], closed: true };
  }
  return sorted;
}

function upsertLiveBar(prev: Bar[], nextBar: Bar): Bar[] {
  if (prev.length === 0) return [nextBar];
  const last = prev[prev.length - 1];
  if (nextBar.time === last.time) {
    const copy = prev.slice();
    copy[copy.length - 1] = {
      ...nextBar,
      volume: nextBar.isTickVolume ? Math.max(last.volume, nextBar.volume) : nextBar.volume,
    };
    return copy;
  }
  if (nextBar.time > last.time) {
    const copy = prev.slice();
    copy[copy.length - 1] = { ...last, closed: true };
    copy.push(nextBar);
    return copy;
  }
  return prev;
}

export function inferProviderForToken(tok: string): ProviderId {
  const up = tok.toUpperCase();
  if (
    up.startsWith('FRX') ||
    up.startsWith('OTC_') ||
    up.startsWith('R_') ||
    up.startsWith('1HZ') ||
    up.startsWith('BOOM') ||
    up.startsWith('CRASH') ||
    up.startsWith('WLD') ||
    up.startsWith('JD') ||
    up.startsWith('STP')
  ) {
    return 'deriv';
  }
  return 'binance';
}

export interface ParsedFormula {
  lhs: string;
  op: '+' | '-' | '*' | '/';
  rhs: string;
}

export function parseFormulaExpression(raw: string): ParsedFormula | null {
  const cleaned = raw.trim().replace(/^=/, '').replace(/\s+/g, '');
  const m = cleaned.match(/^([A-Za-z0-9_.]+)([+\-*/])([A-Za-z0-9_.]+)$/);
  if (!m) return null;
  return { lhs: m[1], op: m[2] as ParsedFormula['op'], rhs: m[3] };
}

function combineBarsFormula(
  lhsBars: Bar[] | number,
  rhsBars: Bar[] | number,
  op: '+' | '-' | '*' | '/'
): Bar[] {
  const applyOp = (a: number, b: number) => {
    if (op === '+') return a + b;
    if (op === '-') return a - b;
    if (op === '*') return a * b;
    return b !== 0 ? a / b : a;
  };

  if (typeof lhsBars === 'number' && Array.isArray(rhsBars)) {
    return rhsBars.map((b) => {
      const o = applyOp(lhsBars, b.open);
      const c = applyOp(lhsBars, b.close);
      const h = applyOp(lhsBars, b.high);
      const l = applyOp(lhsBars, b.low);
      return {
        ...b,
        open: o,
        close: c,
        high: Math.max(o, c, h, l),
        low: Math.min(o, c, h, l),
      };
    });
  }

  if (Array.isArray(lhsBars) && typeof rhsBars === 'number') {
    return lhsBars.map((b) => {
      const o = applyOp(b.open, rhsBars);
      const c = applyOp(b.close, rhsBars);
      const h = applyOp(b.high, rhsBars);
      const l = applyOp(b.low, rhsBars);
      return {
        ...b,
        open: o,
        close: c,
        high: Math.max(o, c, h, l),
        low: Math.min(o, c, h, l),
      };
    });
  }

  if (Array.isArray(lhsBars) && Array.isArray(rhsBars)) {
    const rhsMap = new Map<number, Bar>();
    for (const rb of rhsBars) rhsMap.set(rb.time, rb);
    const out: Bar[] = [];
    let lastRhs: Bar | null = rhsBars[0] || null;
    for (const lb of lhsBars) {
      const rb: Bar | null = rhsMap.get(lb.time) ?? lastRhs;
      if (!rb) continue;
      lastRhs = rb;
      const o = applyOp(lb.open, rb.open);
      const c = applyOp(lb.close, rb.close);
      const h = applyOp(lb.high, op === '/' || op === '-' ? rb.low : rb.high);
      const l = applyOp(lb.low, op === '/' || op === '-' ? rb.high : rb.low);
      out.push({
        time: lb.time,
        open: o,
        close: c,
        high: Math.max(o, c, h, l),
        low: Math.min(o, c, h, l),
        volume: lb.volume + rb.volume,
        closed: lb.closed,
        isTickVolume: lb.isTickVolume,
      });
    }
    return out;
  }
  return [];
}

export function useChartData(
  provider: ProviderId,
  symbol: string,
  timeframe: Timeframe,
  compares: CompareOverlay[],
  onLivePrice?: (bar: Bar, prevClose: number) => void,
  enableFootprint = false
) {
  const [bars, setBars] = useState<Bar[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [marketClosed, setMarketClosed] = useState<boolean>(false);
  const [compareSeries, setCompareSeries] = useState<Record<string, Bar[]>>({});
  const [aggTrades, setAggTrades] = useState<AggTrade[]>([]);

  const exhaustedHistoryRef = useRef(false);
  const loadingMoreRef = useRef(false);
  const generationRef = useRef(0);
  const barsRef = useRef<Bar[]>([]);
  barsRef.current = bars;
  // Which series the bars in state belong to. On a symbol switch the state still
  // holds the old candles for one render, and the chart must never scale to them.
  const seriesKey = `${provider}:${symbol}:${timeframe}`;
  const [barsKey, setBarsKey] = useState(seriesKey);

  const [retryCount, setRetryCount] = useState(0);
  const retry = useCallback(() => setRetryCount((n) => n + 1), []);

  const livePriceCbRef = useRef(onLivePrice);
  livePriceCbRef.current = onLivePrice;
  const lastEmittedTickRef = useRef<string>('');

  useEffect(() => {
    let active = true;
    generationRef.current += 1;
    exhaustedHistoryRef.current = false;
    loadingMoreRef.current = false;
    lastEmittedTickRef.current = '';
    setLoading(true);
    setError(null);
    setMarketClosed(false);
    setStatus('connecting');
    setBars([]);
    setBarsKey(seriesKey);

    const formula = symbol.startsWith('=') ? parseFormulaExpression(symbol) : null;
    if (formula) {
      const fetchLeg = async (tok: string): Promise<Bar[] | number> => {
        const n = Number(tok);
        if (Number.isFinite(n) && tok !== '') return n;
        const p = inferProviderForToken(tok);
        const src = getDataSource(p);
        return src.history(tok, timeframe, undefined, 1000);
      };

      Promise.all([fetchLeg(formula.lhs), fetchLeg(formula.rhs)])
        .then(([lData, rData]) => {
          if (!active) return;
          const combined = combineBarsFormula(lData, rData, formula.op);
          if (combined.length === 0) {
            setError(`Could not evaluate formula ${symbol}. Verify both symbols exist.`);
            setStatus('error');
          } else {
            setBars(combined);
            setStatus('connected');
          }
          setLoading(false);
        })
        .catch((err) => {
          if (!active) return;
          setError(err instanceof Error ? err.message : `Failed to load formula ${symbol}`);
          setStatus('error');
          setLoading(false);
        });

      return () => {
        active = false;
      };
    }

    const source = getDataSource(provider);
    let unsub: (() => void) | null = null;

    if (provider !== 'deriv') {
      source
        .history(symbol, timeframe, undefined, 1000)
        .then((hist) => {
          if (!active) return;
          if (hist.length === 0) {
            setError(`No historical candles returned for ${symbol} ${timeframe}.`);
          }
          setBars(hist);
          setLoading(false);
          unsub = source.subscribe(
            symbol,
            timeframe,
            (liveBar) => {
              if (!active) return;
              setBars((prev) => upsertLiveBar(prev, liveBar));
            },
            (s) => {
              if (active) setStatus(s);
            },
            (gapBars) => {
              if (!active || gapBars.length === 0) return;
              setBars((prev) => mergeBars(prev, gapBars));
            }
          );
        })
        .catch((err) => {
          if (!active) return;
          setError(err instanceof Error ? err.message : 'Failed to load market data');
          setLoading(false);
          setStatus('error');
        });
    } else {
      unsub = subscribeDerivCandles(
        symbol,
        timeframe,
        (hist) => {
          if (!active) return;
          setError(hist.length === 0 ? `No historical candles returned for ${symbol} ${timeframe}.` : null);
          setBars((prev) => (prev.length > 0 ? mergeBars(prev, hist) : hist));
          setLoading(false);
        },
        (liveBar) => {
          if (!active) return;
          setBars((prev) => upsertLiveBar(prev, liveBar));
        },
        (s) => {
          if (active) setStatus(s);
        },
        (isClosed) => {
          if (active) setMarketClosed(isClosed);
        },
        (message) => {
          if (!active) return;
          setError(message);
          setLoading(false);
        }
      );
    }

    return () => {
      active = false;
      if (unsub) unsub();
    };
  }, [provider, symbol, timeframe, retryCount]);

  useEffect(() => {
    if (bars.length === 0 || !livePriceCbRef.current) return;
    const last = bars[bars.length - 1];
    const prevC = bars.length > 1 ? bars[bars.length - 2].close : last.open;
    const sig = `${provider}:${symbol}:${timeframe}:${last.time}:${last.close}:${last.high}:${last.low}:${last.volume}:${last.closed ? 1 : 0}`;
    if (sig === lastEmittedTickRef.current) return;
    lastEmittedTickRef.current = sig;
    livePriceCbRef.current(last, prevC);
  }, [bars, provider, symbol, timeframe]);

  // Fetch Binance aggTrades when Volume Footprint chart type is active
  useEffect(() => {
    if (!enableFootprint || provider !== 'binance' || symbol.startsWith('=') || bars.length === 0) {
      setAggTrades([]);
      return;
    }
    let active = true;
    const recentBars = bars.slice(-24);
    const startMs = recentBars[0].time;
    const endMs = Date.now();
    fetchBinanceAggTrades(symbol, startMs, endMs, 1000)
      .then((trades) => {
        if (active) setAggTrades(trades);
      })
      .catch(() => {
        if (active) setAggTrades([]);
      });
    return () => {
      active = false;
    };
  }, [enableFootprint, provider, symbol, timeframe, bars.length]);

  // Fetch comparison symbols
  useEffect(() => {
    let active = true;
    const activeCompares = compares.filter((c) => c.visible);
    if (activeCompares.length === 0) {
      setCompareSeries({});
      return;
    }

    const unsubs: (() => void)[] = [];
    for (const c of activeCompares) {
      const src = getDataSource(c.provider);
      if (c.provider !== 'deriv') {
        src
          .history(c.symbol, timeframe, undefined, 500)
          .then((data) => {
            if (active) setCompareSeries((prev) => ({ ...prev, [c.id]: data }));
          })
          .catch(() => {});
      } else {
        const u = subscribeDerivCandles(
          c.symbol,
          timeframe,
          (data) => {
            if (active) setCompareSeries((prev) => ({ ...prev, [c.id]: data }));
          },
          (bar) => {
            if (active) {
              setCompareSeries((prev) => ({
                ...prev,
                [c.id]: upsertLiveBar(prev[c.id] || [], bar),
              }));
            }
          }
        );
        unsubs.push(u);
      }
    }
    return () => {
      active = false;
      unsubs.forEach((u) => u());
    };
  }, [compares, timeframe]);

  const loadOlderBars = useCallback(async () => {
    if (symbol.startsWith('=')) return;
    if (loadingMoreRef.current || exhaustedHistoryRef.current) return;
    const current = barsRef.current;
    if (current.length === 0) return;

    loadingMoreRef.current = true;
    setLoadingMore(true);
    const generation = generationRef.current;
    try {
      const oldest = current[0].time;
      const source = getDataSource(provider);
      const older = (await source.history(symbol, timeframe, oldest - 1, 1000)).filter(
        (b) => b.time < oldest
      );
      // The chart may have switched symbol or timeframe while this was loading.
      if (generation !== generationRef.current) return;
      if (older.length === 0) {
        exhaustedHistoryRef.current = true;
      } else {
        setBars((prev) => mergeBars(older, prev));
      }
    } catch {
      // Ignore transient pagination error
    } finally {
      if (generation === generationRef.current) {
        loadingMoreRef.current = false;
        setLoadingMore(false);
      }
    }
  }, [provider, symbol, timeframe]);

  /**
   * Loads older candles until the chart reaches `target` (or the market's history ends), so Bar Replay can
   * start at any date, even years back. Returns the oldest candle time now held, or null when nothing loaded.
   */
  const loadHistoryUntil = useCallback(async (target: number, onProgress?: (oldest: number) => void): Promise<number | null> => {
    if (symbol.startsWith('=')) return null;
    while (loadingMoreRef.current) await new Promise((r) => setTimeout(r, 50));
    const generation = generationRef.current;
    const current = barsRef.current;
    if (current.length === 0) return null;
    let oldestNow = current[0].time;
    const pages: Bar[][] = []; // newest page first
    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const source = getDataSource(provider);
      for (let guard = 0; guard < 1500 && oldestNow > target && !exhaustedHistoryRef.current; guard++) {
        const older = (await source.history(symbol, timeframe, oldestNow - 1, 1000)).filter((b) => b.time < oldestNow);
        if (generation !== generationRef.current) return null;
        if (older.length === 0) { exhaustedHistoryRef.current = true; break; }
        pages.push(older);
        oldestNow = older[0].time;
        onProgress?.(oldestNow);
      }
      if (generation !== generationRef.current) return null;
      if (pages.length === 0) return oldestNow;
      const gathered = pages.reverse().flat(); // oldest page first; pages never overlap
      setBars((prev) => mergeBars(gathered, prev));
      return oldestNow;
    } catch {
      return oldestNow;
    } finally {
      if (generation === generationRef.current) { loadingMoreRef.current = false; setLoadingMore(false); }
    }
  }, [provider, symbol, timeframe]);

  return {
    bars: barsKey === seriesKey ? bars : NO_BARS,
    loading,
    loadingMore,
    error,
    status,
    marketClosed,
    compareSeries,
    aggTrades,
    loadOlderBars,
    loadHistoryUntil,
    retry,
  };
}

