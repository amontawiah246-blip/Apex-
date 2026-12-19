/**
 * Live broker feeds: Pepperstone and IC Markets (cTrader Open API), Capital.com (its own REST + streaming API)
 * and FXCM (through a bridge program).
 * All credentials come from environment variables and stay on the server. The browser only talks to
 * /api/broker/*.
 *
 *   GET /api/broker/status
 *   GET /api/broker/:id/symbols
 *   GET /api/broker/:id/candles?symbol=XAUUSD&tf=15m&end=<ms>&limit=1000
 *   GET /api/broker/:id/stream?symbol=XAUUSD      (server-sent events: {t, bid, ask})
 *   GET /api/broker/:id/quotes?symbols=A,B,C      (server-sent events for a watchlist: a `snapshot` event with the day's
 *                                                  change, then {s, t, bid, ask} per tick)
 *   GET /api/broker/:id/search?q=gold             (brokers that can search their whole catalogue: Capital.com)
 */
import type { Express, Request, Response } from 'express';
import { CTraderFeed, type BrokerCandle, type Tick } from './ctrader';
import { CapitalFeed, type CapitalQuote } from './capital';

export type BrokerKey = 'pepperstone' | 'icmarkets' | 'capital' | 'fxcm';
export const BROKER_KEYS: BrokerKey[] = ['pepperstone', 'icmarkets', 'capital', 'fxcm'];

/** What the app needs to list a symbol. Brokers may add a category, a group name and the number of decimals. */
export interface BrokerSymbolOut { name: string; description?: string; category?: string; group?: string; precision?: number }

export interface BrokerFeed {
  label: string;
  configured: boolean;
  /** Short note for the app (what is missing, or which account type is used). */
  info(): { state: string; accountType?: 'demo' | 'live'; error?: string; missing?: string[] };
  symbols(): Promise<BrokerSymbolOut[]>;
  candles(symbol: string, tf: string, endMs: number, limit: number): Promise<BrokerCandle[]>;
  watch(symbol: string, onTick: (t: Tick) => void): Promise<() => void>;
  /** Optional: search the broker's whole catalogue by name or code. */
  search?(q: string): Promise<BrokerSymbolOut[]>;
  /** Optional: last price and the day's change for many symbols at once. */
  snapshot?(symbols: string[]): Promise<Record<string, CapitalQuote>>;
}

const env = (k: string) => (process.env[k] || '').trim();
const real = (v: string) => !!v && !/^MY_|^YOUR_|^TODO/i.test(v);

function ctraderFeed(prefix: string, label: string, brokerMatch: RegExp): BrokerFeed {
  const missing = ['CTRADER_CLIENT_ID', 'CTRADER_CLIENT_SECRET', `${prefix}_ACCESS_TOKEN`].filter((k) => !real(env(k)));
  const live = /^live$/i.test(env(`${prefix}_ACCOUNT_TYPE`));
  const acc = Number(env(`${prefix}_ACCOUNT_ID`));
  const feed = new CTraderFeed({
    label,
    clientId: env('CTRADER_CLIENT_ID'),
    clientSecret: env('CTRADER_CLIENT_SECRET'),
    accessToken: env(`${prefix}_ACCESS_TOKEN`),
    accountId: Number.isFinite(acc) && acc > 0 ? acc : undefined,
    brokerMatch,
    live,
    url: env('CTRADER_WS_URL') || undefined, // tests only
  });
  return {
    label,
    configured: missing.length === 0,
    info: () => ({ state: missing.length ? 'not_configured' : feed.state, accountType: live ? 'live' : 'demo', error: feed.error || undefined, missing: missing.length ? missing : undefined }),
    symbols: () => feed.symbols(),
    candles: (s, tf, end, limit) => feed.candles(s, tf, end, limit),
    watch: (s, cb) => feed.watch(s, cb),
  };
}

/**
 * Capital.com. Needs three secrets: the API key, the login e-mail and the custom password that was chosen when the
 * key was created (Capital.com signs in with all three). Works for demo and live accounts; with no
 * CAPITAL_ACCOUNT_TYPE it tries live first and then demo.
 */
