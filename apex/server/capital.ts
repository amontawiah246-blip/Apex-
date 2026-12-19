/**
 * Capital.com client (REST + streaming WebSocket). Runs on the server only: the API key, login and password
 * never reach the browser.
 *
 * How Capital.com works (open-api.capital.com):
 *  - POST /api/v1/session with header X-CAP-API-KEY and { identifier, password } gives two tokens (CST and
 *    X-SECURITY-TOKEN) that stay valid for 10 minutes after the last use. `identifier` is the login e-mail and
 *    `password` is the custom password chosen when the API key was created.
 *  - Live and demo accounts have separate hosts, and a key only works on the host of the account it was made on.
 *  - GET /markets (all markets), /markets?searchTerm= and /markets?epics= (max 50), /marketnavigation tree,
 *    /prices/{epic} (max 1000 candles per request).
 *  - Streaming: wss://api-streaming-capital.backend-capital.com/connect, "marketData.subscribe" with the two tokens,
 *    max 40 epics per connection, ping at least every 10 minutes, updates arrive as destination "quote".
 *  - Limits: 10 requests per second, 1 login per second per key.
 */
import WebSocket from 'ws';
import { groupCandles, type BrokerCandle, type Tick } from './ctrader';

const LIVE_REST = 'https://api-capital.backend-capital.com/api/v1';
const DEMO_REST = 'https://demo-api-capital.backend-capital.com/api/v1';
const STREAM_URL = 'wss://api-streaming-capital.backend-capital.com/connect';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const MAX_EPICS_PER_SOCKET = 40;
const MAX_SOCKETS = 5;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** How each chart timeframe is served: a native Capital.com resolution, grouped `mult` times (or by calendar month). */
export const CAPITAL_TF_PLAN: Record<string, { res: string; baseMs: number; mult: number; monthly?: boolean }> = {
  '1m': { res: 'MINUTE', baseMs: MIN, mult: 1 },
  '3m': { res: 'MINUTE', baseMs: MIN, mult: 3 },
  '5m': { res: 'MINUTE_5', baseMs: 5 * MIN, mult: 1 },
  '15m': { res: 'MINUTE_15', baseMs: 15 * MIN, mult: 1 },
  '30m': { res: 'MINUTE_30', baseMs: 30 * MIN, mult: 1 },
  '45m': { res: 'MINUTE_15', baseMs: 15 * MIN, mult: 3 },
  '1h': { res: 'HOUR', baseMs: HOUR, mult: 1 },
  '2h': { res: 'HOUR', baseMs: HOUR, mult: 2 },
  '4h': { res: 'HOUR_4', baseMs: 4 * HOUR, mult: 1 },
  '6h': { res: 'HOUR', baseMs: HOUR, mult: 6 },
  '8h': { res: 'HOUR_4', baseMs: 4 * HOUR, mult: 2 },
  '12h': { res: 'HOUR_4', baseMs: 4 * HOUR, mult: 3 },
  '1d': { res: 'DAY', baseMs: DAY, mult: 1 },
  '1w': { res: 'WEEK', baseMs: 7 * DAY, mult: 1 },
  '1M': { res: 'DAY', baseMs: DAY, mult: 1, monthly: true },
};

export interface CapitalConfig {
  label: string;
  apiKey: string;
  identifier: string;
  password: string;
  /** 'auto' tries the live host first and then the demo host. */
  accountType: 'demo' | 'live' | 'auto';
  /** Tests only. */
  restUrl?: string;
  wsUrl?: string;
}

export interface CapitalSymbol {
  /** The epic, Capital.com's own market code (GOLD, EURUSD, US100, AAPL ...). */
  name: string;
  description: string;
  /** App category: forex, commodities, indices, crypto or stocks. */
  category: 'forex' | 'commodities' | 'indices' | 'crypto' | 'stocks';
  /** Capital.com's own market type, e.g. SHARES. */
  group: string;
  precision: number;
}

export interface CapitalQuote {
  bid?: number;
  ask?: number;
  /** Close of the previous day, worked out from Capital.com's net change. */
  prevClose?: number;
  changePct?: number;
  high?: number;
  low?: number;
  status?: string;
}

