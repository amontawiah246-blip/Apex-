import type {
  Bar,
  ConnectionStatus,
  DataSource,
  OrderBookSnapshot,
  SymbolInfo,
  TickerSnapshot,
  Timeframe,
} from '../types/trading';
import { timeframeToMs } from '../utils/format';

const REST_BASES = [
  'https://data-api.binance.vision',
  'https://api.binance.com',
];

const WS_BASE = 'wss://data-stream.binance.vision:443/ws';

/** Binance Futures (USDT-margined). Its TradFi contracts (gold, silver, oil, US ETFs and stocks) live here, not on spot. */
export type BinanceMarket = 'spot' | 'futures';
const FUTURES_REST_BASES = ['https://fapi.binance.com'];
const FUTURES_WS_BASE = 'wss://fstream.binance.com/ws';
const restBases = (m: BinanceMarket) => (m === 'futures' ? FUTURES_REST_BASES : REST_BASES);
const wsBase = (m: BinanceMarket) => (m === 'futures' ? FUTURES_WS_BASE : WS_BASE);
const klinePath = (m: BinanceMarket) => (m === 'futures' ? '/fapi/v1/klines' : '/api/v3/klines');

const NATIVE_BINANCE_TF = new Set([
  '1s', '1m', '3m', '5m', '15m', '30m',
  '1h', '2h', '4h', '6h', '8h', '12h',
  '1d', '3d', '1w', '1M',
]);

