/**
 * Bybit market data (public V5 API). No API key is needed: candles, symbol lists and live prices are public.
 *
 * Two providers use this file:
 *   'bybit'   - every Bybit crypto market: Spot, USDT/USDC perpetuals + dated futures, Inverse.
 *   'bybittf' - Bybit TradFi: stock, ETF, commodity (gold, silver, oil...) and forex perpetuals,
 *               pre-IPO stock perpetuals, xStocks (tokenized stocks, spot) and tokenized gold (XAUT, PAXG).
 *
 * Bybit uses the same name for different products (BTCUSDT is both a spot pair and a perpetual), so the
 * app's symbol carries the market: `BTCUSDT` = spot, `BTCUSDT.P` = linear perpetual, `BTCUSD.I` = inverse.
 * parseBybitSymbol() turns an app symbol back into Bybit's category + name.
 *
 * Bybit's MT5 CFDs (the "CFD" tab of TradFi on bybit.com) are NOT in the V5 API, so they cannot be listed here.
 */
import type { Bar, ConnectionStatus, DataSource, SymbolInfo, Timeframe } from '../types/trading';
import { timeframeToMs } from '../utils/format';
import { aggregateBarsToBucket } from './binanceApi';

export type BybitCategory = 'spot' | 'linear' | 'inverse';

const REST_HOSTS = ['https://api.bybit.com', 'https://api.bytick.com'];
const WS_HOSTS = ['wss://stream.bybit.com', 'wss://stream.bytick.com'];
/** Same-origin proxy served by server/bybit.ts: used when the browser cannot reach Bybit directly (CORS, blocked host). */
const PROXY_BASE = '/api/bybit';

/** Bybit's kline interval for each timeframe it has natively. Anything else is built from a smaller one. */
const NATIVE: Record<string, string> = {
  '1m': '1', '3m': '3', '5m': '5', '15m': '15', '30m': '30',
  '1h': '60', '2h': '120', '4h': '240', '6h': '360', '12h': '720',
  '1d': 'D', '1w': 'W', '1M': 'M',
};

export function parseBybitSymbol(symbol: string): { category: BybitCategory; api: string } {
  if (symbol.endsWith('.P')) return { category: 'linear', api: symbol.slice(0, -2) };
  if (symbol.endsWith('.I')) return { category: 'inverse', api: symbol.slice(0, -2) };
  // Dated futures (BTC-26DEC26) and USDC perpetuals (BTCPERP) only exist as linear contracts.
  if (symbol.includes('-') || /PERP$/.test(symbol)) return { category: 'linear', api: symbol };
  return { category: 'spot', api: symbol };
}

export function resolveBybitBaseTf(tf: Timeframe): { interval: string; baseMs: number; factor: number; bucketMs: number } {
  const bucketMs = timeframeToMs(tf);
  const native = NATIVE[tf];
  if (native) return { interval: native, baseMs: bucketMs, factor: 1, bucketMs };
  const candidates: [string, number][] = [['D', 86_400_000], ['60', 3_600_000], ['15', 900_000], ['5', 300_000], ['1', 60_000]];
  for (const [interval, ms] of candidates) {
    if (bucketMs >= ms && bucketMs % ms === 0) return { interval, baseMs: ms, factor: bucketMs / ms, bucketMs };
  }
  // Under a minute (1s): Bybit has no such candles, the 1-minute candle is the finest there is.
  return { interval: '1', baseMs: 60_000, factor: 1, bucketMs: 60_000 };
}

async function bybitGet(path: string, params: Record<string, string | number | undefined>): Promise<any> {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') qs.set(k, String(v));
  const urls = [...REST_HOSTS.map((h) => `${h}${path}?${qs}`), `${PROXY_BASE}${path}?${qs}`];
  let last: unknown = new Error('Bybit request failed');
  for (const url of urls) {
    try {
      const res = await fetch(url);
      if (!res.ok) { last = new Error(`HTTP ${res.status}`); continue; }
      const json = await res.json();
      if (json?.retCode !== 0) throw Object.assign(new Error(json?.retMsg || 'Bybit error'), { definitive: true });
      return json.result;
    } catch (err: any) {
      last = err;
      if (err?.definitive) throw err; // Bybit answered and said no (bad symbol...): other hosts would say the same
    }
  }
  throw last instanceof Error ? last : new Error('Bybit request failed');
}