const decimals = (n: unknown) => {
  const v = Number(n);
  if (!Number.isFinite(v)) return 0;
  const s = String(v);
  if (/e-/i.test(s)) return Math.min(8, Number(s.split(/e-/i)[1]) + (s.split(/e-/i)[0].split('.')[1] || '').length);
  return (s.split('.')[1] || '').length;
};

export function categoryOf(type: string): CapitalSymbol['category'] {
  switch (String(type || '').toUpperCase()) {
    case 'CURRENCIES': return 'forex';
    case 'COMMODITIES': return 'commodities';
    case 'CRYPTOCURRENCIES': return 'crypto';
    case 'SHARES': return 'stocks';
    default: return 'indices';
  }
}

/** One market from /markets or /marketnavigation to the shape the app lists. */
export function toSymbol(m: any, group = ''): CapitalSymbol | null {
  const epic = String(m?.epic || '').trim();
  if (!epic) return null;
  const type = String(m.instrumentType || group || '');
  const category = categoryOf(type);
  const seen = Math.max(decimals(m.bid), decimals(m.offer));
  const floor = category === 'forex' ? (/JPY/i.test(epic) ? 3 : 4) : 2;
  return {
    name: epic,
    description: String(m.instrumentName || epic),
    category,
    group: type ? type.charAt(0) + type.slice(1).toLowerCase().replace(/_/g, ' ') : '',
    precision: Math.min(8, Math.max(seen, floor)),
  };
}

/** Candles grouped by calendar month (UTC), for the 1M chart. */
export function groupMonthly(bars: BrokerCandle[]): BrokerCandle[] {
  const out: BrokerCandle[] = [];
  for (const b of bars) {
    const d = new Date(b.time);
    const t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
    const last = out[out.length - 1];
    if (last && last.time === t) {
      last.high = Math.max(last.high, b.high);
      last.low = Math.min(last.low, b.low);
      last.close = b.close;
      last.volume += b.volume;
    } else out.push({ ...b, time: t });
  }
  return out;
}

const isoNoZone = (ms: number) => new Date(ms).toISOString().slice(0, 19);

function explain(status: number, code: string): string {
  const c = String(code || '');
  if (/invalid\.api\.key|api-key/i.test(c) && !/invalid\.details/i.test(c)) return 'Capital.com does not accept CAPITAL_API_KEY for this account type. A key made on a demo account only works on demo, and a live key only on live (set CAPITAL_ACCOUNT_TYPE to demo or live).';
  if (/invalid\.details/i.test(c)) return 'Capital.com rejected the login. CAPITAL_IDENTIFIER must be your Capital.com login e-mail and CAPITAL_PASSWORD the custom password you chose when you created the API key.';
  if (status === 429 || /too-many/i.test(c)) return 'Capital.com says too many requests. Wait a few seconds and try again.';
  if (/session\.token|null\.client\.token/i.test(c)) return 'The Capital.com session expired.';
  return `Capital.com refused the request (${c || status}).`;
}

interface SocketEntry { ls: Set<(t: Tick) => void>; ready: Promise<void>; socket: CapSocket | null }

