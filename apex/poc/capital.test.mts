/**
 * Capital.com feed against a MOCK Capital.com server (REST + streaming WebSocket). No real account, no credentials.
 * Proves login, market list, search, snapshot, candle history (windows, gaps, grouping), session expiry, live
 * streaming (shared subscriptions, the 40-per-connection limit) and the app's routes.
 * It cannot prove that a real Capital.com account accepts the key: that needs a real demo login.
 */
import http from 'node:http';
import express from 'express';
import { WebSocketServer } from 'ws';
import { mountBrokers, resetBrokersForTests } from '../server/brokers';
import { categoryOf, groupMonthly, toSymbol } from '../server/capital';
import { subscribeBrokerQuotes } from '../src/services/brokerApi';

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, extra = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + extra}`); };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));


/** Just enough of the browser's EventSource to run the app's helper under Node. */
class FakeEventSource {
  onmessage: ((ev: { data: string }) => void) | null = null;
  private handlers = new Map<string, ((ev: { data: string }) => void)[]>();
  private ctrl = new AbortController();
  constructor(url: string) {
    void (async () => {
      try {
        const r = await fetch(url, { signal: this.ctrl.signal });
        const reader = r.body!.getReader(); const dec = new TextDecoder(); let buf = '';
        for (;;) {
          const { done, value } = await reader.read(); if (done) break;
          buf += dec.decode(value, { stream: true });
          let i: number;
          while ((i = buf.indexOf('\n\n')) >= 0) {
            const block = buf.slice(0, i); buf = buf.slice(i + 2);
            const data = /^data: (.*)$/m.exec(block)?.[1]; if (data === undefined) continue;
            const ev = /^event: (.*)$/m.exec(block)?.[1];
            if (!ev) this.onmessage?.({ data }); else for (const h of this.handlers.get(ev) || []) h({ data });
          }
        }
      } catch { /* closed */ }
    })();
  }
  addEventListener(name: string, h: (ev: { data: string }) => void) { this.handlers.set(name, [...(this.handlers.get(name) || []), h]); }
  close() { this.ctrl.abort(); }
}

// ---------- pure helpers
ok('instrument types map to app categories', categoryOf('CURRENCIES') === 'forex' && categoryOf('SHARES') === 'stocks' && categoryOf('CRYPTOCURRENCIES') === 'crypto' && categoryOf('COMMODITIES') === 'commodities' && categoryOf('INDICES') === 'indices' && categoryOf('BONDS') === 'indices');
const sy = toSymbol({ epic: 'USDJPY', instrumentName: 'USD/JPY', instrumentType: 'CURRENCIES', bid: 150.1, offer: 150.12 })!;
ok('symbol: epic, name, forex, yen pair keeps 3 decimals', sy.name === 'USDJPY' && sy.description === 'USD/JPY' && sy.category === 'forex' && sy.precision === 3 && sy.group === 'Currencies', JSON.stringify(sy));
ok('symbol: decimals read from the quote', toSymbol({ epic: 'EURUSD', instrumentType: 'CURRENCIES', bid: 1.08563, offer: 1.08571 })!.precision === 5);
ok('symbol without an epic is dropped', toSymbol({ instrumentName: 'x' }) === null);
const D = 86_400_000;
const days = Array.from({ length: 70 }, (_, i) => ({ time: Date.UTC(2026, 0, 1) + i * D, open: 10 + i, high: 20 + i, low: 5, close: 11 + i, volume: 1, closed: true, isTickVolume: true }));
const months = groupMonthly(days);
ok('days group into calendar months (UTC)', months.length === 3 && months[0].time === Date.UTC(2026, 0, 1) && months[1].time === Date.UTC(2026, 1, 1) && months[0].open === 10 && months[0].close === 11 + 30 && months[0].volume === 31, JSON.stringify(months.map((m) => m.time)));

// ---------- mock Capital.com
const TOKEN = { cst: '', xst: '' };
let loginCount = 0, subscribeMsgs: string[][] = [], unsubscribed: string[] = [], pings = 0;
let acceptLogin = true;
let truncate: 'old' | 'new' = 'old';
let closedFrom = 0, closedTo = 0; // a period without candles (weekend)
const STEP: Record<string, number> = { MINUTE: 60e3, MINUTE_5: 300e3, MINUTE_15: 900e3, MINUTE_30: 1800e3, HOUR: 3600e3, HOUR_4: 14400e3, DAY: D, WEEK: 7 * D };
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 19);
const MARKETS = [
  { epic: 'GOLD', instrumentName: 'Gold', instrumentType: 'COMMODITIES', bid: 2650.12, offer: 2650.52, netChange: 12.12, percentageChange: 0.46, high: 2660.1, low: 2630.5, marketStatus: 'TRADEABLE' },
  { epic: 'EURUSD', instrumentName: 'EUR/USD', instrumentType: 'CURRENCIES', bid: 1.0856, offer: 1.0857, netChange: -0.0016, percentageChange: -0.15, high: 1.09, low: 1.08, marketStatus: 'TRADEABLE' },
  { epic: 'AAPL', instrumentName: 'Apple Inc', instrumentType: 'SHARES', bid: 190.1, offer: 190.2, netChange: 1, percentageChange: 0.5, marketStatus: 'CLOSED' },
];
const NAV_ONLY = [{ epic: 'TSLA', instrumentName: 'Tesla', instrumentType: 'SHARES', bid: 250.1, offer: 250.3 }];

const json = (res: http.ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(body)); };
const rest = http.createServer((req, res) => {
  const u = new URL(req.url!, 'http://x');
  if (req.method === 'POST' && u.pathname === '/session') {
    let body = ''; req.on('data', (c) => (body += c)); req.on('end', () => {
      const b = JSON.parse(body || '{}');
      if (req.headers['x-cap-api-key'] !== 'key1') return json(res, 401, { errorCode: 'error.invalid.api.key' });
      if (!acceptLogin || b.identifier !== 'me@x.com' || b.password !== 'pw') return json(res, 401, { errorCode: 'error.invalid.details' });
      loginCount++;
      TOKEN.cst = `cst-${loginCount}`; TOKEN.xst = `xst-${loginCount}`;
      json(res, 200, { accountType: 'CFD' }, { CST: TOKEN.cst, 'X-SECURITY-TOKEN': TOKEN.xst });
    });
    return;
  }
  if (req.headers.cst !== TOKEN.cst || req.headers['x-security-token'] !== TOKEN.xst || req.headers['x-cap-api-key'] !== 'key1') return json(res, 401, { errorCode: 'error.invalid.session.token' });
  if (u.pathname === '/ping') { pings++; return json(res, 200, { status: 'OK' }); }
  if (u.pathname === '/markets') {
    if (u.searchParams.has('searchTerm')) { const q = u.searchParams.get('searchTerm')!.toLowerCase(); return json(res, 200, { markets: [...MARKETS, ...NAV_ONLY].filter((m) => m.epic.toLowerCase().includes(q) || m.instrumentName.toLowerCase().includes(q)) }); }
    if (u.searchParams.has('epics')) { const e = u.searchParams.get('epics')!.split(','); return json(res, 200, { marketDetails: MARKETS.filter((m) => e.includes(m.epic)) }); }
    return json(res, 200, { markets: MARKETS.map(({ epic, instrumentName, instrumentType, bid, offer }) => ({ epic, instrumentName, instrumentType, bid, offer })) });
  }
  if (u.pathname === '/marketnavigation') return json(res, 200, { nodes: [{ id: 'n1', name: 'Shares' }] });
  if (u.pathname === '/marketnavigation/n1') return json(res, 200, { markets: NAV_ONLY });
  const m = /^\/prices\/([^/]+)$/.exec(u.pathname);
  if (m) {
    if (m[1] === 'NOPE') return json(res, 404, { errorCode: 'error.prices.not-found' });
    const step = STEP[u.searchParams.get('resolution') || 'MINUTE'];
    const from = Date.parse(u.searchParams.get('from') + 'Z'), to = Date.parse(u.searchParams.get('to') + 'Z');
    let t = Math.ceil(from / step) * step;
    const all: any[] = [];
    for (; t <= to; t += step) {
      if (t >= closedFrom && t < closedTo) continue;
      const c = 2000 + ((t / step) % 100);
      all.push({ snapshotTime: iso(t + 3_600_000), snapshotTimeUTC: iso(t), openPrice: { bid: c - 1, ask: c - 0.5 }, closePrice: { bid: c, ask: c + 0.5 }, highPrice: { bid: c + 2, ask: c + 2.5 }, lowPrice: { bid: c - 2, ask: c - 1.5 }, lastTradedVolume: 7 });
    }
    const prices = all.length > 1000 ? (truncate === 'old' ? all.slice(0, 1000) : all.slice(-1000)) : all;
    return json(res, 200, { prices, instrumentType: 'COMMODITIES' });
  }
  json(res, 404, { errorCode: 'error.not-found' });
});
await new Promise<void>((r) => rest.listen(0, r));
const restPort = (rest.address() as any).port;

const wss = new WebSocketServer({ port: 0 });
const wsPort = (wss.address() as any).port;
let connections = 0, maxEpicsOnOneConnection = 0;
wss.on('connection', (ws) => {
  connections++;
  const epics = new Set<string>();
  const timer = setInterval(() => {
    for (const epic of epics) ws.send(JSON.stringify({ status: 'OK', destination: 'quote', payload: { epic, product: 'CFD', bid: 2651.5, bidQty: 1, ofr: 2651.9, ofrQty: 1, timestamp: Date.now() } }));
  }, 80);
  ws.on('close', () => clearInterval(timer));
  ws.on('message', (raw) => {
    const m = JSON.parse(raw.toString());
    const reply = (status: string, payload: object) => ws.send(JSON.stringify({ status, destination: m.destination, correlationId: m.correlationId, payload }));
    if (m.cst !== TOKEN.cst || m.securityToken !== TOKEN.xst) return reply('ERROR', { errorCode: 'error.invalid.session.token' });
    if (m.destination === 'ping') return reply('OK', {});
    if (m.destination === 'marketData.subscribe') {
      subscribeMsgs.push(m.payload.epics);
      const subscriptions: Record<string, string> = {};
      for (const e of m.payload.epics) { if (e === 'BAD') subscriptions[e] = 'NOT_FOUND'; else { epics.add(e); subscriptions[e] = 'PROCESSED'; } }
      maxEpicsOnOneConnection = Math.max(maxEpicsOnOneConnection, epics.size);
      return reply('OK', { subscriptions });
    }
    if (m.destination === 'marketData.unsubscribe') { for (const e of m.payload.epics) { epics.delete(e); unsubscribed.push(e); } return reply('OK', { subscriptions: {} }); }
  });
});

Object.assign(process.env, { CAPITAL_API_KEY: 'key1', CAPITAL_IDENTIFIER: 'me@x.com', CAPITAL_PASSWORD: 'pw', CAPITAL_API_URL: `http://127.0.0.1:${restPort}`, CAPITAL_WS_URL: `ws://127.0.0.1:${wsPort}` });
resetBrokersForTests();
const app = express();
mountBrokers(app);
const srv = await new Promise<http.Server>((r) => { const s = app.listen(0, () => r(s)); });
const base = `http://127.0.0.1:${(srv.address() as any).port}`;
const j = async (p: string) => { const r = await fetch(base + p); return { status: r.status, body: await r.json().catch(() => ({})) as any }; };
const readSse = async (url: string, ms: number, enough: (txt: string) => boolean) => {
  const ctrl = new AbortController();
  const r = await fetch(url, { signal: ctrl.signal });
  const reader = r.body!.getReader(); const dec = new TextDecoder(); let txt = '';
  const t0 = Date.now();
  while (Date.now() - t0 < ms && !enough(txt)) { const race = await Promise.race([reader.read(), wait(300).then(() => null)]); if (race && race.value) txt += dec.decode(race.value); }
  return { txt, stop: () => ctrl.abort() };
};
const events = (txt: string) => txt.split('\n\n').map((b) => { const ev = /^event: (.*)$/m.exec(b)?.[1] || 'message'; const d = /^data: (.*)$/m.exec(b)?.[1]; return d ? { ev, data: JSON.parse(d) } : null; }).filter(Boolean) as { ev: string; data: any }[];

