/**
 * Broker feeds against a MOCK cTrader server and a MOCK FXCM bridge (no real broker, no credentials).
 * Proves the message flow, decoding, grouping, routes and the candle builder. It cannot prove that a real
 * Pepperstone / IC Markets / FXCM account accepts the credentials: that needs a real demo login.
 */
import http from 'node:http';
import express from 'express';
import { WebSocketServer } from 'ws';
import { mountBrokers, resetBrokersForTests } from '../server/brokers';
import { decodeTrendbar, groupCandles, TF_PLAN } from '../server/ctrader';
import { applyTick } from '../src/services/brokerApi';

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, extra = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + extra}`); };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------- pure helpers
const tb = decodeTrendbar({ low: 230012345, deltaOpen: 1000, deltaHigh: 5000, deltaClose: 2500, volume: '77', utcTimestampInMinutes: 29_000_000 }, 2);
ok('trendbar decodes low + offsets / 100000', tb.low === 2300.12 && tb.open === 2300.13 && tb.high === 2300.17 && tb.close === 2300.15 && tb.volume === 77 && tb.time === 29_000_000 * 60000, JSON.stringify(tb));
const H = 3_600_000;
const hours = [0, 1, 2, 3].map((i) => ({ time: i * H, open: 10 + i, high: 12 + i, low: 9 + i, close: 11 + i, volume: 5, closed: true, isTickVolume: true }));
const g = groupCandles(hours, 2, H);
ok('2h grouped from 1h', g.length === 2 && g[0].open === 10 && g[0].close === 12 && g[0].high === 13 && g[0].low === 9 && g[0].volume === 10, JSON.stringify(g[0]));
ok('every chart timeframe has a plan', ['1m', '5m', '15m', '45m', '1h', '2h', '4h', '1d', '1w', '1M'].every((t) => TF_PLAN[t]));
let c = applyTick(null, 60_000, 125_000, 10)!;
ok('first tick opens a candle on the grid', c.time === 120_000 && c.open === 10);
c = applyTick(c, 60_000, 130_000, 12)!; c = applyTick(c, 60_000, 140_000, 9)!;
ok('ticks update high/low/close', c.high === 12 && c.low === 9 && c.close === 9 && c.volume === 3);
const c2 = applyTick(c, 60_000, 185_000, 11)!;
ok('a tick after the period starts the next candle', c2.time === 180_000 && c2.open === 11);
ok('a late tick is ignored', applyTick(c2, 60_000, 100_000, 5) === null);
const c3 = applyTick({ ...c2, time: 79_200_000 }, 86_400_000, 79_200_000 + 90_000_000, 7)!;
ok('day candle keeps the broker open time', (c3.time - 79_200_000) % 86_400_000 === 0 && c3.time === 79_200_000 + 86_400_000);

// ---------- mock cTrader server
const seen: number[] = [];
const wss = new WebSocketServer({ port: 0 });
const wsPort = (wss.address() as any).port;
let accountAuthed = false, spotTimer: NodeJS.Timeout | null = null;
wss.on('connection', (ws) => {
  ws.on('message', (raw) => {
    const m = JSON.parse(raw.toString());
    seen.push(m.payloadType);
    const reply = (payloadType: number, payload: object) => ws.send(JSON.stringify({ clientMsgId: m.clientMsgId, payloadType, payload }));
    const p = m.payload || {};
    switch (m.payloadType) {
      case 51: break;
      case 2100: p.clientId === 'cid' && p.clientSecret === 'sec' ? reply(2101, {}) : reply(2142, { errorCode: 'CH_CLIENT_AUTH_FAILURE', description: 'bad app' }); break;
      case 2149: reply(2150, { accessToken: p.accessToken, ctidTraderAccount: [{ ctidTraderAccountId: '111', isLive: false, brokerTitleShort: 'IC Markets' }, { ctidTraderAccountId: '222', isLive: false, brokerTitleShort: 'Pepperstone' }] }); break;
      case 2102: accountAuthed = p.accessToken === 'tok'; accountAuthed ? reply(2103, { ctidTraderAccountId: p.ctidTraderAccountId }) : reply(2142, { errorCode: 'CH_ACCESS_TOKEN_INVALID', description: 'bad token' }); break;
      case 2114: reply(2115, { ctidTraderAccountId: p.ctidTraderAccountId, symbol: [{ symbolId: '41', symbolName: 'XAUUSD', enabled: true, description: 'Gold vs US Dollar' }, { symbolId: '1', symbolName: 'EURUSD', enabled: true }, { symbolId: '9', symbolName: 'OLD', enabled: false }] }); break;
      case 2116: reply(2117, { symbol: [{ symbolId: p.symbolId[0], digits: p.symbolId[0] === 41 ? 2 : 5 }] }); break;
      case 2127:
        reply(2128, {});
        ws.send(JSON.stringify({ payloadType: 2131, payload: { symbolId: '41', bid: 230055000, ask: 230095000, timestamp: '1760000000000' } }));
        spotTimer = setInterval(() => ws.send(JSON.stringify({ payloadType: 2131, payload: { symbolId: '41', bid: 230100000, timestamp: String(Date.now()) } })), 100);
        break;
      case 2129: if (spotTimer) clearInterval(spotTimer); reply(2130, {}); break;
      case 2137: {
        const n = Math.min(p.count, 30);
        const base = Math.floor(p.toTimestamp / 3_600_000) * 60; // minutes
        reply(2138, { period: p.period, symbolId: p.symbolId, trendbar: Array.from({ length: n }, (_, i) => ({ low: 230000000 + i * 1000, deltaOpen: 1000, deltaHigh: 2000, deltaClose: 1000, volume: 10 + i, utcTimestampInMinutes: base - (n - 1 - i) * 60 })) });
        break;
      }
      default: reply(2142, { errorCode: 'UNKNOWN', description: `type ${m.payloadType}` });
    }
  });
});

// ---------- mock FXCM bridge
const bridge = http.createServer((req, res) => {
  const u = new URL(req.url!, 'http://x');
  if (req.headers['x-bridge-key'] !== 'k') { res.writeHead(401, { 'content-type': 'application/json' }); res.end('{"error":"bad key"}'); return; }
  if (u.pathname === '/symbols') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ symbols: [{ id: 1, name: 'XAUUSD', description: 'Gold', enabled: true }] })); }
  else if (u.pathname === '/candles') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ candles: [{ time: 1000, open: 1, high: 2, low: 0.5, close: 1.5, volume: 3, closed: true }] })); }
  else if (u.pathname === '/stream') { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write(`data: ${JSON.stringify({ t: 5, bid: 9.5, ask: 9.7 })}\n\n`); }
  else { res.writeHead(404); res.end(); }
});
await new Promise<void>((r) => bridge.listen(0, r));
const bridgePort = (bridge.address() as any).port;

Object.assign(process.env, {
  CTRADER_WS_URL: `ws://127.0.0.1:${wsPort}`, CTRADER_CLIENT_ID: 'cid', CTRADER_CLIENT_SECRET: 'sec',
  PEPPERSTONE_ACCESS_TOKEN: 'tok', ICMARKETS_ACCESS_TOKEN: 'wrong', FXCM_BRIDGE_URL: `http://127.0.0.1:${bridgePort}`, FXCM_BRIDGE_KEY: 'k',
});
resetBrokersForTests();
const app = express();
mountBrokers(app);
const srv = await new Promise<http.Server>((r) => { const s = app.listen(0, () => r(s)); });
const base = `http://127.0.0.1:${(srv.address() as any).port}`;
const j = async (p: string) => { const r = await fetch(base + p); return { status: r.status, body: await r.json().catch(() => ({})) as any }; };

