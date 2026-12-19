import type { Bar, ConnectionStatus, DataSource, SymbolInfo, Timeframe } from '../types/trading';
import { timeframeToMs, timeframeToSeconds } from '../utils/format';

/*
 * Deriv public market data. No app id, token or login is needed.
 * Reference: https://developers.deriv.com/docs/workflows/
 */
const DERIV_WS_URL = 'wss://api.derivws.com/trading/v1/options/ws/public';

const CONNECT_TIMEOUT_MS = 15_000;
const REQUEST_TIMEOUT_MS = 20_000;
const MARKET_CLOSED_RETRY_MS = 60_000;

export class DerivApiError extends Error {
  code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
  }
}

function errorCode(err: unknown): string {
  return String((err as { code?: unknown })?.code ?? '').toLowerCase();
}

function isMarketClosedErr(err: unknown): boolean {
  if (!err) return false;
  const code = errorCode(err);
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    code.includes('marketisclosed') ||
    code.includes('marketclosed') ||
    msg.includes('presently closed') ||
    msg.includes('market is closed') ||
    msg.includes('trading is suspended')
  );
}

function isPermanentErr(err: unknown): boolean {
  const code = errorCode(err);
  return code.includes('invalidsymbol') || code.includes('unrecognisedsymbol');
}

export interface TickListener {
  onTick: (quote: number, epochSeconds: number) => void;
  onMarketState?: (closed: boolean) => void;
  onError?: (message: string) => void;
}

interface TickStream {
  listeners: Set<TickListener>;
  subscriptionId: string | null;
  starting: boolean;
  closed: boolean;
  lastMessageAt: number;
  retryTimer: number | null;
}

interface Pending {
  resolve: (data: any) => void;
  reject: (err: Error) => void;
  timer: number;
}

/**
 * One shared socket for the whole app.
 * Deriv allows a single tick subscription per symbol per connection, so every
 * consumer (chart, watchlist, header) shares one stream here.
 */
class DerivSocket {
  private ws: WebSocket | null = null;
  private connecting: Promise<void> | null = null;
  private reqCounter = 1;
  private pending = new Map<number, Pending>();
  private streams = new Map<string, TickStream>();
  private statusListeners = new Set<(s: ConnectionStatus) => void>();
  private reconnectListeners = new Set<() => void>();
  private status: ConnectionStatus = 'connecting';
  private heartbeat: number | null = null;
  private reconnectTimer: number | null = null;
  private attempts = 0;
  private lastMessageAt = 0;
  private openedBefore = false;

  constructor() {
    if (typeof window === 'undefined') return;
    const wake = () => {
      if (document.visibilityState === 'hidden') return;
      // Phones freeze sockets in the background; drop a silent one and start again.
      if (this.ws?.readyState === WebSocket.OPEN && Date.now() - this.lastMessageAt > 40_000) {
        this.drop();
      } else if (this.streams.size > 0 && this.ws?.readyState !== WebSocket.OPEN) {
        this.attempts = 0;
        void this.connect().catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', wake);
  }

  private setStatus(next: ConnectionStatus) {
    if (this.status === next) return;
    this.status = next;
    this.statusListeners.forEach((cb) => cb(next));
  }

  public onStatus(cb: (s: ConnectionStatus) => void): () => void {
    this.statusListeners.add(cb);
    cb(this.status);
    return () => {
      this.statusListeners.delete(cb);
    };
  }

  public onReconnect(cb: () => void): () => void {
    this.reconnectListeners.add(cb);
    return () => {
      this.reconnectListeners.delete(cb);
    };
  }

  private connect(): Promise<void> {
    if (this.ws?.readyState === WebSocket.OPEN) return Promise.resolve();
    if (this.connecting) return this.connecting;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.setStatus(this.openedBefore ? 'reconnecting' : 'connecting');

    this.connecting = new Promise<void>((resolve, reject) => {
      let ws: WebSocket;
      try {
        ws = new WebSocket(DERIV_WS_URL);
      } catch (err) {
        this.connecting = null;
        this.scheduleReconnect();
        reject(err as Error);
        return;
      }
      this.ws = ws;
      const timeout = window.setTimeout(() => ws.close(), CONNECT_TIMEOUT_MS);

      ws.onopen = () => {
        window.clearTimeout(timeout);
        if (this.ws !== ws) return;
        this.connecting = null;
        this.attempts = 0;
        this.lastMessageAt = Date.now();
        this.setStatus('connected');
        this.startHeartbeat();
        resolve();
        this.streams.forEach((_stream, symbol) => void this.startStream(symbol));
        if (this.openedBefore) this.reconnectListeners.forEach((cb) => cb());
        this.openedBefore = true;
      };

      ws.onmessage = (evt) => {
        if (this.ws !== ws) return;
        this.lastMessageAt = Date.now();
        let msg: Record<string, any>;
        try {
          msg = JSON.parse(evt.data);
        } catch {
          return;
        }
        if (msg.msg_type === 'tick' && msg.tick) this.dispatchTick(msg);
        const entry = msg.req_id ? this.pending.get(msg.req_id) : undefined;
        if (!entry) return;
        this.pending.delete(msg.req_id);
        window.clearTimeout(entry.timer);
        if (msg.error) {
          entry.reject(new DerivApiError(msg.error.message || 'Deriv API error', msg.error.code));
        } else {
          entry.resolve(msg);
        }
      };

      ws.onclose = () => {
        window.clearTimeout(timeout);
        reject(new DerivApiError('Could not reach the Deriv server', 'ConnectionFailed'));
        if (this.ws === ws) this.handleClose();
      };
    });

    return this.connecting;
  }

  private drop() {
    const ws = this.ws;
    if (!ws) return;
    this.handleClose();
    ws.close();
  }

  private handleClose() {
    this.ws = null;
    this.connecting = null;
    if (this.heartbeat !== null) window.clearInterval(this.heartbeat);
    this.heartbeat = null;
    this.pending.forEach((p) => {
      window.clearTimeout(p.timer);
      p.reject(new DerivApiError('Deriv connection closed', 'ConnectionFailed'));
    });
    this.pending.clear();
    this.streams.forEach((s) => {
      s.subscriptionId = null;
      s.starting = false;
    });
    this.setStatus('reconnecting');
    this.scheduleReconnect();
  }

  private scheduleReconnect() {
    if (this.reconnectTimer !== null || this.streams.size === 0) return;
    const delay = Math.min(15_000, 1000 * 2 ** this.attempts);
    this.attempts += 1;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect().catch(() => {});
    }, delay);
  }