function capitalFeed(): BrokerFeed {
  const apiKey = env('CAPITAL_API_KEY');
  const identifier = env('CAPITAL_IDENTIFIER') || env('CAPITAL_EMAIL');
  const password = env('CAPITAL_PASSWORD') || env('CAPITAL_API_PASSWORD');
  const missing = ([['CAPITAL_API_KEY', real(apiKey)], ['CAPITAL_IDENTIFIER', real(identifier)], ['CAPITAL_PASSWORD', !!password]] as const).filter(([, ok]) => !ok).map(([k]) => k);
  const t = env('CAPITAL_ACCOUNT_TYPE').toLowerCase();
  const feed = new CapitalFeed({
    label: 'Capital.com', apiKey, identifier, password,
    accountType: t === 'live' || t === 'demo' ? t : 'auto',
    restUrl: env('CAPITAL_API_URL') || undefined, // tests only
    wsUrl: env('CAPITAL_WS_URL') || undefined, // tests only
  });
  return {
    label: 'Capital.com',
    configured: missing.length === 0,
    info: () => ({ state: missing.length ? 'not_configured' : feed.state, accountType: feed.accountType, error: feed.error || undefined, missing: missing.length ? [...missing] : undefined }),
    symbols: () => feed.symbols(),
    candles: (s, tf, end, limit) => feed.candles(s, tf, end, limit),
    watch: (s, cb) => feed.watch(s, cb),
    search: (q) => feed.search(q),
    snapshot: (s) => feed.snapshot(s),
  };
}

/**
 * FXCM has no browser or plain-server API. Its ForexConnect SDK is a native library, so a small bridge
 * program (bridge/fxcm_bridge.py) runs next to it and speaks the same four routes as this server.
 */
function fxcmFeed(): BrokerFeed {
  const base = env('FXCM_BRIDGE_URL').replace(/\/+$/, '');
  const key = env('FXCM_BRIDGE_KEY');
  const headers: Record<string, string> = key ? { 'x-bridge-key': key } : {};
  let lastError = '';
  const get = async (path: string) => {
    try {
      const r = await fetch(`${base}${path}`, { headers, signal: AbortSignal.timeout(30_000) });
      const j: any = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `The FXCM bridge answered ${r.status}`);
      lastError = '';
      return j;
    } catch (e: any) {
      lastError = e?.name === 'TimeoutError' ? 'The FXCM bridge did not answer.' : e?.message || String(e);
      throw new Error(lastError);
    }
  };
  return {
    label: 'FXCM',
    configured: !!base,
    info: () => ({ state: !base ? 'not_configured' : lastError ? 'error' : 'idle', error: lastError || undefined, missing: base ? undefined : ['FXCM_BRIDGE_URL'] }),
    symbols: async () => (await get('/symbols')).symbols,
    candles: async (s, tf, end, limit) => (await get(`/candles?symbol=${encodeURIComponent(s)}&tf=${tf}&end=${end}&limit=${limit}`)).candles,
    watch: async (s, cb) => {
      const ctrl = new AbortController();
      const r = await fetch(`${base}/stream?symbol=${encodeURIComponent(s)}`, { headers, signal: ctrl.signal });
      if (!r.ok || !r.body) throw new Error(`The FXCM bridge could not stream ${s} (${r.status}).`);
      const reader = r.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      void (async () => {
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            buf += dec.decode(value, { stream: true });
            let i: number;
            while ((i = buf.indexOf('\n\n')) >= 0) {
              const block = buf.slice(0, i); buf = buf.slice(i + 2);
              const line = block.split('\n').find((l) => l.startsWith('data:'));
              if (line) { try { cb(JSON.parse(line.slice(5))); } catch { /* ignore a bad line */ } }
            }
          }
        } catch { /* stopped or dropped: the browser reconnects */ }
      })();
      return () => ctrl.abort();
    },
  };
}

let feeds: Record<BrokerKey, BrokerFeed> | null = null;
/** Built on first use so the environment is read after dotenv has run. */
export function getBrokers(): Record<BrokerKey, BrokerFeed> {
  return (feeds ??= {
    pepperstone: ctraderFeed('PEPPERSTONE', 'Pepperstone', /pepperstone/i),
    icmarkets: ctraderFeed('ICMARKETS', 'IC Markets', /ic\s*markets|icmarkets/i),
    capital: capitalFeed(),
    fxcm: fxcmFeed(),
  });
}
export function resetBrokersForTests() { feeds = null; }