async function fetchWithFallback(path: string, bases: string[] = REST_BASES): Promise<Response> {
  let lastErr: unknown;
  for (const base of bases) {
    try {
      const res = await fetch(`${base}${path}`);
      if (res.ok) return res;
      lastErr = new Error(`HTTP ${res.status}`);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Binance REST request failed');
}

export function resolveBinanceBaseTf(tf: Timeframe): { baseTf: string; factor: number; customBucketMs: number } {
  if (NATIVE_BINANCE_TF.has(tf)) {
    return { baseTf: tf, factor: 1, customBucketMs: timeframeToMs(tf) };
  }
  const targetMs = timeframeToMs(tf);
  // Pick largest native divisor
  const candidates: [string, number][] = [
    ['1d', 86400_000],
    ['1h', 3600_000],
    ['15m', 900_000],
    ['5m', 300_000],
    ['1m', 60_000],
  ];
  for (const [bTf, bMs] of candidates) {
    if (targetMs >= bMs && targetMs % bMs === 0) {
      return { baseTf: bTf, factor: Math.max(1, targetMs / bMs), customBucketMs: targetMs };
    }
  }
  return { baseTf: '1m', factor: Math.max(1, Math.round(targetMs / 60_000)), customBucketMs: targetMs };
}

export function aggregateBarsToBucket(bars: Bar[], bucketMs: number): Bar[] {
  if (bars.length === 0 || bucketMs <= 0) return bars;
  const buckets = new Map<number, Bar>();
  for (const b of bars) {
    const bucketTime = Math.floor(b.time / bucketMs) * bucketMs;
    const ex = buckets.get(bucketTime);
    if (!ex) {
      buckets.set(bucketTime, { ...b, time: bucketTime });
    } else {
      ex.high = Math.max(ex.high, b.high);
      ex.low = Math.min(ex.low, b.low);
      ex.close = b.close;
      ex.volume += b.volume;
      ex.closed = b.closed;
    }
  }
  return Array.from(buckets.values()).sort((a, b) => a.time - b.time);
}

function tickSizeToPrecision(tickSize?: string): number {
  if (!tickSize) return 2;
  const num = parseFloat(tickSize);
  if (!Number.isFinite(num) || num >= 1) return 2;
  const str = tickSize.replace(/0+$/, '');
  const dot = str.indexOf('.');
  return dot === -1 ? 2 : Math.max(2, str.length - dot - 1);
}

let cachedBinanceSymbols: SymbolInfo[] | null = null;

export async function fetchBinanceSymbols(): Promise<SymbolInfo[]> {
  if (cachedBinanceSymbols) return cachedBinanceSymbols;
  const res = await fetchWithFallback('/api/v3/exchangeInfo?permissions=SPOT');
  const data = await res.json();
  const list: SymbolInfo[] = [];
  if (Array.isArray(data?.symbols)) {
    for (const s of data.symbols) {
      if (s.status !== 'TRADING') continue;
      const priceFilter = Array.isArray(s.filters)
        ? s.filters.find((f: { filterType: string; tickSize?: string }) => f.filterType === 'PRICE_FILTER')
        : undefined;
      list.push({
        symbol: s.symbol,
        displayName: `${s.baseAsset}/${s.quoteAsset}`,
        provider: 'binance',
        category: 'crypto',
        baseAsset: s.baseAsset,
        quoteAsset: s.quoteAsset,
        precision: tickSizeToPrecision(priceFilter?.tickSize),
        marketDisplay: 'Binance Spot',
      });
    }
  }
  cachedBinanceSymbols = list;
  return list;
}

/** One page of native Binance candles (no aggregation). */
async function fetchRawKlines(symbol: string, baseTf: string, limit: number, endTimeMs?: number, market: BinanceMarket = 'spot'): Promise<Bar[]> {
  const params = new URLSearchParams({
    symbol: symbol.toUpperCase(),
    interval: baseTf,
    limit: String(Math.max(1, Math.min(1000, limit))),
  });
  if (endTimeMs !== undefined) params.set('endTime', String(Math.floor(endTimeMs)));
  const res = await fetchWithFallback(`${klinePath(market)}?${params.toString()}`, restBases(market));
  const rows = await res.json();
  if (!Array.isArray(rows)) throw new Error('Unexpected Binance klines payload');
  const now = Date.now();
  return rows.map((k: (string | number)[]) => ({
    time: Number(k[0]),
    open: Number(k[1]),
    high: Number(k[2]),
    low: Number(k[3]),
    close: Number(k[4]),
    volume: Number(k[5]),
    closed: now >= Number(k[6]),
    isTickVolume: false,
  }));
}

export async function fetchBinanceKlines(
  symbol: string,
  timeframe: Timeframe,
  limit = 1000,
  endTimeMs?: number,
  market: BinanceMarket = 'spot'
): Promise<Bar[]> {
  const { baseTf, factor, customBucketMs } = resolveBinanceBaseTf(timeframe);
  if (factor === 1) return fetchRawKlines(symbol, baseTf, limit, endTimeMs, market);

  // Custom timeframe (e.g. 45m): Binance has no such candle, so it is built from a smaller native one.
  // Binance returns at most 1000 per request, so page backwards until there is enough for `limit`
  // FULL candles (the old code stopped after one page and returned a third of the history).
  const want = Math.min(limit * factor + factor, 6000);
  let raw: Bar[] = [];
  let end = endTimeMs;
  let exhausted = false;
  while (raw.length < want) {
    const n = Math.min(1000, want - raw.length);
    const page = await fetchRawKlines(symbol, baseTf, n, end, market);
    if (page.length === 0) { exhausted = true; break; }
    raw = page.concat(raw);
    end = page[0].time - 1;
    if (page.length < n) { exhausted = true; break; }
  }
  let agg = aggregateBarsToBucket(raw, customBucketMs);
  // The oldest candle may only have some of its parts (the page cut it in half): its open/high/low
  // would be wrong, so drop it unless that really is the very start of the market's history.
  if (!exhausted && agg.length > 1 && raw.length > 0 && raw[0].time > agg[0].time) agg = agg.slice(1);
  return agg.length > limit ? agg.slice(agg.length - limit) : agg;
}

export async function fetchBinance24hTickers(quoteFilter = 'ALL'): Promise<TickerSnapshot[]> {
  const res = await fetchWithFallback('/api/v3/ticker/24hr');
  const rows = await res.json();
  if (!Array.isArray(rows)) return [];
  const results: TickerSnapshot[] = [];
  const quotes = ['USDT', 'USDC', 'FDUSD', 'BTC', 'ETH', 'BNB', 'TRY', 'EUR'];
  for (const r of rows) {
    const sym: string = r.symbol || '';
    const matchedQuote = quotes.find((q) => sym.endsWith(q) && sym.length > q.length);
    if (!matchedQuote) continue;
    if (quoteFilter !== 'ALL' && matchedQuote !== quoteFilter) continue;
    const lastPrice = Number(r.lastPrice);
    if (!Number.isFinite(lastPrice) || lastPrice <= 0) continue;
    const base = sym.slice(0, -matchedQuote.length);
    const precision = lastPrice >= 100 ? 2 : lastPrice >= 1 ? 4 : 6;
    results.push({
      symbol: sym,
      provider: 'binance',
      displayName: `${base}/${matchedQuote}`,
      category: 'crypto',
      lastPrice,
      change24h: Number(r.priceChange),
      changePercent24h: Number(r.priceChangePercent),
      high24h: Number(r.highPrice),
      low24h: Number(r.lowPrice),
      volume24h: Number(r.volume),
      quoteVolume24h: Number(r.quoteVolume),
      precision,
    });
  }
  results.sort((a, b) => b.quoteVolume24h - a.quoteVolume24h);
  return results;
}

export interface AggTrade {
  price: number;
  qty: number;
  time: number;
  isBuyerMaker: boolean; // true => seller was aggressor
}

export async function fetchBinanceAggTrades(
  symbol: string,
  startTimeMs: number,
  endTimeMs: number,
  limit = 1000
): Promise<AggTrade[]> {
  const params = new URLSearchParams({
    symbol: symbol.toUpperCase(),
    startTime: String(Math.floor(startTimeMs)),
    endTime: String(Math.floor(endTimeMs)),
    limit: String(Math.min(1000, limit)),
  });
  const res = await fetchWithFallback(`/api/v3/aggTrades?${params.toString()}`);
  const rows = await res.json();
  if (!Array.isArray(rows)) return [];
  return rows.map((r: any) => ({
    price: Number(r.p),
    qty: Number(r.q),
    time: Number(r.T),
    isBuyerMaker: Boolean(r.m),
  }));
}

export function subscribeBinanceKline(
  symbol: string,
  timeframe: Timeframe,
  onBar: (bar: Bar) => void,
  onStatus?: (status: ConnectionStatus) => void,
  onGapFill?: (bars: Bar[]) => void,
  market: BinanceMarket = 'spot'
): () => void {
  let closed = false;
  let ws: WebSocket | null = null;
  let retryTimer: number | null = null;
  let refresh23hTimer: number | null = null;
  let attempt = 0;

  const { baseTf, factor, customBucketMs } = resolveBinanceBaseTf(timeframe);
  const baseBuckets = new Map<number, Bar>();
  // A custom candle (e.g. 45m) is built from smaller ones. When the chart opens in the middle of such a
  // candle the live stream only knows the newest small candle, so the earlier parts are loaded first;
  // otherwise the forming candle would be rebuilt from the last part only (wrong open/high/low).
  let seeded = factor === 1;
  let lastBase: Bar | null = null;
  const emitCustom = () => {
    if (!lastBase) return;
    const bucketStart = Math.floor(lastBase.time / customBucketMs) * customBucketMs;
    const bucketEnd = bucketStart + customBucketMs;
    const parts: Bar[] = [];
    for (const [bt, b] of baseBuckets.entries()) {
      if (bt >= bucketStart && bt < bucketEnd) parts.push(b);
      else if (bt < bucketStart - customBucketMs * 2) baseBuckets.delete(bt);
    }
    parts.sort((a, b) => a.time - b.time);
    if (parts.length === 0) return;
    onBar({
      time: bucketStart,
      open: parts[0].open,
      high: Math.max(...parts.map((p) => p.high)),
      low: Math.min(...parts.map((p) => p.low)),
      close: parts[parts.length - 1].close,
      volume: parts.reduce((sum, p) => sum + p.volume, 0),
      closed: Date.now() >= bucketEnd,
      isTickVolume: false,
    });
  };
  const seedBase = () => {
    if (factor === 1) return;
    fetchRawKlines(symbol, baseTf, factor * 2 + 2, undefined, market)
      .then((rows) => {
        if (closed) return;
        for (const r of rows) {
          const have = baseBuckets.get(r.time);
          if (!have || r.closed) baseBuckets.set(r.time, r.closed || !have ? r : have);
        }
        seeded = true;
        emitCustom();
      })
      .catch(() => {
        seeded = true; // could not seed: fall back to what the stream provides
        emitCustom();
      });
  };

  const scheduleReconnect = () => {
    if (closed) return;
    attempt += 1;
    onStatus?.('reconnecting');
    const delay = Math.min(15000, 1000 * Math.pow(1.6, Math.min(attempt, 6)));
    if (retryTimer !== null) window.clearTimeout(retryTimer);
    retryTimer = window.setTimeout(connect, delay);
  };

  const connect = () => {
    if (closed) return;
    onStatus?.(attempt === 0 ? 'connecting' : 'reconnecting');
    const stream = `${symbol.toLowerCase()}@kline_${baseTf}`;
    const isReconnect = attempt > 0;

    try {
      ws = new WebSocket(`${wsBase(market)}/${stream}`);
    } catch {
      scheduleReconnect();
      return;
    }

    ws.onopen = () => {
      attempt = 0;
      onStatus?.('connected');
      seedBase();
      if (isReconnect && onGapFill) {
        fetchBinanceKlines(symbol, timeframe, 500, undefined, market)
          .then((bars) => {
            if (!closed && bars.length > 0) onGapFill(bars);
          })
          .catch(() => {});
      }
      if (refresh23hTimer !== null) window.clearTimeout(refresh23hTimer);
      refresh23hTimer = window.setTimeout(() => {
        if (!closed && ws && ws.readyState === WebSocket.OPEN) {
          attempt = 1;
          ws.close();
        }
      }, 23 * 60 * 60 * 1000);
    };

    ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data);
        const k = msg?.k;
        if (!k) return;
        const bar: Bar = {
          time: Number(k.t),
          open: Number(k.o),
          high: Number(k.h),
          low: Number(k.l),
          close: Number(k.c),
          volume: Number(k.v),
          closed: Boolean(k.x),
          isTickVolume: false,
        };
        if (factor === 1) {
          onBar(bar);
        } else {
          // Aggregate base frame bar into the custom candle
          baseBuckets.set(bar.time, bar);
          lastBase = bar;
          if (seeded) emitCustom();
        }
      } catch {
        // Ignore malformed frame
      }
    };

    ws.onerror = () => {
      onStatus?.('error');
    };

    ws.onclose = () => {
      if (refresh23hTimer !== null) {
        window.clearTimeout(refresh23hTimer);
        refresh23hTimer = null;
      }
      if (closed) return;
      scheduleReconnect();
    };
  };

  const handleOnline = () => {
    if (closed) return;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      attempt = Math.max(1, attempt);
      connect();
    }
  };

  window.addEventListener('online', handleOnline);
  connect();

  return () => {
    closed = true;
    window.removeEventListener('online', handleOnline);
    if (retryTimer !== null) window.clearTimeout(retryTimer);
    if (refresh23hTimer !== null) window.clearTimeout(refresh23hTimer);
    if (ws && ws.readyState <= WebSocket.OPEN) {
      ws.close();
    }
  };
}