let r = await j('/api/broker/status');
ok('status lists the three brokers as configured', r.body.pepperstone.configured && r.body.icmarkets.configured && r.body.fxcm.configured, JSON.stringify(r.body));

r = await j('/api/broker/pepperstone/symbols');
ok('Pepperstone account found from the token by broker name (222), app + account auth done', r.status === 200 && seen.includes(2149) && seen.includes(2102) && accountAuthed, JSON.stringify(r.body));
ok('symbols: disabled ones dropped, ids read from strings', r.body.symbols.length === 2 && r.body.symbols[0].id === 41 && r.body.symbols[0].description === 'Gold vs US Dollar');

r = await j('/api/broker/pepperstone/candles?symbol=XAUUSD&tf=15m&limit=10');
ok('candles: 10 returned, newest last, prices rounded to symbol digits', r.status === 200 && r.body.candles.length === 10 && r.body.candles[9].time > r.body.candles[0].time && r.body.candles[0].low === 2300.01 && r.body.candles[0].open === 2300.02 && r.body.candles[0].high === 2300.03, JSON.stringify(r.body.candles?.[0]));
r = await j('/api/broker/pepperstone/candles?symbol=XAUUSD&tf=2h&limit=5');
ok('2h candles are grouped from 1h', r.status === 200 && r.body.candles.length === 5 && r.body.candles.every((b: any) => b.time % (2 * H) === 0), JSON.stringify(r.body.candles?.map((b: any) => b.time / H)));
r = await j('/api/broker/pepperstone/candles?symbol=XAUUSD&tf=1s');
ok('1s candles refused with a clear message', r.status === 502 && /cannot give 1s/.test(r.body.error), JSON.stringify(r.body));
r = await j('/api/broker/pepperstone/candles?symbol=NOPE&tf=15m');
ok('unknown symbol is a clear error', r.status === 502 && /no symbol named NOPE/.test(r.body.error), JSON.stringify(r.body));
r = await j('/api/broker/pepperstone/candles?symbol=%3Cscript%3E&tf=15m');
ok('bad symbol text rejected', r.status === 400);