// ---------- status, symbols, search
let r = await j('/api/broker/status');
ok('status: Capital.com configured, nothing connected yet', r.body.capital.configured === true && r.body.capital.label === 'Capital.com' && r.body.capital.state === 'idle', JSON.stringify(r.body.capital));

r = await j('/api/broker/capital/symbols');
const names = (r.body.symbols || []).map((s: any) => s.name);
ok('symbols: /markets list plus the navigation tree (TSLA only exists there)', r.status === 200 && ['AAPL', 'EURUSD', 'GOLD', 'TSLA'].every((n) => names.includes(n)), JSON.stringify(names));
const gold = r.body.symbols.find((s: any) => s.name === 'GOLD'), eur = r.body.symbols.find((s: any) => s.name === 'EURUSD'), aapl = r.body.symbols.find((s: any) => s.name === 'AAPL');
ok('symbols carry category, group and precision', gold.category === 'commodities' && gold.precision === 2 && eur.category === 'forex' && eur.precision === 4 && aapl.category === 'stocks' && aapl.group === 'Shares', JSON.stringify([gold, eur, aapl]));
ok('one login, session headers accepted by the server', loginCount === 1);
r = await j('/api/broker/status');
ok('status after login: ready, account type known', r.body.capital.state === 'ready' && r.body.capital.accountType === 'live', JSON.stringify(r.body.capital));