  private startHeartbeat() {
    if (this.heartbeat !== null) window.clearInterval(this.heartbeat);
    this.heartbeat = window.setInterval(() => {
      if (this.ws?.readyState !== WebSocket.OPEN) return;
      if (Date.now() - this.lastMessageAt > 65_000) {
        this.drop();
        return;
      }
      this.ws.send(JSON.stringify({ ping: 1 }));
      // A stream that goes quiet usually means its market has just closed.
      this.streams.forEach((s, symbol) => {
        if (s.subscriptionId && Date.now() - s.lastMessageAt > 150_000) {
          this.forget(s.subscriptionId);
          s.subscriptionId = null;
          void this.startStream(symbol);
        }
      });
    }, 25_000);
  }

  public async request<T = any>(payload: Record<string, any>): Promise<T> {
    await this.connect();
    const req_id = this.reqCounter++;
    return new Promise<T>((resolve, reject) => {
      if (this.ws?.readyState !== WebSocket.OPEN) {
        reject(new DerivApiError('Deriv connection is not open', 'ConnectionFailed'));
        return;
      }
      const timer = window.setTimeout(() => {
        this.pending.delete(req_id);
        reject(new DerivApiError('Deriv did not answer in time', 'Timeout'));
      }, REQUEST_TIMEOUT_MS);
      this.pending.set(req_id, { resolve, reject, timer });
      this.ws.send(JSON.stringify({ ...payload, req_id }));
    });
  }

  private forget(id: string) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ forget: id }));
  }

  private dispatchTick(msg: Record<string, any>) {
    const symbol: string | undefined = msg.tick.symbol ?? msg.echo_req?.ticks;
    const stream = symbol ? this.streams.get(symbol) : undefined;
    if (!stream) return;
    const quote = Number(msg.tick.quote);
    const epoch = Number(msg.tick.epoch);
    if (!Number.isFinite(quote) || !Number.isFinite(epoch)) return;
    stream.lastMessageAt = Date.now();
    if (stream.closed) {
      stream.closed = false;
      stream.listeners.forEach((l) => l.onMarketState?.(false));
    }
    stream.listeners.forEach((l) => l.onTick(quote, epoch));
  }

  private async startStream(symbol: string) {
    const stream = this.streams.get(symbol);
    if (!stream || stream.starting || stream.subscriptionId) return;
    if (stream.retryTimer !== null) window.clearTimeout(stream.retryTimer);
    stream.retryTimer = null;
    stream.starting = true;
    const retry = (ms: number) => {
      stream.retryTimer = window.setTimeout(() => {
        stream.retryTimer = null;
        void this.startStream(symbol);
      }, ms);
    };
    try {
      const res = await this.request({ ticks: symbol, subscribe: 1 });
      const id: string | undefined = res?.subscription?.id;
      stream.starting = false;
      if (this.streams.get(symbol) !== stream) {
        if (id) this.forget(id);
        return;
      }
      stream.subscriptionId = id ?? null;
      stream.lastMessageAt = Date.now();
    } catch (err) {
      stream.starting = false;
      if (this.streams.get(symbol) !== stream) return;
      if (isMarketClosedErr(err)) {
        stream.closed = true;
        stream.listeners.forEach((l) => l.onMarketState?.(true));
        retry(MARKET_CLOSED_RETRY_MS);
      } else if (isPermanentErr(err)) {
        stream.listeners.forEach((l) => l.onError?.((err as Error).message));
      } else if (errorCode(err) !== 'connectionfailed') {
        // Connection failures are retried by the socket itself.
        retry(5000);
      }
    }
  }

  public subscribeTicks(symbol: string, listener: TickListener): () => void {
    let stream = this.streams.get(symbol);
    if (!stream) {
      stream = {
        listeners: new Set(),
        subscriptionId: null,
        starting: false,
        closed: false,
        lastMessageAt: 0,
        retryTimer: null,
      };
      this.streams.set(symbol, stream);
    }
    const own = stream;
    own.listeners.add(listener);
    if (own.closed) listener.onMarketState?.(true);
    if (this.ws?.readyState === WebSocket.OPEN) void this.startStream(symbol);
    else void this.connect().catch(() => {});

    return () => {
      own.listeners.delete(listener);
      if (own.listeners.size > 0 || this.streams.get(symbol) !== own) return;
      if (own.retryTimer !== null) window.clearTimeout(own.retryTimer);
      if (own.subscriptionId) this.forget(own.subscriptionId);
      this.streams.delete(symbol);
    };
  }
}