/** One streaming connection. Holds up to 40 epics, reconnects by itself and re-subscribes. */
class CapSocket {
  epics = new Set<string>();
  /** Epics Capital.com has confirmed on the current connection. */
  private subscribed = new Set<string>();
  private ws: WebSocket | null = null;
  private opening: Promise<void> | null = null;
  private seq = 0;
  private pending = new Map<string, { resolve: (m: any) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>();
  private pingTimer: NodeJS.Timeout | null = null;
  private retryTimer: NodeJS.Timeout | null = null;
  private idleTimer: NodeJS.Timeout | null = null;
  private attempts = 0;
  private dead = false;

  constructor(private feed: CapitalFeed) {}

  get room() { return MAX_EPICS_PER_SOCKET - this.epics.size; }

  private request(destination: string, payload: object | undefined, timeoutMs = 10_000): Promise<any> {
    return new Promise((resolve, reject) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return reject(new Error('The Capital.com stream is not connected.'));
      const id = String(++this.seq);
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error('Capital.com did not answer the stream request.')); }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.ws.send(JSON.stringify({ destination, correlationId: id, cst: this.feed.cst, securityToken: this.feed.xst, ...(payload ? { payload } : {}) }));
    });
  }

  private connect(): Promise<void> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) return Promise.resolve();
    if (this.opening) return this.opening;
    this.opening = (async () => {
      await this.feed.ensureSession();
      const ws = await new Promise<WebSocket>((resolve, reject) => {
        const w = new WebSocket(this.feed.wsUrl);
        const bail = setTimeout(() => { w.terminate(); reject(new Error('Could not open the Capital.com stream (timeout).')); }, 15_000);
        w.once('open', () => { clearTimeout(bail); resolve(w); });
        w.once('error', (e) => { clearTimeout(bail); reject(new Error(`Could not open the Capital.com stream (${e.message}).`)); });
      });
      this.ws = ws;
      this.subscribed.clear();
      ws.on('message', (raw) => this.onMessage(raw.toString()));
      ws.on('close', () => this.onClose(ws));
      ws.on('error', () => { /* close follows */ });
      this.pingTimer = setInterval(() => { void this.request('ping', undefined, 15_000).catch(() => {}); }, 4 * MIN);
      try {
        if (this.epics.size) await this.subscribeNow([...this.epics]);
        this.attempts = 0;
      } catch (e) {
        ws.terminate(); // tokens refused or no answer: start again from a fresh login
        throw e;
      }
    })().finally(() => { this.opening = null; });
    return this.opening;
  }

  private onMessage(text: string) {
    let m: any;
    try { m = JSON.parse(text); } catch { return; }
    if (m.destination === 'quote' && m.payload) { this.feed.dispatch(m.payload); return; }
    const p = m.correlationId != null ? this.pending.get(String(m.correlationId)) : undefined;
    if (!p) return;
    clearTimeout(p.timer);
    this.pending.delete(String(m.correlationId));
    if (String(m.status).toUpperCase() === 'OK') p.resolve(m);
    else {
      const code = String(m.payload?.errorCode || '');
      if (/session\.token|client\.token/i.test(code)) this.feed.invalidate();
      p.reject(new Error(code ? explain(401, code) : 'Capital.com refused the stream request.'));
    }
  }

  private onClose(ws: WebSocket) {
    if (this.ws !== ws) return;
    this.ws = null;
    this.subscribed.clear();
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
    for (const [, p] of this.pending) { clearTimeout(p.timer); p.reject(new Error('The Capital.com stream closed.')); }
    this.pending.clear();
    this.scheduleReconnect();
  }

  private scheduleReconnect() {
    if (this.dead || this.retryTimer || this.epics.size === 0) return;
    const wait = Math.min(30_000, 1000 * 2 ** Math.min(this.attempts++, 5));
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.connect().catch(() => this.scheduleReconnect());
    }, wait);
  }

  /** Sends subscribe messages in groups of 40. Returns the epics Capital.com did not accept (they are dropped). */
  private async subscribeNow(epics: string[]): Promise<Record<string, string>> {
    const refused: Record<string, string> = {};
    for (let i = 0; i < epics.length; i += MAX_EPICS_PER_SOCKET) {
      const part = epics.slice(i, i + MAX_EPICS_PER_SOCKET);
      const res = await this.request('marketData.subscribe', { epics: part });
      const subs: Record<string, string> = res.payload?.subscriptions || {};
      for (const e of part) {
        const s = subs[e];
        if (s && String(s).toUpperCase() !== 'PROCESSED') { refused[e] = String(s); this.epics.delete(e); }
        else this.subscribed.add(e);
      }
    }
    return refused;
  }

  async add(epic: string) {
    if (this.idleTimer) { clearTimeout(this.idleTimer); this.idleTimer = null; }
    this.epics.add(epic);
    try {
      await this.connect();
      if (!this.subscribed.has(epic)) {
        const refused = await this.subscribeNow([epic]);
        if (refused[epic]) throw new Error(`Capital.com has no live prices for ${epic} (${refused[epic]}).`);
      } else if (!this.epics.has(epic)) {
        throw new Error(`Capital.com has no live prices for ${epic}.`); // refused while the connection was opening
      }
    } catch (e) { this.epics.delete(epic); throw e; }
  }

  remove(epic: string) {
    if (!this.epics.delete(epic)) return;
    this.subscribed.delete(epic);
    if (this.ws && this.ws.readyState === WebSocket.OPEN) void this.request('marketData.unsubscribe', { epics: [epic] }).catch(() => {});
    if (this.epics.size === 0 && !this.idleTimer) {
      // nothing left: close the connection after a minute (so toggling a symbol does not reconnect every time)
      this.idleTimer = setTimeout(() => { this.idleTimer = null; if (this.epics.size === 0) this.ws?.close(); }, 60_000);
      this.idleTimer.unref?.();
    }
  }

  close() {
    this.dead = true;
    for (const t of [this.retryTimer, this.idleTimer]) if (t) clearTimeout(t);
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.ws?.terminate();
    this.ws = null;
  }
}