r = await j('/api/broker/capital/search?q=tes');
ok('search goes to Capital.com and finds TSLA', r.status === 200 && r.body.symbols.some((s: any) => s.name === 'TSLA'), JSON.stringify(r.body));
r = await j('/api/broker/capital/search?q=a');
ok('search needs 2 characters', r.status === 400);
r = await j('/api/broker/pepperstone/search?q=gold');
ok('brokers without search say so (not configured is fine too)', r.status === 404 || r.status === 503);

// ---------- candles
const H = 3_600_000;
const now = Date.now();
r = await j(`/api/broker/capital/candles?symbol=GOLD&tf=15m&limit=10&end=${now}`);
ok('candles 15m: 10 returned, newest last, bid prices', r.status === 200 && r.body.candles.length === 10 && r.body.candles[9].time > r.body.candles[0].time && r.body.candles[0].close === 2000 + ((r.body.candles[0].time / 900_000) % 100) && r.body.candles[0].volume === 7, JSON.stringify(r.body.candles?.[0]));
r = await j(`/api/broker/capital/candles?symbol=GOLD&tf=2h&limit=5&end=${now}`);
ok('2h candles grouped from 1h on UTC multiples', r.status === 200 && r.body.candles.length === 5 && r.body.candles.every((b: any) => b.time % (2 * H) === 0), JSON.stringify(r.body.candles?.map((b: any) => b.time / H)));
r = await j(`/api/broker/capital/candles?symbol=GOLD&tf=3m&limit=20&end=${now}`);
ok('3m candles grouped from 1m', r.status === 200 && r.body.candles.length === 20 && r.body.candles.every((b: any) => b.time % 180_000 === 0), JSON.stringify(r.body.candles?.length));
r = await j(`/api/broker/capital/candles?symbol=GOLD&tf=1M&limit=3&end=${now}`);
ok('1M candles are calendar months built from days', r.status === 200 && r.body.candles.length === 3 && r.body.candles.every((b: any) => new Date(b.time).getUTCDate() === 1), JSON.stringify(r.body.candles?.map((b: any) => new Date(b.time).toISOString())));
r = await j('/api/broker/capital/candles?symbol=GOLD&tf=1s');
ok('1s candles refused with a clear message', r.status === 502 && /cannot give 1s/.test(r.body.error), JSON.stringify(r.body));
r = await j('/api/broker/capital/candles?symbol=NOPE&tf=15m');
ok('unknown market is a clear error', r.status === 502 && /does not know that market/.test(r.body.error), JSON.stringify(r.body));
r = await j('/api/broker/capital/candles?symbol=%3Cscript%3E&tf=15m');
ok('bad symbol text rejected', r.status === 400);