export const derivClient = new DerivSocket();

// Curated core Deriv instruments so NQ / NAS100 / Forex / Gold / Silver / Synthetics are always discoverable
export const CURATED_DERIV_SYMBOLS: SymbolInfo[] = [
  { symbol: 'OTC_NDX', displayName: 'US Tech 100 (NQ)', provider: 'deriv', category: 'indices', precision: 2, marketDisplay: 'Deriv · Stock Indices', submarketDisplay: 'Americas', aliases: ['NQ', 'NAS100', 'NASDAQ', 'US100', 'USTEC', 'NDX'] },
  { symbol: 'OTC_SPC', displayName: 'US 500 (S&P 500)', provider: 'deriv', category: 'indices', precision: 2, marketDisplay: 'Deriv · Stock Indices', submarketDisplay: 'Americas', aliases: ['SPX', 'US500', 'SP500', 'ES', 'SPY'] },
  { symbol: 'OTC_DJI', displayName: 'Wall Street 30 (US30)', provider: 'deriv', category: 'indices', precision: 2, marketDisplay: 'Deriv · Stock Indices', submarketDisplay: 'Americas', aliases: ['US30', 'DJI', 'DOW', 'YM', 'DJIA'] },
  { symbol: 'OTC_FTSE', displayName: 'UK 100 (FTSE)', provider: 'deriv', category: 'indices', precision: 2, marketDisplay: 'Deriv · Stock Indices', submarketDisplay: 'Europe', aliases: ['UK100', 'FTSE', 'FTSE100'] },
  { symbol: 'OTC_GDAXI', displayName: 'Germany 40 (DAX)', provider: 'deriv', category: 'indices', precision: 2, marketDisplay: 'Deriv · Stock Indices', submarketDisplay: 'Europe', aliases: ['DAX', 'GER40', 'DE40', 'GDAXI'] },
  { symbol: 'OTC_N225', displayName: 'Japan 225 (Nikkei)', provider: 'deriv', category: 'indices', precision: 2, marketDisplay: 'Deriv · Stock Indices', submarketDisplay: 'Asia', aliases: ['JP225', 'NIKKEI', 'N225'] },
  { symbol: 'frxXAUUSD', displayName: 'Gold / USD (XAU)', provider: 'deriv', category: 'commodities', precision: 2, marketDisplay: 'Deriv · Commodities', submarketDisplay: 'Metals', aliases: ['GOLD', 'XAUUSD', 'XAU', 'GC'] },
  { symbol: 'frxXAGUSD', displayName: 'Silver / USD (XAG)', provider: 'deriv', category: 'commodities', precision: 3, marketDisplay: 'Deriv · Commodities', submarketDisplay: 'Metals', aliases: ['SILVER', 'XAGUSD', 'XAG', 'SI'] },
  { symbol: 'frxXPTUSD', displayName: 'Platinum / USD (XPT)', provider: 'deriv', category: 'commodities', precision: 2, marketDisplay: 'Deriv · Commodities', submarketDisplay: 'Metals', aliases: ['PLATINUM', 'XPTUSD', 'XPT'] },
  { symbol: 'frxXPDUSD', displayName: 'Palladium / USD (XPD)', provider: 'deriv', category: 'commodities', precision: 2, marketDisplay: 'Deriv · Commodities', submarketDisplay: 'Metals', aliases: ['PALLADIUM', 'XPDUSD', 'XPD'] },
  { symbol: 'frxBROUSD', displayName: 'Oil / USD (Brent)', provider: 'deriv', category: 'commodities', precision: 2, marketDisplay: 'Deriv · Commodities', submarketDisplay: 'Energy', aliases: ['OIL', 'BRENT', 'UKOIL', 'CL', 'USOIL'] },
  { symbol: 'frxEURUSD', displayName: 'EUR/USD', provider: 'deriv', category: 'forex', precision: 5, marketDisplay: 'Deriv · Forex', submarketDisplay: 'Major Pairs', aliases: ['EURUSD', 'EUR', 'EURO'] },
  { symbol: 'frxGBPUSD', displayName: 'GBP/USD', provider: 'deriv', category: 'forex', precision: 5, marketDisplay: 'Deriv · Forex', submarketDisplay: 'Major Pairs', aliases: ['GBPUSD', 'CABLE', 'GBP'] },
  { symbol: 'frxUSDJPY', displayName: 'USD/JPY', provider: 'deriv', category: 'forex', precision: 3, marketDisplay: 'Deriv · Forex', submarketDisplay: 'Major Pairs', aliases: ['USDJPY', 'JPY'] },
  { symbol: 'frxAUDUSD', displayName: 'AUD/USD', provider: 'deriv', category: 'forex', precision: 5, marketDisplay: 'Deriv · Forex', submarketDisplay: 'Major Pairs', aliases: ['AUDUSD', 'AUSSIE'] },
  { symbol: 'frxUSDCAD', displayName: 'USD/CAD', provider: 'deriv', category: 'forex', precision: 5, marketDisplay: 'Deriv · Forex', submarketDisplay: 'Major Pairs', aliases: ['USDCAD', 'LOONIE'] },
  { symbol: 'frxUSDCHF', displayName: 'USD/CHF', provider: 'deriv', category: 'forex', precision: 5, marketDisplay: 'Deriv · Forex', submarketDisplay: 'Major Pairs', aliases: ['USDCHF', 'SWISSY'] },
  { symbol: 'frxGBPJPY', displayName: 'GBP/JPY', provider: 'deriv', category: 'forex', precision: 3, marketDisplay: 'Deriv · Forex', submarketDisplay: 'Minor Pairs', aliases: ['GBPJPY', 'GJ'] },
  { symbol: 'frxEURJPY', displayName: 'EUR/JPY', provider: 'deriv', category: 'forex', precision: 3, marketDisplay: 'Deriv · Forex', submarketDisplay: 'Minor Pairs', aliases: ['EURJPY', 'EJ'] },
  { symbol: 'R_100', displayName: 'Volatility 100 Index', provider: 'deriv', category: 'synthetics', precision: 2, marketDisplay: 'Deriv · Derived', submarketDisplay: 'Continuous Indices', aliases: ['V100', 'R100', 'VOL100'] },
  { symbol: 'R_75', displayName: 'Volatility 75 Index', provider: 'deriv', category: 'synthetics', precision: 4, marketDisplay: 'Deriv · Derived', submarketDisplay: 'Continuous Indices', aliases: ['V75', 'R75', 'VOL75'] },
  { symbol: 'R_50', displayName: 'Volatility 50 Index', provider: 'deriv', category: 'synthetics', precision: 4, marketDisplay: 'Deriv · Derived', submarketDisplay: 'Continuous Indices', aliases: ['V50', 'R50'] },
  { symbol: 'R_25', displayName: 'Volatility 25 Index', provider: 'deriv', category: 'synthetics', precision: 3, marketDisplay: 'Deriv · Derived', submarketDisplay: 'Continuous Indices', aliases: ['V25', 'R25'] },
  { symbol: 'R_10', displayName: 'Volatility 10 Index', provider: 'deriv', category: 'synthetics', precision: 3, marketDisplay: 'Deriv · Derived', submarketDisplay: 'Continuous Indices', aliases: ['V10', 'R10'] },
  { symbol: '1HZ100V', displayName: 'Volatility 100 (1s) Index', provider: 'deriv', category: 'synthetics', precision: 2, marketDisplay: 'Deriv · Derived', submarketDisplay: 'Continuous Indices', aliases: ['V100 1S', '1HZ100'] },
  { symbol: '1HZ75V', displayName: 'Volatility 75 (1s) Index', provider: 'deriv', category: 'synthetics', precision: 2, marketDisplay: 'Deriv · Derived', submarketDisplay: 'Continuous Indices', aliases: ['V75 1S', '1HZ75'] },
  { symbol: 'BOOM1000', displayName: 'Boom 1000 Index', provider: 'deriv', category: 'synthetics', precision: 4, marketDisplay: 'Deriv · Derived', submarketDisplay: 'Crash/Boom', aliases: ['BOOM1000'] },
  { symbol: 'CRASH1000', displayName: 'Crash 1000 Index', provider: 'deriv', category: 'synthetics', precision: 4, marketDisplay: 'Deriv · Derived', submarketDisplay: 'Crash/Boom', aliases: ['CRASH1000'] },
  { symbol: 'BOOM500', displayName: 'Boom 500 Index', provider: 'deriv', category: 'synthetics', precision: 4, marketDisplay: 'Deriv · Derived', submarketDisplay: 'Crash/Boom', aliases: ['BOOM500'] },
  { symbol: 'CRASH500', displayName: 'Crash 500 Index', provider: 'deriv', category: 'synthetics', precision: 4, marketDisplay: 'Deriv · Derived', submarketDisplay: 'Crash/Boom', aliases: ['CRASH500'] },
];