/** All pages of an instruments-info style list. */
async function bybitList(params: Record<string, string | number | undefined>): Promise<any[]> {
  const rows: any[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 20; page++) {
    const result = await bybitGet('/v5/market/instruments-info', { limit: 1000, ...params, cursor });
    if (Array.isArray(result?.list)) rows.push(...result.list);
    cursor = result?.nextPageCursor || undefined;
    if (!cursor) break;
  }
  return rows;
}

/* ---------------------------------------------------------------- candles */

async function fetchRawKlines(category: BybitCategory, api: string, interval: string, baseMs: number, limit: number, endMs?: number): Promise<Bar[]> {
  const result = await bybitGet('/v5/market/kline', {
    category, symbol: api, interval, limit: Math.max(1, Math.min(1000, limit)),
    end: endMs !== undefined ? Math.floor(endMs) : undefined,
  });
  const rows: string[][] = Array.isArray(result?.list) ? result.list : [];
  const now = Date.now();
  const ms = interval === 'M' ? 31 * 86_400_000 : baseMs;
  return rows
    .map((k) => ({
      time: Number(k[0]), open: Number(k[1]), high: Number(k[2]), low: Number(k[3]), close: Number(k[4]),
      volume: Number(k[5]), closed: now >= Number(k[0]) + ms, isTickVolume: false,
    }))
    .sort((a, b) => a.time - b.time); // Bybit sends newest first
}

export async function fetchBybitKlines(symbol: string, tf: Timeframe, limit = 1000, endTimeMs?: number): Promise<Bar[]> {
  const { category, api } = parseBybitSymbol(symbol);
  const { interval, baseMs, factor, bucketMs } = resolveBybitBaseTf(tf);
  if (factor === 1) return fetchRawKlines(category, api, interval, baseMs, limit, endTimeMs);

  // A timeframe Bybit does not have (45m, 8h, 3d...): page back through a smaller candle and merge.
  const want = Math.min(limit * factor + factor, 6000);
  let raw: Bar[] = [];
  let end = endTimeMs;
  let exhausted = false;
  while (raw.length < want) {
    const n = Math.min(1000, want - raw.length);
    const page = await fetchRawKlines(category, api, interval, baseMs, n, end);
    if (page.length === 0) { exhausted = true; break; }
    raw = page.concat(raw);
    end = page[0].time - 1;
    if (page.length < n) { exhausted = true; break; }
  }
  let agg = aggregateBarsToBucket(raw, bucketMs);
  // The oldest merged candle may be missing its first parts (the page cut it): drop it unless it is the true start of history.
  if (!exhausted && agg.length > 1 && raw.length > 0 && raw[0].time > agg[0].time) agg = agg.slice(1);
  return agg.length > limit ? agg.slice(agg.length - limit) : agg;
}