for (const mode of ['old', 'new'] as const) {
  truncate = mode;
  // 1500 hourly candles need two windows; a 3-day weekend gap sits in the middle
  closedFrom = Math.floor(now / H) * H - 700 * H; closedTo = closedFrom + 72 * H;
  r = await j(`/api/broker/capital/candles?symbol=GOLD&tf=1h&limit=1500&end=${now}`);
  const c: any[] = r.body.candles || [];
  const times = c.map((b) => b.time);
  const sorted = times.every((t, i) => i === 0 || t > times[i - 1]);
  const dupes = new Set(times).size === times.length;
  const gap = c.filter((b) => b.time >= closedFrom && b.time < closedTo).length;
  ok(`1500 x 1h across windows and a weekend gap (API cuts at the ${mode} end): all 1500, ordered, no duplicates, none inside the gap`, r.status === 200 && c.length === 1500 && sorted && dupes && gap === 0, `${r.status} len=${c.length} sorted=${sorted} dupes=${dupes} gap=${gap}`);
  // no hole bigger than the gap anywhere else
  let holes = 0; for (let i = 1; i < times.length; i++) if (times[i] - times[i - 1] > H && !(times[i - 1] < closedFrom && times[i] >= closedTo)) holes++;
  ok(`no missing hours outside the gap (cut at the ${mode} end)`, holes === 0, `holes=${holes}`);
}
truncate = 'old'; closedFrom = closedTo = 0;

