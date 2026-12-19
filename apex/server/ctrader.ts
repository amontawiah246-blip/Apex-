/**
 * cTrader Open API client (JSON over WebSocket, port 5036). One class serves every cTrader broker:
 * Pepperstone and IC Markets differ only in the account the access token is linked to.
 *
 * Runs on the server only: the client secret and the access token never reach the browser.
 *
 * Protocol (Spotware Open API): connect to wss://{live|demo}.ctraderapi.com:5036, send
 * { clientMsgId, payloadType, payload }, authorise the application, then the account, then request.
 * Prices are integers in 1/100000 of the price. Trend bars are sent as a low plus offsets (deltaOpen ...).
 * Historical requests are limited to 5 per second per connection, so they are queued.
 */
import WebSocket from 'ws';
import { EventEmitter } from 'node:events';

export const OA = {
  HEARTBEAT: 51,
  APP_AUTH_REQ: 2100,
  ACCOUNT_AUTH_REQ: 2102,
  SYMBOLS_LIST_REQ: 2114,
  SYMBOL_BY_ID_REQ: 2116,
  SUBSCRIBE_SPOTS_REQ: 2127,
  UNSUBSCRIBE_SPOTS_REQ: 2129,
  SPOT_EVENT: 2131,
  GET_TRENDBARS_REQ: 2137,
  ERROR_RES: 2142,
  GET_ACCOUNTS_REQ: 2149,
} as const;

/** ProtoOATrendbarPeriod */
const PERIOD = { M1: 1, M3: 3, M5: 5, M15: 7, M30: 8, H1: 9, H4: 10, H12: 11, D1: 12, W1: 13, MN1: 14 } as const;
const MIN = 60_000;
const HOUR = 60 * MIN;

/** How each chart timeframe is served: a native cTrader period, or a native period grouped `mult` times. */
export const TF_PLAN: Record<string, { period: number; baseMs: number; mult: number }> = {
  '1m': { period: PERIOD.M1, baseMs: MIN, mult: 1 },
  '3m': { period: PERIOD.M3, baseMs: 3 * MIN, mult: 1 },
  '5m': { period: PERIOD.M5, baseMs: 5 * MIN, mult: 1 },
  '15m': { period: PERIOD.M15, baseMs: 15 * MIN, mult: 1 },
  '30m': { period: PERIOD.M30, baseMs: 30 * MIN, mult: 1 },
  '45m': { period: PERIOD.M15, baseMs: 15 * MIN, mult: 3 },
  '1h': { period: PERIOD.H1, baseMs: HOUR, mult: 1 },
  '2h': { period: PERIOD.H1, baseMs: HOUR, mult: 2 },
  '4h': { period: PERIOD.H4, baseMs: 4 * HOUR, mult: 1 },
  '6h': { period: PERIOD.H1, baseMs: HOUR, mult: 6 },
  '8h': { period: PERIOD.H1, baseMs: HOUR, mult: 8 },
  '12h': { period: PERIOD.H12, baseMs: 12 * HOUR, mult: 1 },
  '1d': { period: PERIOD.D1, baseMs: 24 * HOUR, mult: 1 },
  '1w': { period: PERIOD.W1, baseMs: 7 * 24 * HOUR, mult: 1 },
  '1M': { period: PERIOD.MN1, baseMs: 30 * 24 * HOUR, mult: 1 },
};

export interface BrokerCandle { time: number; open: number; high: number; low: number; close: number; volume: number; closed: boolean; isTickVolume: boolean }
export interface BrokerSymbol { id: number; name: string; description: string; enabled: boolean }
export interface Tick { t: number; bid?: number; ask?: number }