export const binanceDataSource: DataSource = {
  // DataSource contract is history(symbol, tf, endTime?, limit?) — fetchBinanceKlines takes (limit, endTime).
  // Passing them straight through swapped the args (endTime became 1000ms => empty history => one live candle).
  history: (symbol: string, tf: Timeframe, endTime?: number, limit = 1000) =>
    fetchBinanceKlines(symbol, tf, limit, endTime),
  subscribe: subscribeBinanceKline,
};

export const binanceTradFiDataSource: DataSource = {
  history: (symbol: string, tf: Timeframe, endTime?: number, limit = 1000) =>
    fetchBinanceKlines(symbol, tf, limit, endTime, 'futures'),
  subscribe: (symbol, tf, onBar, onStatus, onGapFill) =>
    subscribeBinanceKline(symbol, tf, onBar, onStatus, onGapFill, 'futures'),
};

interface FuturesSymbolRow {
  symbol: string; status?: string; contractType?: string; baseAsset?: string; quoteAsset?: string;
  underlyingType?: string; underlyingSubType?: string[]; filters?: { filterType: string; tickSize?: string }[];
}
const TRADFI_NAME = /^(XAU|XAG|XPT|XPD|CL|BZ|NG|HG|SPY|QQQ|DIA|IWM|DXY|USOIL|UKOIL|EUR|GBP|JPY|AUD|NZD|CAD|CHF)(USDT|USD)$/;
const COMMODITY = /^(XAU|XAG|XPT|XPD|CL|BZ|NG|HG|USOIL|UKOIL)/;
const FOREX = /^(DXY|EUR|GBP|JPY|AUD|NZD|CAD|CHF)/;
const ETF_INDEX = /^(SPY|QQQ|DIA|IWM)/;