const SYMBOL_OK = /^[A-Za-z0-9._#\-/ ]{1,40}$/;
/** A watchlist stream carries at most this many symbols (Capital.com streams 40 per connection, up to 5 connections). */
const MAX_QUOTE_SYMBOLS = 150;

export function mountBrokers(app: Express) {
  const pick = (req: Request, res: Response): BrokerFeed | null => {
    const id = String(req.params.id) as BrokerKey;
    const f = BROKER_KEYS.includes(id) ? getBrokers()[id] : null;
    if (!f) { res.status(404).json({ error: 'Unknown broker.' }); return null; }
    if (!f.configured) { res.status(503).json({ error: `${f.label} is not set up. Missing: ${(f.info().missing || []).join(', ')}.` }); return null; }
    return f;
  };
  const fail = (res: Response, e: any) => { if (!res.headersSent) res.status(502).json({ error: e?.message || String(e) }); };

  app.get('/api/broker/status', (_req, res) => {
    const out: Record<string, unknown> = {};
    for (const k of BROKER_KEYS) { const f = getBrokers()[k]; out[k] = { label: f.label, configured: f.configured, ...f.info() }; }
    res.json(out);
  });

  app.get('/api/broker/:id/symbols', async (req, res) => {
    const f = pick(req, res); if (!f) return;
    try { res.json({ symbols: await f.symbols() }); } catch (e) { fail(res, e); }
  });

  app.get('/api/broker/:id/search', async (req, res) => {
    const f = pick(req, res); if (!f) return;
    if (!f.search) { res.status(404).json({ error: `${f.label} has no search.` }); return; }
    const q = String(req.query.q || '').trim();
    if (q.length < 2 || q.length > 60) { res.status(400).json({ error: 'Type 2 to 60 characters.' }); return; }
    try { res.json({ symbols: await f.search(q) }); } catch (e) { fail(res, e); }
  });

  // One stream for a whole watchlist: a snapshot (price + day change) first, then every tick of every symbol.
  app.get('/api/broker/:id/quotes', async (req, res) => {
    const f = pick(req, res); if (!f) return;
    const symbols = [...new Set(String(req.query.symbols || '').split(',').map((s) => s.trim()).filter(Boolean))];
    if (symbols.length === 0 || symbols.length > MAX_QUOTE_SYMBOLS || !symbols.every((s) => SYMBOL_OK.test(s))) {
      res.status(400).json({ error: `Send 1 to ${MAX_QUOTE_SYMBOLS} symbols.` });
      return;
    }
    let closed = false;
    const stops: (() => void)[] = [];
    const timers: NodeJS.Timeout[] = [];
    req.on('close', () => { closed = true; stops.forEach((s) => s()); timers.forEach(clearInterval); });
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write(': connected\n\n');
    const send = (event: string | null, data: unknown) => { if (!closed && !res.writableEnded) res.write(`${event ? `event: ${event}\n` : ''}data: ${JSON.stringify(data)}\n\n`); };
    timers.push(setInterval(() => { if (!closed) res.write(': ping\n\n'); }, 15_000));

    if (f.snapshot) {
      const snap = async () => { try { send('snapshot', await f.snapshot!(symbols)); } catch (e: any) { send('problem', { error: e?.message || String(e) }); } };
      await snap();
      timers.push(setInterval(snap, 60_000)); // day change, high and low move on
    }
    await Promise.all(symbols.map(async (s) => {
      try {
        const stop = await f.watch(s, (t) => send(null, { s, ...t }));
        if (closed) stop(); else stops.push(stop);
      } catch (e: any) { send('problem', { symbol: s, error: e?.message || String(e) }); }
    }));
  });

  app.get('/api/broker/:id/candles', async (req, res) => {
    const f = pick(req, res); if (!f) return;
    const symbol = String(req.query.symbol || '');
    if (!SYMBOL_OK.test(symbol)) { res.status(400).json({ error: 'Bad symbol.' }); return; }
    const end = Number(req.query.end) > 0 ? Number(req.query.end) : Date.now();
    const limit = Math.max(1, Math.min(Number(req.query.limit) || 1000, 5000));
    try { res.json({ candles: await f.candles(symbol, String(req.query.tf || '15m'), end, limit) }); } catch (e) { fail(res, e); }
  });

  app.get('/api/broker/:id/stream', async (req, res) => {
    const f = pick(req, res); if (!f) return;
    const symbol = String(req.query.symbol || '');
    if (!SYMBOL_OK.test(symbol)) { res.status(400).json({ error: 'Bad symbol.' }); return; }
    let stop: (() => void) | null = null;
    let closed = false;
    req.on('close', () => { closed = true; stop?.(); });
    try {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      res.write(': connected\n\n');
      const ka = setInterval(() => res.write(': ping\n\n'), 15_000);
      req.on('close', () => clearInterval(ka));
      const s = await f.watch(symbol, (t) => { if (!closed) res.write(`data: ${JSON.stringify(t)}\n\n`); });
      if (closed) s(); else stop = s;
    } catch (e: any) {
      if (!res.writableEnded) { res.write(`event: problem\ndata: ${JSON.stringify({ error: e?.message || String(e) })}\n\n`); res.end(); }
    }
  });
}