const CURATED_ALIAS_MAP = new Map(CURATED_DERIV_SYMBOLS.map((s) => [s.symbol, s]));

function pipToPrecision(pip?: number): number {
  if (!pip || pip >= 1) return 2;
  const s = pip.toString();
  if (s.includes('e-')) {
    return Math.min(6, parseInt(s.split('e-')[1], 10));
  }
  const dot = s.indexOf('.');
  return dot === -1 ? 2 : Math.min(6, s.length - dot - 1);
}

function mapDerivCategory(market: string, submarket = '', symbol = ''): SymbolInfo['category'] {
  const m = market.toLowerCase();
  const sm = submarket.toLowerCase();
  const sym = symbol.toUpperCase();
  if (m === 'synthetic_index' || m === 'basket_index' || m === 'derived') return 'synthetics';
  if (m === 'forex') {
    if (sym.includes('XAU') || sym.includes('XAG') || sym.includes('XPT') || sym.includes('XPD') || sm.includes('metal')) {
      return 'commodities';
    }
    return 'forex';
  }
  if (m === 'commodities' || sm.includes('metal') || sm.includes('energy') || sym.includes('OIL')) return 'commodities';
  if (m === 'cryptocurrency' || m === 'crypto') return 'crypto';
  return 'indices';
}