export function subscribeBybitKline(
  symbol: string,
  tf: Timeframe,
  onBar: (bar: Bar) => void,
  onStatus?: (status: ConnectionStatus) => void,
  onGapFill?: (bars: Bar[]) => void
): () => void {
  const { category, api } = parseBybitSymbol(symbol);
  const { interval, baseMs, factor, bucketMs } = resolveBybitBaseTf(tf);
  let closed = false;
  let ws: WebSocket | null = null;
  let retryTimer: number | null = null;
  let pingTimer: number | null = null;
  let attempt = 0;

  // A custom candle is built from smaller ones; seed them first so a chart opened mid-candle starts with the right open/high/low.
  const parts = new Map<number, Bar>();
  let seeded = factor === 1;
  let lastPart: Bar | null = null;
  const emitCustom = () => {
    if (!lastPart) return;
    const start = Math.floor(lastPart.time / bucketMs) * bucketMs;
    const end = start + bucketMs;
    const inBucket: Bar[] = [];
    for (const [t, b] of parts) {
      if (t >= start && t < end) inBucket.push(b);
      else if (t < start - bucketMs * 2) parts.delete(t);
    }
    inBucket.sort((a, b) => a.time - b.time);
    if (!inBucket.length) return;
    onBar({
      time: start, open: inBucket[0].open, high: Math.max(...inBucket.map((p) => p.high)),
      low: Math.min(...inBucket.map((p) => p.low)), close: inBucket[inBucket.length - 1].close,
      volume: inBucket.reduce((s, p) => s + p.volume, 0), closed: Date.now() >= end, isTickVolume: false,
    });
  };
  const seed = () => {
    if (factor === 1) return;
    fetchRawKlines(category, api, interval, baseMs, factor * 2 + 2)
      .then((rows) => {
        if (closed) return;
        for (const r of rows) if (!parts.has(r.time) || r.closed) parts.set(r.time, r);
        seeded = true;
        emitCustom();
      })
      .catch(() => { seeded = true; emitCustom(); });
  };

  const stopPing = () => { if (pingTimer !== null) { window.clearInterval(pingTimer); pingTimer = null; } };
  const scheduleReconnect = () => {
    if (closed) return;
    attempt += 1;
    onStatus?.('reconnecting');
    if (retryTimer !== null) window.clearTimeout(retryTimer);
    retryTimer = window.setTimeout(connect, Math.min(15000, 1000 * Math.pow(1.6, Math.min(attempt, 6))));
  };

  const connect = () => {
    if (closed) return;
    onStatus?.(attempt === 0 ? 'connecting' : 'reconnecting');
    const isReconnect = attempt > 0;
    const host = WS_HOSTS[attempt % WS_HOSTS.length];
    try {
      ws = new WebSocket(`${host}/v5/public/${category}`);
    } catch {
      scheduleReconnect();
      return;
    }
    ws.onopen = () => {
      attempt = 0;
      onStatus?.('connected');
      ws?.send(JSON.stringify({ op: 'subscribe', args: [`kline.${interval}.${api}`] }));
      stopPing();
      pingTimer = window.setInterval(() => { if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ op: 'ping' })); }, 20_000);
      seed();
      if (isReconnect && onGapFill) {
        fetchBybitKlines(symbol, tf, 500).then((bars) => { if (!closed && bars.length) onGapFill(bars); }).catch(() => {});
      }
    };
    ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data);
        if (typeof msg?.topic !== 'string' || !msg.topic.startsWith('kline.') || !Array.isArray(msg.data)) return;
        for (const k of msg.data) {
          const bar: Bar = {
            time: Number(k.start), open: Number(k.open), high: Number(k.high), low: Number(k.low), close: Number(k.close),
            volume: Number(k.volume), closed: Boolean(k.confirm), isTickVolume: false,
          };
          if (factor === 1) onBar(bar);
          else { parts.set(bar.time, bar); lastPart = bar; if (seeded) emitCustom(); }
        }
      } catch { /* ignore a malformed frame */ }
    };
    ws.onerror = () => onStatus?.('error');
    ws.onclose = () => { stopPing(); if (!closed) scheduleReconnect(); };
  };

  const handleOnline = () => {
    if (closed || (ws && ws.readyState === WebSocket.OPEN)) return;
    if (retryTimer !== null) window.clearTimeout(retryTimer);
    attempt = Math.max(1, attempt);
    connect();
  };
  window.addEventListener('online', handleOnline);
  connect();

  return () => {
    closed = true;
    window.removeEventListener('online', handleOnline);
    if (retryTimer !== null) window.clearTimeout(retryTimer);
    stopPing();
    if (ws && ws.readyState <= WebSocket.OPEN) ws.close();
  };
}


/* ------------------------------------------------------------ live tickers */

export interface BybitTickerQuote {
  price: number;
  changePct: number;
  high24h: number;
  low24h: number;
  vol24h: number;
  prevClose: number;
}

/**
 * Live prices for watchlist rows (Bybit crypto and Bybit TradFi). Polls Bybit's public tickers every few seconds:
 * one request per market (spot / linear / inverse), or one per symbol when only a few are listed.
 * Results are keyed by the app symbol (BTCUSDT, BTCUSDT.P ...), so they match the watchlist rows directly.
 */
