/**
 * Browser side of the live broker feeds (Pepperstone, IC Markets, Capital.com, FXCM). The server (server/brokers.ts) holds the
 * credentials and talks to the broker; this file only reads /api/broker/* and turns the live bid into candles.
 */
import type { Candle, ConnectionStatus, DataSource, ProviderId, SymbolInfo, Timeframe } from '../types/trading';
import { timeframeToMs } from '../utils/format';

export type BrokerId = 'pepperstone' | 'icmarkets' | 'capital' | 'fxcm';
export const BROKERS: { id: BrokerId; label: string }[] = [
  { id: 'pepperstone', label: 'Pepperstone' },
  { id: 'icmarkets', label: 'IC Markets' },
  { id: 'capital', label: 'Capital.com' },
  { id: 'fxcm', label: 'FXCM' },
];
export const isBrokerProvider = (p: unknown): p is BrokerId => BROKERS.some((b) => b.id === p);

/** The name the app shows for a data provider. */
export function providerLabel(p: ProviderId): string {
  if (p === 'binance') return 'Binance';
  if (p === 'binancefx') return 'Binance TradFi';
  if (p === 'bybit') return 'Bybit';
  if (p === 'bybittf') return 'Bybit TradFi';
  if (p === 'deriv') return 'Deriv';
  return BROKERS.find((b) => b.id === p)?.label ?? String(p);
}