function deriveAliases(sym: string, displayName: string): string[] {
  const base = CURATED_ALIAS_MAP.get(sym)?.aliases || [];
  const extra: string[] = [...base];
  const up = sym.toUpperCase();
  const dn = displayName.toUpperCase();
  if (up.includes('NDX') || dn.includes('TECH 100') || dn.includes('NASDAQ')) extra.push('NQ', 'NAS100', 'NASDAQ', 'US100', 'USTEC');
  if (up.includes('SPC') || dn.includes('US 500')) extra.push('SPX', 'SP500', 'US500', 'ES');
  if (up.includes('DJI') || dn.includes('WALL STREET')) extra.push('US30', 'DJI', 'DOW');
  if (up.includes('XAU') || dn.includes('GOLD')) extra.push('GOLD', 'XAUUSD', 'XAU');
  if (up.includes('XAG') || dn.includes('SILVER')) extra.push('SILVER', 'XAGUSD', 'XAG');
  if (up.includes('OIL') || up.includes('BRO') || dn.includes('OIL')) extra.push('OIL', 'WTI', 'BRENT', 'USOIL', 'UKOIL');
  if (up.startsWith('FRX')) extra.push(up.slice(3));
  return Array.from(new Set(extra));
}

let cachedDerivSymbols: SymbolInfo[] | null = null;
let cachedAt = 0;
let symbolsInFlight: Promise<SymbolInfo[]> | null = null;

const MARKET_NAMES: Record<string, string> = {
  forex: 'Forex',
  indices: 'Stock Indices',
  stock_index: 'Stock Indices',
  commodities: 'Commodities',
  cryptocurrency: 'Cryptocurrencies',
  synthetic_index: 'Derived',
  basket_index: 'Baskets',
};

const SUBMARKET_NAMES: Record<string, string> = {
  major_pairs: 'Major Pairs',
  minor_pairs: 'Minor Pairs',
  americas_OTC: 'American Indices',
  europe_OTC: 'European Indices',
  asia_oceania_OTC: 'Asian Indices',
  metals: 'Metals',
  energy: 'Energy',
  random_index: 'Continuous Indices',
  random_daily: 'Daily Reset Indices',
  crash_index: 'Crash/Boom',
  jump_index: 'Jump Indices',
  step_index: 'Step Indices',
  non_stable_coin: 'Cryptocurrencies',
};

function readableCode(code: string): string {
  return code.replace(/_/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase());
}

/** True once the live symbol list has been received at least once. */
export function hasLiveDerivSymbols(): boolean {
  return cachedDerivSymbols !== null;
}