export function subscribeBybitTickers(
  symbols: string[],
  onQuotes: (map: Record<string, BybitTickerQuote>) => void,
  intervalMs = 3000
): () => void {
  let closed = false;
  let timer: number | null = null;
  const byCategory = new Map<BybitCategory, Map<string, string>>(); // category -> (bybit name -> app symbol)
  for (const sym of new Set(symbols)) {
    const { category, api } = parseBybitSymbol(sym);
    if (!byCategory.has(category)) byCategory.set(category, new Map());
    byCategory.get(category)!.set(api, sym);
  }

  const poll = async () => {
    if (closed) return;
    const out: Record<string, BybitTickerQuote> = {};
    await Promise.all([...byCategory.entries()].map(async ([category, names]) => {
      const queries = names.size <= 3 ? [...names.keys()].map((symbol) => ({ category, symbol })) : [{ category }];
      for (const q of queries) {
        try {
          const result = await bybitGet('/v5/market/tickers', q);
          for (const t of Array.isArray(result?.list) ? result.list : []) {
            const appSym = names.get(t.symbol);
            const price = Number(t.lastPrice);
            if (!appSym || !(price > 0)) continue;
            out[appSym] = {
              price,
              changePct: Number(t.price24hPcnt) * 100 || 0,
              high24h: Number(t.highPrice24h) || 0,
              low24h: Number(t.lowPrice24h) || 0,
              vol24h: Number(t.volume24h) || 0,
              prevClose: Number(t.prevPrice24h) || 0,
            };
          }
        } catch { /* one market failing must not stop the others; the next poll tries again */ }
      }
    }));
    if (!closed && Object.keys(out).length) onQuotes(out);
    if (!closed) timer = window.setTimeout(poll, intervalMs);
  };
  poll();
  return () => { closed = true; if (timer !== null) window.clearTimeout(timer); };
}

/** One data source serves both providers: the symbol itself says which Bybit market to read. */
export const bybitDataSource: DataSource = {
  history: (symbol: string, tf: Timeframe, endTime?: number, limit = 1000) => fetchBybitKlines(symbol, tf, limit, endTime),
  subscribe: subscribeBybitKline,
};

/* ---------------------------------------------------------------- symbol lists */

function precisionOf(tickSize?: string): number {
  if (!tickSize) return 2;
  const n = parseFloat(tickSize);
  if (!Number.isFinite(n) || n >= 1) return 2;
  const s = tickSize.replace(/0+$/, '');
  const dot = s.indexOf('.');
  return dot === -1 ? 2 : Math.max(2, s.length - dot - 1);
}

const appSymbol = (category: BybitCategory, row: any): string => {
  const perpetual = /Perpetual/.test(row.contractType || '');
  if (category === 'linear') return perpetual ? `${row.symbol}.P` : row.symbol;
  if (category === 'inverse') return `${row.symbol}.I`;
  return row.symbol;
};

function toInfo(category: BybitCategory, row: any, extra: Partial<SymbolInfo>): SymbolInfo {
  const base = row.baseCoin || row.symbol;
  const quote = row.quoteCoin || '';
  const kind = category === 'spot' ? '' : /Perpetual/.test(row.contractType || '') ? ' Perp' : ' Future';
  return {
    symbol: appSymbol(category, row),
    displayName: `${base}${quote ? '/' + quote : ''}${kind}`,
    provider: 'bybit',
    category: 'crypto',
    baseAsset: base,
    quoteAsset: quote,
    precision: precisionOf(row.priceFilter?.tickSize),
    ...extra,
  };
}

let cryptoCache: SymbolInfo[] | null = null;
let tradFiCache: SymbolInfo[] | null = null;

export const BYBIT_TRADFI_GROUPS = ['Stocks', 'ETF', 'Commodities', 'Forex', 'Pre-IPO', 'xStocks', 'Tokenized Gold'] as const;
export type BybitTradFiGroup = (typeof BYBIT_TRADFI_GROUPS)[number];

/**
 * Bybit TradFi, read live from Bybit: nothing is hard-coded, so new listings appear by themselves.
 * Groups follow Bybit's own docs (TradFi Integration): linear symbolType stock / ETF / commodity / forex,
 * stock + status PreLaunch (pre-IPO), spot xstocks, and the tokenized gold contracts (XAUT, PAXG).
 */