r = await j('/api/broker/icmarkets/symbols');
ok('wrong token gives the broker error text', r.status === 502 && /bad token/.test(r.body.error), JSON.stringify(r.body));
r = await j('/api/broker/nobroker/symbols');
ok('unknown broker 404', r.status === 404);

// live stream
const ctrl = new AbortController();
const sres = await fetch(`${base}/api/broker/pepperstone/stream?symbol=XAUUSD`, { signal: ctrl.signal });
const reader = sres.body!.getReader(); const dec = new TextDecoder(); let txt = '';
const t0 = Date.now();
while (Date.now() - t0 < 3000 && (txt.match(/data:/g) || []).length < 3) { const { value } = await reader.read(); txt += dec.decode(value); }
const ticks = txt.split('\n').filter((l) => l.startsWith('data:')).map((l) => JSON.parse(l.slice(5)));
ok('stream sends ticks with bid and ask filled in', ticks.length >= 2 && ticks[0].bid === 2300.55 && ticks[0].ask === 2300.95 && ticks[1].bid === 2301 && ticks[1].ask === 2300.95, JSON.stringify(ticks));
ctrl.abort();
await wait(300);
ok('leaving the stream unsubscribes the symbol', seen.includes(2129));

// FXCM through the bridge
r = await j('/api/broker/fxcm/symbols');
ok('FXCM symbols come through the bridge', r.status === 200 && r.body.symbols[0].name === 'XAUUSD', JSON.stringify(r.body));
r = await j('/api/broker/fxcm/candles?symbol=XAUUSD&tf=1h');
ok('FXCM candles come through the bridge', r.status === 200 && r.body.candles[0].close === 1.5);
const c4 = new AbortController();
const f = await fetch(`${base}/api/broker/fxcm/stream?symbol=XAUUSD`, { signal: c4.signal });
const fr = f.body!.getReader(); let ft = ''; const t1 = Date.now();
while (Date.now() - t1 < 3000 && !/data:/.test(ft)) { const { value } = await fr.read(); ft += dec.decode(value); }
ok('FXCM stream relays the bridge ticks', /"bid":9.5/.test(ft), ft);
c4.abort();

// not configured
for (const k of ['FXCM_BRIDGE_URL', 'ICMARKETS_ACCESS_TOKEN']) delete process.env[k];
resetBrokersForTests();
r = await j('/api/broker/fxcm/symbols');
ok('FXCM without a bridge says what is missing', r.status === 503 && /FXCM_BRIDGE_URL/.test(r.body.error), JSON.stringify(r.body));
r = await j('/api/broker/status');
ok('status shows missing items', r.body.icmarkets.configured === false && r.body.icmarkets.missing.includes('ICMARKETS_ACCESS_TOKEN'));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