export async function fetchDerivSymbols(): Promise<SymbolInfo[]> {
  if (cachedDerivSymbols && Date.now() - cachedAt < 300_000) return cachedDerivSymbols;
  if (symbolsInFlight) return symbolsInFlight;

  symbolsInFlight = (async () => {
    let rows: any[] = [];
    try {
      const res = await derivClient.request({ active_symbols: 'brief' });
      rows = Array.isArray(res?.active_symbols) ? res.active_symbols : [];
    } catch {
      rows = [];
    }

    const list: SymbolInfo[] = [];
    for (const r of rows) {
      const sym = String(r.underlying_symbol ?? r.symbol ?? '');
      if (!sym) continue;
      const curated = CURATED_ALIAS_MAP.get(sym);
      const displayName = String(curated?.displayName || r.underlying_symbol_name || r.display_name || sym);
      const market = String(r.market || '');
      const submarket = String(r.submarket || '');
      const pip = Number(r.pip_size ?? r.pip) || undefined;
      list.push({
        symbol: sym,
        displayName,
        provider: 'deriv',
        category: curated?.category || mapDerivCategory(market, submarket, sym),
        precision: pip ? pipToPrecision(pip) : curated?.precision ?? 2,
        pip,
        marketDisplay: `Deriv · ${r.market_display_name || MARKET_NAMES[market] || readableCode(market || 'market')}`,
        submarketDisplay:
          r.submarket_display_name || SUBMARKET_NAMES[submarket] || curated?.submarketDisplay || readableCode(submarket),
        exchangeIsOpen:
          r.exchange_is_open === undefined
            ? true
            : Boolean(r.exchange_is_open) && !Boolean(r.is_trading_suspended),
        aliases: deriveAliases(sym, displayName),
      });
    }

    // Offline fallback: a short built-in list, not cached, so the next call retries.
    if (list.length === 0) return cachedDerivSymbols ?? CURATED_DERIV_SYMBOLS;
    cachedDerivSymbols = list;
    cachedAt = Date.now();
    return list;
  })().finally(() => {
    symbolsInFlight = null;
  });

  return symbolsInFlight;
}

const DERIV_NATIVE_GRANULARITIES = [60, 120, 180, 300, 600, 900, 1800, 3600, 7200, 14400, 28800, 86400];

export function resolveDerivGranularity(tf: Timeframe): { granularity: number; aggregateMs: number | null; isMonthly?: boolean; isWeekly?: boolean } {
  if (tf === '1s') return { granularity: 1, aggregateMs: null };
  if (tf === '1w') return { granularity: 86400, aggregateMs: 604800_000, isWeekly: true };
  if (tf === '1M') return { granularity: 86400, aggregateMs: 2592000_000, isMonthly: true };
  const secs = timeframeToSeconds(tf);
  if (DERIV_NATIVE_GRANULARITIES.includes(secs)) {
    return { granularity: secs, aggregateMs: null };
  }
  for (let i = DERIV_NATIVE_GRANULARITIES.length - 1; i >= 0; i--) {
    const g = DERIV_NATIVE_GRANULARITIES[i];
    if (secs >= g && secs % g === 0) {
      return { granularity: g, aggregateMs: secs * 1000 };
    }
  }
  return { granularity: 60, aggregateMs: secs * 1000 };
}

function getBucketTime(epochMs: number, tf: Timeframe, aggregateMs: number | null, isWeekly?: boolean, isMonthly?: boolean): number {
  if (isWeekly || tf === '1w') {
    const d = new Date(epochMs);
    const diffToMonday = (d.getUTCDay() + 6) % 7;
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - diffToMonday);
  }
  if (isMonthly || tf === '1M') {
    const d = new Date(epochMs);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  }
  if (aggregateMs) {
    return Math.floor(epochMs / aggregateMs) * aggregateMs;
  }
  return epochMs;
}

function aggregateDerivBars(rawBars: Bar[], tf: Timeframe, aggregateMs: number | null, isWeekly?: boolean, isMonthly?: boolean): Bar[] {
  if (!aggregateMs && !isWeekly && !isMonthly) return rawBars;
  const buckets = new Map<number, Bar>();
  for (const b of rawBars) {
    const bt = getBucketTime(b.time, tf, aggregateMs, isWeekly, isMonthly);
    const existing = buckets.get(bt);
    if (!existing) {
      buckets.set(bt, { ...b, time: bt });
    } else {
      existing.high = Math.max(existing.high, b.high);
      existing.low = Math.min(existing.low, b.low);
      existing.close = b.close;
      existing.volume += b.volume;
      existing.closed = b.closed;
    }
  }
  return Array.from(buckets.values()).sort((a, b) => a.time - b.time);
}

function aggregateTicksToOneSec(times: number[], prices: number[]): Bar[] {
  const map = new Map<number, Bar>();
  for (let i = 0; i < times.length; i++) {
    const t = Math.floor(times[i]) * 1000;
    const p = Number(prices[i]);
    const existing = map.get(t);
    if (!existing) {
      map.set(t, { time: t, open: p, high: p, low: p, close: p, volume: 1, closed: true, isTickVolume: true });
    } else {
      existing.high = Math.max(existing.high, p);
      existing.low = Math.min(existing.low, p);
      existing.close = p;
      existing.volume += 1;
    }
  }
  const arr = Array.from(map.values()).sort((a, b) => a.time - b.time);
  if (arr.length > 0) arr[arr.length - 1].closed = false;
  return arr;
}

function mapRawCandles(candles: any[], granularity: number): Bar[] {
  const now = Date.now();
  return candles.map((c: any) => {
    const tMs = Number(c.epoch) * 1000;
    return {
      time: tMs,
      open: Number(c.open),
      high: Number(c.high),
      low: Number(c.low),
      close: Number(c.close),
      volume: 1,
      closed: now >= tMs + granularity * 1000,
      isTickVolume: true,
    };
  });
}