export class CapitalFeed {
  state: 'idle' | 'connecting' | 'ready' | 'error' = 'idle';
  error = '';
  /** Which account type the key turned out to belong to. */
  accountType: 'demo' | 'live' | undefined;
  cst = '';
  xst = '';
  private base = '';
  private loginP: Promise<void> | null = null;
  private lastLoginAt = 0;
  private failedAt = 0;
  private failedMsg = '';
  private nextSlot = 0;
  private symCache: { at: number; list: CapitalSymbol[] } | null = null;
  private symP: Promise<CapitalSymbol[]> | null = null;
  private searchCache = new Map<string, { at: number; list: CapitalSymbol[] }>();
  private sockets: CapSocket[] = [];
  private entries = new Map<string, SocketEntry>();
  private last = new Map<string, Tick>();
  private keepAlive: NodeJS.Timeout | null = null;

  constructor(private cfg: CapitalConfig) {}

  get wsUrl() { return this.cfg.wsUrl || STREAM_URL; }

  // ---------------- session

  /** Tokens are dropped so the next request logs in again (they last 10 minutes after the last use). */
  invalidate() { this.cst = ''; this.xst = ''; }

  ensureSession(): Promise<void> {
    if (this.cst && this.xst) return Promise.resolve();
    return (this.loginP ??= this.login().finally(() => { this.loginP = null; }));
  }

  private async login() {
    // After a refused login, do not hammer Capital.com: repeat the same answer for 30 seconds.
    if (this.failedMsg && Date.now() - this.failedAt < 30_000) throw new Error(this.failedMsg);
    this.state = 'connecting';
    const order: ('live' | 'demo')[] = this.cfg.accountType === 'auto' ? [this.accountType === 'demo' ? 'demo' : 'live', this.accountType === 'demo' ? 'live' : 'demo'] : [this.cfg.accountType];
    const hosts = this.cfg.restUrl ? [{ type: this.cfg.accountType === 'demo' ? 'demo' as const : 'live' as const, url: this.cfg.restUrl }] : order.map((t) => ({ type: t, url: t === 'live' ? LIVE_REST : DEMO_REST }));
    let msg = '';
    for (const h of hosts) {
      const wait = 1100 - (Date.now() - this.lastLoginAt); // one login per second per key
      if (wait > 0) await sleep(wait);
      this.lastLoginAt = Date.now();
      let r: Response;
      try {
        r = await fetch(`${h.url}/session`, {
          method: 'POST',
          headers: { 'X-CAP-API-KEY': this.cfg.apiKey, 'Content-Type': 'application/json' },
          body: JSON.stringify({ identifier: this.cfg.identifier, password: this.cfg.password, encryptedPassword: false }),
          signal: AbortSignal.timeout(20_000),
        });
      } catch (e: any) {
        this.state = 'error';
        this.error = e?.name === 'TimeoutError' ? 'Capital.com did not answer the login in time.' : `Could not reach Capital.com (${e?.cause?.code || e?.message || e}).`;
        throw new Error(this.error);
      }
      if (r.ok) {
        const cst = r.headers.get('cst') || '';
        const xst = r.headers.get('x-security-token') || '';
        if (!cst || !xst) { msg = 'Capital.com accepted the login but sent no session tokens.'; break; }
        this.cst = cst; this.xst = xst; this.base = h.url; this.accountType = h.type;
        this.state = 'ready'; this.error = ''; this.failedMsg = '';
        this.startKeepAlive();
        return;
      }
      const j: any = await r.json().catch(() => ({}));
      msg = explain(r.status, j.errorCode);
      if (!(r.status === 400 || r.status === 401 || r.status === 403)) break; // only a credential refusal is worth trying on the other host
    }
    if (hosts.length > 1 && msg) msg += ' (tried the live and the demo account)';
    this.state = 'error'; this.error = msg; this.failedMsg = msg; this.failedAt = Date.now();
    throw new Error(msg);
  }