export interface BrokerStatus {
  label: string;
  configured: boolean;
  state: string;
  accountType?: 'demo' | 'live';
  error?: string;
  missing?: string[];
}

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const r = await fetch(url, { signal });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Broker request failed (${r.status})`);
  return j as T;
}

export const fetchBrokerStatus = () => getJson<Record<BrokerId, BrokerStatus>>('/api/broker/status');

/** The watchlist heading a newly added symbol goes under: broker symbols under their broker, so they are never filed as Deriv. */
export function watchlistSection(sym: Pick<SymbolInfo, 'provider' | 'category'>): string {
  if (isBrokerProvider(sym.provider)) return providerLabel(sym.provider);
  return sym.category === 'crypto' ? 'Crypto Spot' : 'Deriv Markets';
}

/** Colour of each provider's small label in the watchlist and the symbol search. */
export const PROVIDER_COLOR: Record<ProviderId, string> = {
  deriv: '#E5333E',
  binance: '#B88A00',
  binancefx: '#B88A00',
  bybit: '#E07B00',
  bybittf: '#E07B00',
  pepperstone: '#C2327D',
  icmarkets: '#2563EB',
  capital: '#0E9F8E',
  fxcm: '#7C3AED',
};

/** Rough category from the symbol name (brokers do not send one in the symbol list). */
export function guessCategory(name: string): SymbolInfo['category'] {
  const n = name.toUpperCase();
  if (/^(XAU|XAG|XPT|XPD)/.test(n) || /OIL|BRENT|WTI|XTI|XBR|NGAS|NATGAS|COPPER/.test(n)) return 'commodities';
  if (/^(BTC|ETH|LTC|XRP|ADA|SOL|DOGE|BCH|DOT|LINK|BNB)/.test(n)) return 'crypto';
  if (/^[A-Z]{6}$/.test(n) && /^(AUD|CAD|CHF|EUR|GBP|JPY|NZD|USD|SEK|NOK|DKK|SGD|HKD|MXN|ZAR|TRY|PLN|CZK|HUF|CNH)/.test(n)) return 'forex';
  return 'indices';
}
function guessPrecision(name: string, cat: SymbolInfo['category']): number {
  if (cat === 'forex') return /JPY$/.test(name.toUpperCase()) ? 3 : 5;
  return 2;
}

const symbolCache = new Map<BrokerId, SymbolInfo[]>();
interface BrokerSymbolRow { name: string; description?: string; category?: string; group?: string; precision?: number }
const CATEGORIES: SymbolInfo['category'][] = ['crypto', 'synthetics', 'forex', 'commodities', 'indices', 'stocks'];

/** One row of a broker's symbol list as the app's own symbol (the broker may say its category and decimals). */
function toSymbolInfo(id: BrokerId, s: BrokerSymbolRow): SymbolInfo {
  const label = providerLabel(id);
  const category = CATEGORIES.includes(s.category as SymbolInfo['category']) ? (s.category as SymbolInfo['category']) : guessCategory(s.name);
  return {
    symbol: s.name,
    displayName: s.description || s.name,
    provider: id,
    category,
    precision: s.precision ?? guessPrecision(s.name, category),
    marketDisplay: label,
    submarketDisplay: s.group || category,
  };
}

/** The category the broker itself gave a symbol (from the list already downloaded), if known. */
export function cachedBrokerCategory(id: BrokerId, symbol: string): SymbolInfo['category'] | undefined {
  return symbolCache.get(id)?.find((s) => s.symbol === symbol)?.category;
}

export async function fetchBrokerSymbols(id: BrokerId, force = false): Promise<SymbolInfo[]> {
  if (!force && symbolCache.has(id)) return symbolCache.get(id)!;
  const j = await getJson<{ symbols: BrokerSymbolRow[] }>(`/api/broker/${id}/symbols`);
  const list = j.symbols.map((s) => toSymbolInfo(id, s));
  symbolCache.set(id, list);
  return list;
}

/** Search a broker's whole catalogue by name or code (Capital.com). Anything the full list lacks is found here. */
export async function searchBrokerSymbols(id: BrokerId, q: string, signal?: AbortSignal): Promise<SymbolInfo[]> {
  const j = await getJson<{ symbols: BrokerSymbolRow[] }>(`/api/broker/${id}/search?q=${encodeURIComponent(q)}`, signal);
  return j.symbols.map((s) => toSymbolInfo(id, s));
}

export interface BrokerQuote {
  price: number;
  /** Change since the previous day's close, in percent. */
  changePct?: number;
  prevClose?: number;
  high?: number;
  low?: number;
}

/**
 * Live prices for the broker symbols of a watchlist: one server stream per broker. The server first sends a snapshot
 * (last price, previous close, day high and low) and then every tick, so a closed market still shows its last price.
 * Items from other providers are ignored. Returns the function that stops everything.
 */
export function subscribeBrokerQuotes(
  items: { provider: ProviderId; symbol: string }[],
  onQuote: (provider: BrokerId, symbol: string, q: BrokerQuote) => void,
  opts: { base?: string; EventSourceCtor?: typeof EventSource } = {}
): () => void {
  const byBroker = new Map<BrokerId, Set<string>>();
  for (const it of items) {
    if (!isBrokerProvider(it.provider)) continue;
    if (!byBroker.has(it.provider)) byBroker.set(it.provider, new Set());
    byBroker.get(it.provider)!.add(it.symbol);
  }
  const ES = opts.EventSourceCtor ?? EventSource;
  const sources: EventSource[] = [];
  for (const [id, set] of byBroker) {
    const snap: Record<string, { prevClose?: number; changePct?: number; high?: number; low?: number }> = {};
    const es = new ES(`${opts.base ?? ''}/api/broker/${id}/quotes?symbols=${encodeURIComponent([...set].join(','))}`);
    es.addEventListener('snapshot', (ev) => {
      try {
        const m = JSON.parse((ev as MessageEvent).data) as Record<string, { bid?: number; ask?: number; prevClose?: number; changePct?: number; high?: number; low?: number }>;
        for (const [sym, q] of Object.entries(m)) {
          snap[sym] = { prevClose: q.prevClose, changePct: q.changePct, high: q.high, low: q.low };
          const price = q.bid ?? q.ask;
          if (price != null && price > 0) onQuote(id, sym, { price, changePct: q.changePct, prevClose: q.prevClose, high: q.high, low: q.low });
        }
      } catch { /* ignore a bad message */ }
    });
    es.onmessage = (ev) => {
      try {
        const t = JSON.parse(ev.data) as { s: string; bid?: number; ask?: number };
        const price = t.bid ?? t.ask;
        if (!t.s || price == null || !(price > 0)) return;
        const b = snap[t.s];
        const changePct = b?.prevClose && b.prevClose > 0 ? ((price - b.prevClose) / b.prevClose) * 100 : b?.changePct;
        onQuote(id, t.s, { price, changePct, prevClose: b?.prevClose, high: b?.high, low: b?.low });
      } catch { /* ignore a bad message */ }
    };
    // EventSource reconnects by itself and the server sends a fresh snapshot each time
    sources.push(es);
  }
  return () => sources.forEach((es) => es.close());
}

/**
 * Folds one live price into the running candle. The candle length is kept from the last real candle, so the day
 * and week candles keep the broker's own open time (for example 22:00 UTC). Returns null for a late tick.
 */
export function applyTick(cur: Candle | null, tfMs: number, ts: number, price: number): Candle | null {
  if (!isFinite(price) || price <= 0) return cur;
  if (!cur) {
    const t = Math.floor(ts / tfMs) * tfMs;
    return { time: t, open: price, high: price, low: price, close: price, volume: 1, closed: false, isTickVolume: true };
  }
  if (ts < cur.time) return null;
  if (ts < cur.time + tfMs) {
    return { ...cur, high: Math.max(cur.high, price), low: Math.min(cur.low, price), close: price, volume: cur.volume + 1, closed: false };
  }
  const k = Math.floor((ts - cur.time) / tfMs);
  return { time: cur.time + k * tfMs, open: price, high: price, low: price, close: price, volume: 1, closed: false, isTickVolume: true };
}

export function brokerDataSource(id: BrokerId): DataSource {
  const history = async (symbol: string, tf: Timeframe, endTime?: number, limit = 1000): Promise<Candle[]> => {
    const q = new URLSearchParams({ symbol, tf: String(tf), limit: String(limit) });
    // the chart asks for older candles with the time of its oldest candle: stay strictly before it
    if (endTime) q.set('end', String(endTime - 1));
    const j = await getJson<{ candles: Candle[] }>(`/api/broker/${id}/candles?${q}`);
    return j.candles.map((c) => ({ ...c, closed: true }));
  };

  return {
    history,
    subscribe(symbol, tf, onBar, onStatus, onGapFill) {
      const tfMs = timeframeToMs(tf);
      let stopped = false;
      let es: EventSource | null = null;
      let cur: Candle | null = null;
      const status = (s: ConnectionStatus) => { if (!stopped) onStatus?.(s); };

      // The last few real candles: re-read every minute so volume and the exact open times stay right.
      const sync = async () => {
        try {
          const h = await history(symbol, tf, undefined, 3);
          if (stopped || h.length === 0) return;
          onGapFill?.(h);
          const last = h[h.length - 1];
          if (!cur || last.time > cur.time) cur = { ...last, closed: false };
          else if (last.time === cur.time) cur = { ...cur, high: Math.max(cur.high, last.high), low: Math.min(cur.low, last.low), volume: Math.max(cur.volume, last.volume), closed: false };
        } catch { /* the stream still works without it */ }
      };

      status('connecting');
      void sync().then(() => {
        if (stopped) return;
        es = new EventSource(`/api/broker/${id}/stream?symbol=${encodeURIComponent(symbol)}`);
        es.onopen = () => status('connected');
        es.onerror = () => status('reconnecting'); // EventSource reconnects by itself
        es.addEventListener('problem', (ev) => { status('error'); void ev; });
        es.onmessage = (ev) => {
          try {
            const t = JSON.parse(ev.data) as { t: number; bid?: number; ask?: number };
            const price = t.bid ?? t.ask;
            if (price == null) return;
            const next = applyTick(cur, tfMs, t.t || Date.now(), price);
            if (!next || stopped) return;
            cur = next;
            status('connected');
            onBar(next);
          } catch { /* ignore a bad message */ }
        };
      });
      const timer = setInterval(sync, 60_000);
      return () => { stopped = true; clearInterval(timer); es?.close(); };
    },
  };
}