// ---------- session expiry: tokens die, the next request logs in again and succeeds
const before = loginCount;
TOKEN.cst = 'someone-else';
r = await j(`/api/broker/capital/candles?symbol=GOLD&tf=1h&limit=3&end=${now}`);
ok('expired session: new login, request still succeeds', r.status === 200 && r.body.candles.length === 3 && loginCount === before + 1, `${r.status} logins ${before}->${loginCount} ${JSON.stringify(r.body)}`);

// ---------- live streaming
const s1 = await readSse(`${base}/api/broker/capital/stream?symbol=GOLD`, 3000, (t) => (t.match(/data:/g) || []).length >= 3);
const s2 = await readSse(`${base}/api/broker/capital/stream?symbol=GOLD`, 3000, (t) => (t.match(/data:/g) || []).length >= 2);
const ticks = events(s1.txt).map((e) => e.data);
ok('stream sends ticks with bid and ask (ofr)', ticks.length >= 3 && ticks[0].bid === 2651.5 && ticks[0].ask === 2651.9 && ticks[0].t > 1e12, JSON.stringify(ticks[0]));
ok('two streams of one epic share a single subscription', subscribeMsgs.flat().filter((e) => e === 'GOLD').length === 1, JSON.stringify(subscribeMsgs));
s1.stop(); await wait(200);
ok('one viewer left: still subscribed', !unsubscribed.includes('GOLD'));
s2.stop(); await wait(400);
ok('last viewer gone: epic unsubscribed', unsubscribed.includes('GOLD'), JSON.stringify(unsubscribed));

// watchlist stream: snapshot + ticks + one refused symbol
const q = await readSse(`${base}/api/broker/capital/quotes?symbols=GOLD,EURUSD,BAD`, 4000, (t) => events(t).filter((e) => e.ev === 'message').length >= 4 && /problem/.test(t));
const ev = events(q.txt);
const snap = ev.find((e) => e.ev === 'snapshot')?.data;
ok('quotes: snapshot has price, previous close (bid - net change) and day change', !!snap && Math.abs(snap.GOLD.prevClose - 2638) < 1e-9 && snap.GOLD.changePct === 0.46 && snap.EURUSD.bid === 1.0856 && snap.GOLD.high === 2660.1, JSON.stringify(snap));
ok('quotes: ticks carry the symbol', ev.some((e) => e.ev === 'message' && e.data.s === 'GOLD' && e.data.bid === 2651.5) && ev.some((e) => e.ev === 'message' && e.data.s === 'EURUSD'), JSON.stringify(ev.slice(0, 5)));
ok('quotes: a refused symbol is reported, the others keep streaming', ev.some((e) => e.ev === 'problem' && e.data.symbol === 'BAD' && /no live prices for BAD/.test(e.data.error)), JSON.stringify(ev.filter((e) => e.ev === 'problem')));
q.stop(); await wait(300);