  private startKeepAlive() {
    if (this.keepAlive) return;
    // any request keeps the session alive; this covers quiet periods while streams are open
    this.keepAlive = setInterval(() => {
      if (this.cst && this.sockets.some((s) => s.epics.size)) void this.api('GET', '/ping').catch(() => {});
    }, 5 * MIN);
    this.keepAlive.unref?.();
  }

  private async gate() {
    const now = Date.now();
    const at = Math.max(now, this.nextSlot);
    this.nextSlot = at + 115; // stay under 10 requests per second
    if (at > now) await sleep(at - now);
  }

  private async api(method: 'GET' | 'POST', path: string, retried = false): Promise<any> {
    await this.ensureSession();
    await this.gate();
    let r: Response;
    try {
      r = await fetch(`${this.base}${path}`, { method, headers: { 'X-CAP-API-KEY': this.cfg.apiKey, CST: this.cst, 'X-SECURITY-TOKEN': this.xst, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(30_000) });
    } catch (e: any) {
      throw new Error(e?.name === 'TimeoutError' ? 'Capital.com did not answer in time.' : `Could not reach Capital.com (${e?.cause?.code || e?.message || e}).`);
    }
    const j: any = await r.json().catch(() => ({}));
    if (r.status === 401 && !retried) { this.invalidate(); return this.api(method, path, true); }
    if (r.status === 429 && !retried) { await sleep(1200); return this.api(method, path, true); }
    if (!r.ok) {
      const code = String(j.errorCode || '');
      if (r.status === 404 || /not-found|epic/i.test(code)) throw new Error(`Capital.com does not know that market (${code || r.status}).`);
      throw new Error(explain(r.status, code));
    }
    // Capital.com may hand out fresh tokens on a response
    const cst = r.headers.get('cst'), xst = r.headers.get('x-security-token');
    if (cst) this.cst = cst;
    if (xst) this.xst = xst;
    return j;
  }

  // ---------------- markets

  private addAll(into: Map<string, CapitalSymbol>, list: any[], group = '') {
    for (const m of list || []) { const s = toSymbol(m, group); if (s && !into.has(s.name)) into.set(s.name, s); }
  }

  /** Walks the market navigation tree. Slow (one request per branch), so it is only the fallback. */
  private async crawl(into: Map<string, CapitalSymbol>) {
    const queue: string[] = [''];
    const deadline = Date.now() + 150_000;
    let requests = 0;
    while (queue.length && requests < 2500 && Date.now() < deadline) {
      const batch = queue.splice(0, 4);
      await Promise.all(batch.map(async (id) => {
        requests++;
        try {
          const j = await this.api('GET', id ? `/marketnavigation/${encodeURIComponent(id)}?limit=500` : '/marketnavigation');
          for (const n of j.nodes || []) if (n?.id) queue.push(String(n.id));
          this.addAll(into, j.markets);
        } catch { /* one branch failing must not lose the rest */ }
      }));
    }
  }

  /** Every market the account can see. Cached for 6 hours. */
  symbols(force = false): Promise<CapitalSymbol[]> {
    if (!force && this.symCache && Date.now() - this.symCache.at < 6 * HOUR) return Promise.resolve(this.symCache.list);
    return (this.symP ??= (async () => {
      const all = new Map<string, CapitalSymbol>();
      let firstErr: any = null;
      try { const j = await this.api('GET', '/markets'); this.addAll(all, j.markets ?? j.marketDetails); } catch (e) { firstErr = e; }
      if (firstErr && this.state === 'error') throw firstErr; // no session: walking the tree would fail the same way
      if (all.size < 300) await this.crawl(all); // /markets gave too little: build the list from the navigation tree
      if (!all.size) throw firstErr || new Error('Capital.com returned no markets.');
      const list = [...all.values()].sort((a, b) => a.name.localeCompare(b.name));
      this.symCache = { at: Date.now(), list };
      return list;
    })().finally(() => { this.symP = null; }));
  }

  /** Find markets by name or code, straight from Capital.com (covers anything the cached list is missing). */
  async search(q: string): Promise<CapitalSymbol[]> {
    const term = q.trim().slice(0, 60);
    if (term.length < 2) return [];
    const hit = this.searchCache.get(term.toLowerCase());
    if (hit && Date.now() - hit.at < 60_000) return hit.list;
    const j = await this.api('GET', `/markets?searchTerm=${encodeURIComponent(term)}`);
    const m = new Map<string, CapitalSymbol>();
    this.addAll(m, j.markets ?? j.marketDetails);
    const list = [...m.values()];
    this.searchCache.set(term.toLowerCase(), { at: Date.now(), list });
    return list;
  }

  /** Last price, day change, high and low for up to many epics (50 per request). */
  async snapshot(epics: string[]): Promise<Record<string, CapitalQuote>> {
    const out: Record<string, CapitalQuote> = {};
    for (let i = 0; i < epics.length; i += 50) {
      const part = epics.slice(i, i + 50);
      const j = await this.api('GET', `/markets?epics=${part.map(encodeURIComponent).join(',')}`);
      for (const m of j.marketDetails ?? j.markets ?? []) {
        const epic = String(m?.epic || '');
        if (!epic) continue;
        const bid = Number(m.bid), ask = Number(m.offer);
        const net = Number(m.netChange), pct = Number(m.percentageChange);
        const prev = Number.isFinite(bid) && Number.isFinite(net) ? bid - net : Number.isFinite(bid) && Number.isFinite(pct) && pct > -100 ? bid / (1 + pct / 100) : undefined;
        out[epic] = {
          bid: Number.isFinite(bid) ? bid : undefined,
          ask: Number.isFinite(ask) ? ask : undefined,
          prevClose: prev && prev > 0 ? prev : undefined,
          changePct: Number.isFinite(pct) ? pct : undefined,
          high: Number.isFinite(Number(m.high)) ? Number(m.high) : undefined,
          low: Number.isFinite(Number(m.low)) ? Number(m.low) : undefined,
          status: m.marketStatus ? String(m.marketStatus) : undefined,
        };
      }
    }
    return out;
  }

  // ---------------- history

  private async window(epic: string, res: string, fromMs: number, toMs: number): Promise<BrokerCandle[]> {
    const j = await this.api('GET', `/prices/${encodeURIComponent(epic)}?resolution=${res}&max=1000&from=${isoNoZone(fromMs)}&to=${isoNoZone(toMs)}`);
    const out: BrokerCandle[] = [];
    for (const p of j.prices || []) {
      const t = Date.parse(`${String(p.snapshotTimeUTC || '').replace(/Z$/, '')}Z`);
      const o = Number(p.openPrice?.bid), h = Number(p.highPrice?.bid), l = Number(p.lowPrice?.bid), c = Number(p.closePrice?.bid);
      if (!Number.isFinite(t) || ![o, h, l, c].every(Number.isFinite)) continue;
      out.push({ time: t, open: o, high: h, low: l, close: c, volume: Number(p.lastTradedVolume) || 0, closed: true, isTickVolume: true });
    }
    return out.sort((a, b) => a.time - b.time);
  }

  /** The `limit` candles that end at or before `endMs` (newest last), built from bid prices. */
  async candles(epic: string, tf: string, endMs: number, limit: number): Promise<BrokerCandle[]> {
    const plan = CAPITAL_TF_PLAN[tf];
    if (!plan) throw new Error(`${this.cfg.label} cannot give ${tf} candles. Pick 1m, 3m, 5m, 15m, 30m, 45m, 1h, 2h, 4h, 6h, 8h, 12h, 1d, 1w or 1M.`);
    const want = Math.max(1, Math.min(limit, 5000));
    // months are built from days: about 31 days per month, plus one month of slack
    const baseWant = plan.monthly ? (want + 1) * 31 : want * plan.mult + plan.mult;
    let have: BrokerCandle[] = [];
    let to = endMs;
    let widen = 1;
    let empty = 0;
    for (let i = 0; i < 24 && have.length < baseWant && empty < 8; i++) {
      const need = Math.min(baseWant - have.length, 1000);
      const from = Math.max(0, to - Math.ceil(need * widen) * plan.baseMs);
      let got = await this.window(epic, plan.res, from, to);
      // a full answer may have been cut at its old end: fetch what lies after its newest candle
      for (let k = 0; k < 3 && got.length >= 1000 && got[got.length - 1].time < to - 3 * plan.baseMs; k++) {
        got = got.concat(await this.window(epic, plan.res, got[got.length - 1].time + 1000, to));
      }
      if (got.length === 0) {
        empty++; // weekend, holiday or a market that is closed: look further back with a wider window
        widen = Math.min(widen * 2, 16);
      } else {
        empty = 0;
        const seen = new Set(have.map((b) => b.time));
        have = [...got.filter((b) => !seen.has(b.time)), ...have];
        const density = got.length / Math.max(1, (to - from) / plan.baseMs); // candles per possible slot (weekends, short sessions)
        widen = Math.max(1, Math.min(8, 1 / Math.max(density, 0.12)));
      }
      if (from <= 0) break;
      // continue before the oldest candle we really received (a capped window may not reach `from`)
      to = (got.length >= 1000 ? got[0].time : from) - 1000;
    }
    have.sort((a, b) => a.time - b.time);
    const grouped = plan.monthly ? groupMonthly(have) : groupCandles(have, plan.mult, plan.baseMs);
    return grouped.slice(-want);
  }

  // ---------------- live prices

  /** Called by a socket for every quote. */
  dispatch(p: any) {
    const epic = String(p?.epic || '');
    const e = this.entries.get(epic);
    if (!e) return;
    const bid = Number(p.bid), ask = Number(p.ofr ?? p.offer ?? p.ask);
    const prev = this.last.get(epic);
    const tick: Tick = {
      t: Number(p.timestamp) > 0 ? Number(p.timestamp) : Date.now(),
      bid: Number.isFinite(bid) ? bid : prev?.bid,
      ask: Number.isFinite(ask) ? ask : prev?.ask,
    };
    this.last.set(epic, tick);
    for (const l of e.ls) l(tick);
  }

  private async subscribe(epic: string): Promise<CapSocket> {
    await this.ensureSession();
    let s = this.sockets.find((x) => x.room > 0);
    if (!s) {
      if (this.sockets.length >= MAX_SOCKETS) throw new Error(`Capital.com allows ${MAX_EPICS_PER_SOCKET} live prices per connection. This app opens up to ${MAX_SOCKETS}: remove some Capital.com symbols from the watchlist.`);
      s = new CapSocket(this);
      this.sockets.push(s);
    }
    await s.add(epic);
    return s;
  }

  /** Live bid/ask for one epic. Many callers can share one subscription. Returns the function that stops it. */
  async watch(epic: string, onTick: (t: Tick) => void): Promise<() => void> {
    let entry = this.entries.get(epic);
    if (!entry) {
      const fresh: SocketEntry = { ls: new Set(), socket: null, ready: Promise.resolve() };
      fresh.ready = this.subscribe(epic).then((s) => { fresh.socket = s; });
      fresh.ready.catch(() => { if (this.entries.get(epic) === fresh) this.entries.delete(epic); });
      this.entries.set(epic, fresh);
      entry = fresh;
    }
    entry.ls.add(onTick);
    try { await entry.ready; } catch (e) { entry.ls.delete(onTick); throw e; }
    const last = this.last.get(epic);
    if (last) onTick(last);
    return () => {
      const e = this.entries.get(epic);
      if (!e) return;
      e.ls.delete(onTick);
      if (e.ls.size === 0) {
        this.entries.delete(epic);
        e.socket?.remove(epic);
      }
    };
  }

  close() {
    if (this.keepAlive) clearInterval(this.keepAlive);
    this.keepAlive = null;
    for (const s of this.sockets) s.close();
    this.sockets = [];
    this.entries.clear();
    this.invalidate();
    this.state = 'idle';
  }
}