/** True for a Binance Futures contract that tracks a traditional asset. Pure so it can be tested. */
export function isTradFiContract(s: FuturesSymbolRow): boolean {
  if (s.status && s.status !== 'TRADING') return false;
  if (s.quoteAsset && s.quoteAsset !== 'USDT' && s.quoteAsset !== 'USDC') return false;
  const sub = (s.underlyingSubType || []).map((x) => String(x).toUpperCase());
  if (sub.some((x) => x.includes('TRADFI'))) return true;
  return TRADFI_NAME.test(s.symbol);
}
export function tradFiCategory(base: string): 'commodities' | 'forex' | 'indices' {
  if (COMMODITY.test(base)) return 'commodities';
  if (FOREX.test(base)) return 'forex';
  return 'indices';
}

let cachedTradFi: SymbolInfo[] | null = null;
export async function fetchBinanceTradFiSymbols(): Promise<SymbolInfo[]> {
  if (cachedTradFi) return cachedTradFi;
  const res = await fetchWithFallback('/fapi/v1/exchangeInfo', FUTURES_REST_BASES);
  const data = await res.json();
  const list: SymbolInfo[] = [];
  for (const s of (Array.isArray(data?.symbols) ? data.symbols : []) as FuturesSymbolRow[]) {
    if (s.contractType && !/PERPETUAL/.test(s.contractType)) continue;
    if (!isTradFiContract(s)) continue;
    const base = s.baseAsset || s.symbol.replace(/USDT$|USDC$/, '');
    const tick = s.filters?.find((f) => f.filterType === 'PRICE_FILTER')?.tickSize;
    list.push({
      symbol: s.symbol,
      displayName: `${base}/${s.quoteAsset || 'USDT'}`,
      provider: 'binancefx',
      category: tradFiCategory(base),
      baseAsset: base,
      quoteAsset: s.quoteAsset || 'USDT',
      precision: tickSizeToPrecision(tick),
      marketDisplay: 'Binance TradFi',
    });
  }
  list.sort((a, b) => a.symbol.localeCompare(b.symbol));
  if (list.length) cachedTradFi = list;
  return list;
}