// the 40 per connection limit: 45 symbols use two connections
subscribeMsgs = []; const connBefore = connections;
const many = Array.from({ length: 45 }, (_, i) => `E${i + 1}`).join(',');
const q2 = await readSse(`${base}/api/broker/capital/quotes?symbols=${many}`, 5000, (t) => new Set(events(t).filter((e) => e.ev === 'message').map((e) => e.data.s)).size >= 45);
const got = new Set(events(q2.txt).filter((e) => e.ev === 'message').map((e) => e.data.s));
// one connection is still open from the tests above and takes the first 40; the other 5 need exactly one new one
ok('45 symbols: all stream, spread over 2 connections, none above 40', got.size === 45 && connections - connBefore === 1 && maxEpicsOnOneConnection <= 40, `streams=${got.size} conns=${connections - connBefore} max=${maxEpicsOnOneConnection}`);
q2.stop(); await wait(300);
r = await j(`/api/broker/capital/quotes?symbols=${Array.from({ length: 151 }, (_, i) => `S${i}`).join(',')}`);
ok('more than 150 symbols refused', r.status === 400);

// browser helper: watchlist rows get price and change
const seen: any[] = [];
const un = subscribeBrokerQuotes([{ provider: 'capital', symbol: 'GOLD' }, { provider: 'deriv', symbol: 'frxXAUUSD' }], (p, s, qq) => seen.push({ p, s, ...qq }), { base, EventSourceCtor: FakeEventSource as unknown as typeof EventSource });
await wait(1500);
un();
ok('browser helper: first the snapshot price + change, then live prices with change from the previous close', seen.length >= 2 && seen[0].price === 2650.12 && seen[0].changePct === 0.46 && seen.some((x) => x.price === 2651.5 && Math.abs(x.changePct - ((2651.5 - 2638) / 2638) * 100) < 1e-9) && seen.every((x) => x.p === 'capital'), JSON.stringify(seen.slice(0, 3)));

// ---------- wrong login: clear text, and no hammering
await wait(500);
acceptLogin = false; TOKEN.cst = 'x';
resetBrokersForTests();
const l0 = loginCount;
r = await j('/api/broker/capital/symbols');
ok('refused login says which secrets to check', r.status === 502 && /CAPITAL_IDENTIFIER/.test(r.body.error) && /CAPITAL_PASSWORD/.test(r.body.error), JSON.stringify(r.body));
const refusedAt = Date.now();
r = await j('/api/broker/capital/symbols');
ok('a repeated call within 30 s does not try the login again', r.status === 502 && Date.now() - refusedAt < 500, `${r.status} ${Date.now() - refusedAt}ms`);
r = await j('/api/broker/status');
ok('status shows the error', r.body.capital.state === 'error' && /CAPITAL_IDENTIFIER/.test(r.body.capital.error), JSON.stringify(r.body.capital));
ok('no extra session was created', loginCount === l0);

// ---------- not configured
for (const k of ['CAPITAL_API_KEY', 'CAPITAL_PASSWORD']) delete process.env[k];
resetBrokersForTests();
r = await j('/api/broker/capital/symbols');
ok('missing secrets are named', r.status === 503 && /CAPITAL_API_KEY/.test(r.body.error) && /CAPITAL_PASSWORD/.test(r.body.error) && !/CAPITAL_IDENTIFIER/.test(r.body.error), JSON.stringify(r.body));
process.env.CAPITAL_API_KEY = 'MY_CAPITAL_API_KEY'; process.env.CAPITAL_PASSWORD = 'pw';
resetBrokersForTests();
r = await j('/api/broker/status');
ok('a placeholder value counts as missing', r.body.capital.configured === false && r.body.capital.missing.includes('CAPITAL_API_KEY'), JSON.stringify(r.body.capital));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