export async function fetchBybitTradFiSymbols(): Promise<SymbolInfo[]> {
  if (tradFiCache) return tradFiCache;
  const jobs: { group: BybitTradFiGroup; category: BybitCategory; params: Record<string, string> }[] = [
    { group: 'Stocks', category: 'linear', params: { symbolType: 'stock' } },
    { group: 'Pre-IPO', category: 'linear', params: { symbolType: 'stock', status: 'PreLaunch' } },
    { group: 'ETF', category: 'linear', params: { symbolType: 'ETF' } },
    { group: 'Commodities', category: 'linear', params: { symbolType: 'commodity' } },
    { group: 'Forex', category: 'linear', params: { symbolType: 'forex' } },
    { group: 'xStocks', category: 'spot', params: { symbolType: 'xstocks' } },
    { group: 'Tokenized Gold', category: 'linear', params: { baseCoin: 'XAUT' } },
    { group: 'Tokenized Gold', category: 'linear', params: { baseCoin: 'PAXG' } },
    { group: 'Tokenized Gold', category: 'spot', params: { symbol: 'XAUTUSDT' } },
  ];
  const settled = await Promise.allSettled(jobs.map((j) => bybitList({ category: j.category, ...j.params })));
  const byKey = new Map<string, SymbolInfo>();
  let firstError: unknown;
  settled.forEach((r, i) => {
    if (r.status === 'rejected') { firstError ??= r.reason; return; }
    const { group, category } = jobs[i];
    for (const row of r.value) {
      if (row.status && row.status !== 'Trading' && row.status !== 'PreLaunch') continue;
      const cat: SymbolInfo['category'] = group === 'Forex' ? 'forex' : group === 'Commodities' || group === 'Tokenized Gold' ? 'commodities' : 'indices';
      const info = toInfo(category, row, {
        provider: 'bybittf',
        category: cat,
        marketDisplay: 'Bybit TradFi',
        submarketDisplay: group,
        aliases: [row.fullName, row.underlyingTicker, row.baseCoin].filter(Boolean),
      });
      byKey.set(`${info.symbol}`, info);
    }
  });
  if (byKey.size === 0 && firstError) throw firstError instanceof Error ? firstError : new Error('Bybit TradFi request failed');
  const list = [...byKey.values()].sort((a, b) => String(a.submarketDisplay).localeCompare(String(b.submarketDisplay)) || a.symbol.localeCompare(b.symbol));
  if (list.length) tradFiCache = list;
  return list;
}

/** Every Bybit crypto market: spot pairs, linear perpetuals and dated futures, inverse contracts. TradFi products are left out (they have their own tab). */
export async function fetchBybitSymbols(): Promise<SymbolInfo[]> {
  if (cryptoCache) return cryptoCache;
  const tradFi = await fetchBybitTradFiSymbols().catch(() => [] as SymbolInfo[]);
  const skip = new Set(tradFi.map((s) => s.symbol));
  const jobs: BybitCategory[] = ['spot', 'linear', 'inverse'];
  const settled = await Promise.allSettled(jobs.map((category) => bybitList({ category, status: 'Trading' })));
  const out: SymbolInfo[] = [];
  let firstError: unknown;
  settled.forEach((r, i) => {
    if (r.status === 'rejected') { firstError ??= r.reason; return; }
    const category = jobs[i];
    for (const row of r.value) {
      if (row.status && row.status !== 'Trading') continue;
      const marketDisplay = category === 'spot' ? 'Bybit Spot' : category === 'linear' ? 'Bybit Perpetual' : 'Bybit Inverse';
      const submarketDisplay = category === 'spot' ? 'Spot' : `${row.quoteCoin || ''} ${/Perpetual/.test(row.contractType || '') ? 'Perp' : 'Future'}`.trim();
      const info = toInfo(category, row, { marketDisplay, submarketDisplay });
      if (skip.has(info.symbol)) continue;
      out.push(info);
    }
  });
  if (out.length === 0 && firstError) throw firstError instanceof Error ? firstError : new Error('Bybit request failed');
  out.sort((a, b) => a.symbol.localeCompare(b.symbol));
  if (out.length) cryptoCache = out;
  return out;
}