/** Groups candles of one size into candles `mult` times longer (2h from 1h ...), aligned to UTC multiples. */
export function groupCandles(bars: BrokerCandle[], mult: number, baseMs: number): BrokerCandle[] {
  if (mult <= 1) return bars;
  const span = baseMs * mult;
  const out: BrokerCandle[] = [];
  for (const b of bars) {
    const t = Math.floor(b.time / span) * span;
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

/** One trend bar from the wire (low + offsets, 1/100000 of the price) to a candle. */
export function decodeTrendbar(tb: any, digits: number): BrokerCandle {
  const low = Number(tb.low ?? 0);
  const px = (v: number) => Number((v / 100000).toFixed(digits));
  return {
    time: Number(tb.utcTimestampInMinutes) * MIN,
    open: px(low + Number(tb.deltaOpen ?? 0)),
    high: px(low + Number(tb.deltaHigh ?? 0)),
    low: px(low),
    close: px(low + Number(tb.deltaClose ?? 0)),
    volume: Number(tb.volume ?? 0),
    closed: true,
    isTickVolume: true,
  };
}

export interface CTraderConfig {
  label: string;
  clientId: string;
  clientSecret: string;
  accessToken: string;
  /** ctidTraderAccountId. Optional: found from the token by broker name when missing. */
  accountId?: number;
  /** Matches the broker name cTrader reports for the account (brokerTitleShort). */
  brokerMatch: RegExp;
  live: boolean;
  /** Replaces wss://{live|demo}.ctraderapi.com:5036 (tests). */
  url?: string;
}

type Pending = { resolve: (p: any) => void; reject: (e: Error) => void; timer: NodeJS.Timeout };

export class CTraderFeed extends EventEmitter {
  state: 'idle' | 'connecting' | 'ready' | 'error' = 'idle';
  error = '';
  accountId?: number;
  private ws: WebSocket | null = null;
  private ready: Promise<void> | null = null;
  private pending = new Map<string, Pending>();
  private seq = 0;
  private hb: NodeJS.Timeout | null = null;
  private histChain: Promise<unknown> = Promise.resolve();
  private symbolList: BrokerSymbol[] | null = null;
  private digits = new Map<number, number>();
  private watchers = new Map<number, Set<(t: Tick) => void>>();
  private last = new Map<number, { bid?: number; ask?: number }>();
  private retry: NodeJS.Timeout | null = null;
  private retryMs = 2000;

  constructor(readonly cfg: CTraderConfig) { super(); }

  get configured() { return !!(this.cfg.clientId && this.cfg.clientSecret && this.cfg.accessToken); }

  /** Connects and authorises once; later calls share the same connection. */
  ensure(): Promise<void> {
    if (this.state === 'ready' && this.ws?.readyState === WebSocket.OPEN) return Promise.resolve();
    if (this.ready) return this.ready;
    this.state = 'connecting';
    this.ready = this.open().then(
      () => { this.state = 'ready'; this.error = ''; this.retryMs = 2000; },
      (e) => { this.state = 'error'; this.error = e?.message || String(e); this.ready = null; this.teardown(); throw e; },
    );
    return this.ready;
  }

  private open(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const url = this.cfg.url || `wss://${this.cfg.live ? 'live' : 'demo'}.ctraderapi.com:5036`;
      const ws = new WebSocket(url);
      this.ws = ws;
      const fail = (e: Error) => reject(e);
      ws.once('error', fail);
      ws.on('message', (raw) => this.onMessage(raw.toString()));
      ws.on('close', () => this.onClose());
      ws.once('open', async () => {
        ws.off('error', fail);
        ws.on('error', () => { /* close follows */ });
        this.hb = setInterval(() => this.sendRaw({ payloadType: OA.HEARTBEAT, payload: {} }), 10_000);
        try {
          await this.request(OA.APP_AUTH_REQ, { clientId: this.cfg.clientId, clientSecret: this.cfg.clientSecret });
          let id = this.cfg.accountId;
          if (!id) {
            const res = await this.request(OA.GET_ACCOUNTS_REQ, { accessToken: this.cfg.accessToken });
            const list: any[] = res.ctidTraderAccount || [];
            const mine = list.filter((a) => this.cfg.brokerMatch.test(String(a.brokerTitleShort || a.brokerName || '')));
            const pick = mine.find((a) => !!a.isLive === this.cfg.live) || mine[0];
            if (!pick) {
              const seen = list.map((a) => `${a.brokerTitleShort || '?'}${a.isLive ? ' (live)' : ' (demo)'}`).join(', ');
              throw new Error(`No ${this.cfg.label} account is linked to this access token${seen ? `. It has: ${seen}` : ''}. Set the account id in the secrets.`);
            }
            id = Number(pick.ctidTraderAccountId);
            if (!!pick.isLive !== this.cfg.live) throw new Error(`The ${this.cfg.label} account found is a ${pick.isLive ? 'live' : 'demo'} account but the feed is set to ${this.cfg.live ? 'live' : 'demo'}.`);
          }
          this.accountId = id;
          await this.request(OA.ACCOUNT_AUTH_REQ, { ctidTraderAccountId: id, accessToken: this.cfg.accessToken });
          resolve();
        } catch (e: any) { reject(e instanceof Error ? e : new Error(String(e))); }
      });
    });
  }

  private onClose() {
    const wasReady = this.state === 'ready';
    this.teardown();
    this.state = 'idle';
    for (const [, p] of this.pending) { clearTimeout(p.timer); p.reject(new Error('The broker connection closed.')); }
    this.pending.clear();
    if (wasReady && this.watchers.size) this.scheduleReconnect();
  }

  private teardown() {
    if (this.hb) clearInterval(this.hb);
    this.hb = null;
    const ws = this.ws;
    this.ws = null;
    this.ready = null;
    try { ws?.removeAllListeners(); ws?.on('error', () => {}); ws?.close(); } catch { /* already closed */ }
  }

  private scheduleReconnect() {
    if (this.retry) return;
    this.retry = setTimeout(async () => {
      this.retry = null;
      try {
        await this.ensure();
        const ids = [...this.watchers.keys()];
        if (ids.length) await this.request(OA.SUBSCRIBE_SPOTS_REQ, { ctidTraderAccountId: this.accountId, symbolId: ids, subscribeToSpotTimestamp: true });
      } catch { this.retryMs = Math.min(this.retryMs * 2, 60_000); if (this.watchers.size) this.scheduleReconnect(); }
    }, this.retryMs);
  }

  private sendRaw(msg: object) { if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg)); }

  private onMessage(text: string) {
    let m: any;
    try { m = JSON.parse(text); } catch { return; }
    const type = Number(m.payloadType);
    const payload = m.payload || {};
    if (type === OA.SPOT_EVENT) { this.onSpot(payload); return; }
    const id = m.clientMsgId as string | undefined;
    const p = id ? this.pending.get(id) : undefined;
    if (!p || !id) return;
    this.pending.delete(id);
    clearTimeout(p.timer);
    if (type === OA.ERROR_RES) p.reject(new Error(`${payload.errorCode || 'ERROR'}${payload.description ? `: ${payload.description}` : ''}`));
    else p.resolve(payload);
  }

  private onSpot(p: any) {
    const sid = Number(p.symbolId);
    const set = this.watchers.get(sid);
    if (!set) return;
    const d = this.digits.get(sid) ?? 5;
    const prev = this.last.get(sid) || {};
    const bid = p.bid != null ? Number((Number(p.bid) / 100000).toFixed(d)) : prev.bid;
    const ask = p.ask != null ? Number((Number(p.ask) / 100000).toFixed(d)) : prev.ask;
    this.last.set(sid, { bid, ask });
    const tick: Tick = { t: p.timestamp ? Number(p.timestamp) : Date.now(), bid, ask };
    for (const fn of set) fn(tick);
  }

  request(payloadType: number, payload: object, timeoutMs = 15_000): Promise<any> {
    return new Promise((resolve, reject) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) { reject(new Error('Not connected to the broker.')); return; }
      const clientMsgId = `m${++this.seq}`;
      const timer = setTimeout(() => { this.pending.delete(clientMsgId); reject(new Error('The broker did not answer in time.')); }, timeoutMs);
      this.pending.set(clientMsgId, { resolve, reject, timer });
      this.ws.send(JSON.stringify({ clientMsgId, payloadType, payload }));
    });
  }

  /** Historical requests: at most 5 per second per connection, so they go one after another. */
  private historical<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.histChain.then(fn, fn);
    this.histChain = run.then(() => new Promise((r) => setTimeout(r, 230)), () => new Promise((r) => setTimeout(r, 230)));
    return run;
  }

  async symbols(): Promise<BrokerSymbol[]> {
    await this.ensure();
    if (this.symbolList) return this.symbolList;
    const res = await this.request(OA.SYMBOLS_LIST_REQ, { ctidTraderAccountId: this.accountId });
    const list: BrokerSymbol[] = (res.symbol || [])
      .map((s: any): BrokerSymbol => ({ id: Number(s.symbolId), name: String(s.symbolName), description: String(s.description || ''), enabled: s.enabled !== false }))
      .filter((s: BrokerSymbol) => s.enabled);
    this.symbolList = list;
    return list;
  }

  private async meta(name: string): Promise<{ id: number; digits: number }> {
    const list = await this.symbols();
    const q = name.toUpperCase();
    const s = list.find((x) => x.name.toUpperCase() === q);
    if (!s) throw new Error(`${this.cfg.label} has no symbol named ${name}.`);
    if (!this.digits.has(s.id)) {
      const res = await this.request(OA.SYMBOL_BY_ID_REQ, { ctidTraderAccountId: this.accountId, symbolId: [s.id] });
      const d = Number(res.symbol?.[0]?.digits);
      this.digits.set(s.id, Number.isFinite(d) ? d : 5);
    }
    return { id: s.id, digits: this.digits.get(s.id)! };
  }

  /** The `limit` candles that end at or before `endMs` (newest last). */
  async candles(name: string, tf: string, endMs: number, limit: number): Promise<BrokerCandle[]> {
    const plan = TF_PLAN[tf];
    if (!plan) throw new Error(`${this.cfg.label} cannot give ${tf} candles. Pick 1m, 3m, 5m, 15m, 30m, 45m, 1h, 2h, 4h, 6h, 8h, 12h, 1d, 1w or 1M.`);
    await this.ensure();
    const { id, digits } = await this.meta(name);
    const want = Math.max(1, Math.min(limit, 5000));
    const baseCount = want * plan.mult + plan.mult; // one group of slack for the partial group at the edge
    const span = baseCount * plan.baseMs * 1.6; // markets close at weekends: ask for more time than bars
    const res = await this.historical(() => this.request(OA.GET_TRENDBARS_REQ, {
      ctidTraderAccountId: this.accountId, symbolId: id, period: plan.period,
      fromTimestamp: Math.max(0, Math.floor(endMs - span)), toTimestamp: Math.floor(endMs), count: baseCount,
    }, 30_000));
    const bars = (res.trendbar || []).map((t: any) => decodeTrendbar(t, digits)).sort((a: BrokerCandle, b: BrokerCandle) => a.time - b.time);
    const grouped = groupCandles(bars, plan.mult, plan.baseMs);
    return grouped.slice(-want);
  }

  /** Live bid/ask for one symbol. Returns the function that stops it. */
  async watch(name: string, onTick: (t: Tick) => void): Promise<() => void> {
    await this.ensure();
    const { id } = await this.meta(name);
    let set = this.watchers.get(id);
    if (!set) {
      set = new Set();
      this.watchers.set(id, set);
      await this.request(OA.SUBSCRIBE_SPOTS_REQ, { ctidTraderAccountId: this.accountId, symbolId: [id], subscribeToSpotTimestamp: true });
    }
    set.add(onTick);
    const last = this.last.get(id);
    if (last && (last.bid != null || last.ask != null)) onTick({ t: Date.now(), ...last });
    return () => {
      const s = this.watchers.get(id);
      if (!s) return;
      s.delete(onTick);
      if (s.size === 0) {
        this.watchers.delete(id);
        void this.request(OA.UNSUBSCRIBE_SPOTS_REQ, { ctidTraderAccountId: this.accountId, symbolId: [id] }).catch(() => {});
      }
    };
  }

  close() { if (this.retry) clearTimeout(this.retry); this.retry = null; this.watchers.clear(); this.teardown(); this.state = 'idle'; }
}