/* A few history requests at a time keeps long watchlists inside Deriv's rate limits. */
const MAX_PARALLEL_HISTORY = 4;
let activeHistory = 0;
const historyQueue: (() => void)[] = [];

async function historyRequest(payload: Record<string, any>): Promise<any> {
  if (activeHistory >= MAX_PARALLEL_HISTORY) {
    await new Promise<void>((resolve) => historyQueue.push(resolve));
  } else {
    activeHistory += 1;
  }
  try {
    try {
      return await derivClient.request(payload);
    } catch (err) {
      if (!errorCode(err).includes('ratelimit')) throw err;
      await new Promise((r) => window.setTimeout(r, 2500));
      return await derivClient.request(payload);
    }
  } finally {
    const next = historyQueue.shift();
    if (next) next();
    else activeHistory -= 1;
  }
}

/** How far back to search when a request lands entirely inside a market closure. */
const CLOSED_LOOKBACK_DAYS = [4, 12, 45];

/**
 * Candles ending at `endTimeMs` (or now). Works while the market is closed:
 * if the first window is empty it widens the window back past weekends and holidays.
 */
export async function fetchDerivOlderCandles(
  symbol: string,
  timeframe: Timeframe,
  endTimeMs?: number,
  count = 1000
): Promise<Bar[]> {
  const endSec = endTimeMs !== undefined ? Math.floor(endTimeMs / 1000) : undefined;
  const isTicks = timeframe === '1s';
  const { granularity, aggregateMs, isWeekly, isMonthly } = resolveDerivGranularity(timeframe);
  const factor = isTicks
    ? 1
    : Math.max(1, Math.round(timeframeToSeconds(timeframe) / granularity));
  const rawCount = Math.min(5000, Math.max(1, count * Math.min(factor, 30)));

  const base: Record<string, any> = {
    ticks_history: symbol,
    style: isTicks ? 'ticks' : 'candles',
    count: rawCount,
    end: endSec !== undefined ? String(endSec) : 'latest',
    adjust_start_time: 1,
    ...(isTicks ? {} : { granularity }),
  };

  const parse = (res: any): Bar[] => {
    if (isTicks) {
      return aggregateTicksToOneSec(res?.history?.times || [], (res?.history?.prices || []).map(Number));
    }
    const raw = mapRawCandles(Array.isArray(res?.candles) ? res.candles : [], granularity);
    const bars = aggregateDerivBars(raw, timeframe, aggregateMs, isWeekly, isMonthly);
    // The first aggregated bucket is usually cut off by the request window.
    return factor > 1 && bars.length > 1 && raw.length >= rawCount ? bars.slice(1) : bars;
  };

  const anchor = endSec ?? Math.floor(Date.now() / 1000);
  // The latest candles first, then wider windows, then windows that end before the closure.
  const attempts: Record<string, any>[] = [
    base,
    ...CLOSED_LOOKBACK_DAYS.map((days) => ({ ...base, start: anchor - days * 86400 })),
    ...CLOSED_LOOKBACK_DAYS.map((days) => ({
      ...base,
      end: String(anchor - Math.ceil(days / 2) * 86400),
      start: anchor - (days + 7) * 86400,
    })),
  ];

  let bars: Bar[] = [];
  let closedError: unknown = null;
  for (const payload of attempts) {
    try {
      const found = parse(await historyRequest(payload));
      if (found.length > bars.length) bars = found;
    } catch (err) {
      // A closed market must never hide the chart: keep looking further back.
      if (isMarketClosedErr(err)) closedError = err;
      else if (bars.length === 0) throw err;
      else break;
    }
    if (bars.length >= Math.min(10, count)) break;
  }
  if (bars.length === 0 && closedError) throw closedError;
  return bars;
}

const HISTORY_RETRY_MS = [2000, 5000, 10000, 20000];