export function subscribeBinanceDepth(
  symbol: string,
  onDepth: (snapshot: OrderBookSnapshot) => void
): () => void {
  let closed = false;
  let ws: WebSocket | null = null;
  let retryTimer: number | null = null;

  const connect = () => {
    if (closed) return;
    const stream = `${symbol.toLowerCase()}@depth20@100ms`;
    ws = new WebSocket(`${WS_BASE}/${stream}`);

    ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data);
        if (!Array.isArray(msg?.bids) || !Array.isArray(msg?.asks)) return;

        let bidAcc = 0;
        const bids = msg.bids.slice(0, 18).map((row: [string, string]) => {
          const price = Number(row[0]);
          const size = Number(row[1]);
          bidAcc += size;
          return { price, size, total: bidAcc };
        });

        let askAcc = 0;
        const asks = msg.asks.slice(0, 18).map((row: [string, string]) => {
          const price = Number(row[0]);
          const size = Number(row[1]);
          askAcc += size;
          return { price, size, total: askAcc };
        });

        onDepth({
          symbol: symbol.toUpperCase(),
          bids,
          asks,
          lastUpdateId: Number(msg.lastUpdateId || Date.now()),
        });
      } catch {
        // Ignore
      }
    };

    ws.onclose = () => {
      if (closed) return;
      retryTimer = window.setTimeout(connect, 2500);
    };
  };

  connect();

  return () => {
    closed = true;
    if (retryTimer !== null) window.clearTimeout(retryTimer);
    if (ws && ws.readyState <= WebSocket.OPEN) ws.close();
  };
}

export interface MiniTickerItem {
  symbol: string;
  close: number;
  open: number;
  high: number;
  low: number;
  volume: number;
  quoteVolume: number;
}

export function subscribeBinanceMiniTickers(
  onTickers: (map: Record<string, MiniTickerItem>) => void,
  market: BinanceMarket = 'spot'
): () => void {
  let closed = false;
  let ws: WebSocket | null = null;
  let retryTimer: number | null = null;

  const connect = () => {
    if (closed) return;
    ws = new WebSocket(`${wsBase(market)}/!miniTicker@arr`);
    ws.onmessage = (evt) => {
      try {
        const arr = JSON.parse(evt.data);
        if (!Array.isArray(arr)) return;
        const map: Record<string, MiniTickerItem> = {};
        for (const t of arr) {
          if (!t?.s) continue;
          map[t.s] = {
            symbol: t.s,
            close: Number(t.c),
            open: Number(t.o),
            high: Number(t.h),
            low: Number(t.l),
            volume: Number(t.v),
            quoteVolume: Number(t.q),
          };
        }
        onTickers(map);
      } catch {
        // Ignore
      }
    };
    ws.onclose = () => {
      if (closed) return;
      retryTimer = window.setTimeout(connect, 3000);
    };
  };

  connect();
  return () => {
    closed = true;
    if (retryTimer !== null) window.clearTimeout(retryTimer);
    if (ws && ws.readyState <= WebSocket.OPEN) ws.close();
  };
}