export function subscribeDerivCandles(
  symbol: string,
  timeframe: Timeframe,
  onHistory: (bars: Bar[]) => void,
  onBarUpdate: (bar: Bar) => void,
  onStatus?: (status: ConnectionStatus) => void,
  onMarketClosed?: (closed: boolean) => void,
  onError?: (message: string) => void
): () => void {
  let cancelled = false;
  let retryTimer: number | null = null;
  let failures = 0;
  let loading = false;
  let last: Bar | null = null;
  let buffered: [number, number][] = [];

  const { aggregateMs, isWeekly, isMonthly } = resolveDerivGranularity(timeframe);
  const tfMs = timeframeToMs(timeframe);

  const bucketOf = (epochMs: number) =>
    timeframe === '1s'
      ? Math.floor(epochMs / 1000) * 1000
      : aggregateMs || isWeekly || isMonthly
      ? getBucketTime(epochMs, timeframe, aggregateMs, isWeekly, isMonthly)
      : Math.floor(epochMs / tfMs) * tfMs;

  const applyTick = (price: number, epoch: number) => {
    if (!last) return;
    const bucket = bucketOf(epoch * 1000);
    if (bucket < last.time) return;
    last =
      bucket === last.time
        ? {
            ...last,
            high: Math.max(last.high, price),
            low: Math.min(last.low, price),
            close: price,
            volume: last.volume + 1,
            closed: false,
          }
        : {
            time: bucket,
            open: price,
            high: price,
            low: price,
            close: price,
            volume: 1,
            closed: false,
            isTickVolume: true,
          };
    onBarUpdate(last);
  };

  const loadHistory = async () => {
    if (loading) return;
    loading = true;
    if (retryTimer !== null) window.clearTimeout(retryTimer);
    retryTimer = null;
    try {
      const bars = await fetchDerivOlderCandles(symbol, timeframe, undefined, 1000);
      if (cancelled) return;
      failures = 0;
      last = bars.length ? bars[bars.length - 1] : null;
      onHistory(bars);
      onStatus?.('connected');
      const queued = buffered;
      buffered = [];
      queued.forEach(([price, epoch]) => applyTick(price, epoch));
    } catch (err) {
      if (cancelled) return;
      failures += 1;
      const permanent = isPermanentErr(err);
      onStatus?.(permanent ? 'error' : 'reconnecting');
      if (permanent || failures >= 2) {
        onError?.(`${symbol}: ${err instanceof Error ? err.message : 'history request failed'}`);
      }
      if (!permanent) {
        const wait = HISTORY_RETRY_MS[Math.min(failures - 1, HISTORY_RETRY_MS.length - 1)];
        retryTimer = window.setTimeout(() => void loadHistory(), wait);
      }
    } finally {
      loading = false;
    }
  };

  const offStatus = derivClient.onStatus((s) => {
    if (!cancelled && s !== 'connected') onStatus?.(s);
    else if (!cancelled && last) onStatus?.('connected');
  });
  const offTicks = derivClient.subscribeTicks(symbol, {
    onTick: (price, epoch) => {
      if (cancelled) return;
      if (last) applyTick(price, epoch);
      else buffered = [...buffered.slice(-99), [price, epoch]];
    },
    onMarketState: (closed) => {
      if (!cancelled) onMarketClosed?.(closed);
    },
    onError: (message) => {
      if (!cancelled) onError?.(`${symbol}: ${message}`);
    },
  });
  // After a dropped connection, fetch history again to fill the gap.
  const offReconnect = derivClient.onReconnect(() => void loadHistory());
  void loadHistory();

  return () => {
    cancelled = true;
    if (retryTimer !== null) window.clearTimeout(retryTimer);
    offStatus();
    offTicks();
    offReconnect();
  };
}

export const derivDataSource: DataSource = {
  history: (symbol: string, tf: Timeframe, endTime?: number, limit = 1000) =>
    fetchDerivOlderCandles(symbol, tf, endTime, limit),
  subscribe: (
    symbol: string,
    tf: Timeframe,
    onBar: (c: Bar) => void,
    onStatus?: (status: ConnectionStatus) => void,
    onGapFill?: (candles: Bar[]) => void
  ) => subscribeDerivCandles(symbol, tf, (hist) => onGapFill?.(hist), onBar, onStatus),
};

export async function fetchDerivDailyStats(symbol: string): Promise<{
  lastPrice: number;
  prevClose: number;
  change: number;
  changePercent: number;
  high24h: number;
  low24h: number;
} | null> {
  try {
    const res = await historyRequest({
      ticks_history: symbol,
      style: 'candles',
      granularity: 86400,
      count: 3,
      end: 'latest',
      adjust_start_time: 1,
    });
    const candles = Array.isArray(res?.candles) ? res.candles : [];
    if (candles.length === 0) return null;
    const latest = candles[candles.length - 1];
    const prev = candles.length > 1 ? candles[candles.length - 2] : latest;
    const lastPrice = Number(latest.close);
    const prevClose = candles.length > 1 ? Number(prev.close) : Number(latest.open);
    const change = lastPrice - prevClose;
    const changePercent = prevClose > 0 ? (change / prevClose) * 100 : 0;
    return {
      lastPrice,
      prevClose,
      change,
      changePercent,
      high24h: Number(latest.high),
      low24h: Number(latest.low),
    };
  } catch {
    return null;
  }
}

export function subscribeDerivTicks(
  symbol: string,
  onTick: (quote: number, epoch: number) => void
): () => void {
  let cancelled = false;
  const unsubscribe = derivClient.subscribeTicks(symbol, {
    onTick: (quote, epoch) => {
      if (!cancelled) onTick(quote, epoch);
    },
    onMarketState: (closed) => {
      if (!closed) return;
      // Show the last traded price while the market is closed.
      void fetchDerivDailyStats(symbol).then((stats) => {
        if (stats && !cancelled) onTick(stats.lastPrice, Math.floor(Date.now() / 1000));
      });
    },
  });
  return () => {
    cancelled = true;
    unsubscribe();
  };
}
