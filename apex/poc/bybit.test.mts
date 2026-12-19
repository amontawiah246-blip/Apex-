import assert from 'node:assert/strict';
import { parseBybitSymbol, resolveBybitBaseTf, fetchBybitKlines, fetchBybitSymbols, fetchBybitTradFiSymbols } from '../src/services/bybitApi.ts';

// symbol -> Bybit market
assert.deepEqual(parseBybitSymbol('BTCUSDT'), { category: 'spot', api: 'BTCUSDT' });
assert.deepEqual(parseBybitSymbol('BTCUSDT.P'), { category: 'linear', api: 'BTCUSDT' });
assert.deepEqual(parseBybitSymbol('BTCUSD.I'), { category: 'inverse', api: 'BTCUSD' });
assert.deepEqual(parseBybitSymbol('BTC-26DEC26'), { category: 'linear', api: 'BTC-26DEC26' });
assert.deepEqual(parseBybitSymbol('XAUTPERP'), { category: 'linear', api: 'XAUTPERP' });
// timeframes
assert.equal(resolveBybitBaseTf('1h').interval, '60');
assert.equal(resolveBybitBaseTf('1d').interval, 'D');
assert.equal(resolveBybitBaseTf('1M').interval, 'M');
const t45 = resolveBybitBaseTf('45m'); assert.equal(t45.interval, '15'); assert.equal(t45.factor, 3);
const t8h = resolveBybitBaseTf('8h'); assert.equal(t8h.interval, '60'); assert.equal(t8h.factor, 8);
assert.equal(resolveBybitBaseTf('1s').interval, '1');

const calls: string[] = [];
const ins = (rows: any[], cursor = '') => ({ ok: true, json: async () => ({ retCode: 0, result: { list: rows, nextPageCursor: cursor } }) });
(globalThis as any).fetch = async (u: string) => {
  calls.push(u);
  const q = new URL(u, 'https://x').searchParams;
  if (u.includes('/v5/market/kline')) {
    const end = Number(q.get('end') || 3_600_000 * 10);
    const rows = [[String(end - 1000), '2', '3', '1', '2.5', '10', '0'], [String(end - 1000 - 3_600_000), '1', '2', '0.5', '1.5', '5', '0']]; // newest first
    return { ok: true, json: async () => ({ retCode: 0, result: { list: rows } }) };
  }
  if (u.includes('/instruments-info')) {
    const cat = q.get('category'), st = q.get('symbolType'), status = q.get('status'), base = q.get('baseCoin'), sym = q.get('symbol');
    if (cat === 'linear' && st === 'stock' && status === 'PreLaunch') return ins([{ symbol: 'OPENAIUSDT', baseCoin: 'OPENAI', quoteCoin: 'USDT', status: 'PreLaunch', contractType: 'LinearPerpetual', priceFilter: { tickSize: '0.01' } }]);
    if (cat === 'linear' && st === 'stock') return ins([{ symbol: 'TSLAUSDT', baseCoin: 'TSLA', quoteCoin: 'USDT', status: 'Trading', contractType: 'LinearPerpetual', fullName: 'Tesla', priceFilter: { tickSize: '0.01' } }]);
    if (cat === 'linear' && st === 'ETF') return ins([{ symbol: 'QQQUSDT', baseCoin: 'QQQ', quoteCoin: 'USDT', status: 'Trading', contractType: 'LinearPerpetual', priceFilter: { tickSize: '0.01' } }]);
    if (cat === 'linear' && st === 'commodity') return ins([{ symbol: 'XAUUSDT', baseCoin: 'XAU', quoteCoin: 'USDT', status: 'Trading', contractType: 'LinearPerpetual', priceFilter: { tickSize: '0.01' } }]);
    if (cat === 'linear' && st === 'forex') return ins([{ symbol: 'EURUSDUSDT', baseCoin: 'EURUSD', quoteCoin: 'USDT', status: 'Trading', contractType: 'LinearPerpetual', priceFilter: { tickSize: '0.00001' } }]);
    if (cat === 'spot' && st === 'xstocks') return ins([{ symbol: 'TSLAXUSDT', baseCoin: 'TSLAX', quoteCoin: 'USDT', status: 'Trading', priceFilter: { tickSize: '0.01' } }]);
    if (cat === 'linear' && base === 'XAUT') return ins([{ symbol: 'XAUTUSDT', baseCoin: 'XAUT', quoteCoin: 'USDT', status: 'Trading', contractType: 'LinearPerpetual', priceFilter: { tickSize: '0.1' } }, { symbol: 'XAUTPERP', baseCoin: 'XAUT', quoteCoin: 'USDC', status: 'Trading', contractType: 'LinearPerpetual', priceFilter: { tickSize: '0.1' } }]);
    if (cat === 'linear' && base === 'PAXG') return ins([{ symbol: 'PAXGUSDT', baseCoin: 'PAXG', quoteCoin: 'USDT', status: 'Trading', contractType: 'LinearPerpetual', priceFilter: { tickSize: '0.1' } }]);
    if (cat === 'spot' && sym === 'XAUTUSDT') return ins([{ symbol: 'XAUTUSDT', baseCoin: 'XAUT', quoteCoin: 'USDT', status: 'Trading', priceFilter: { tickSize: '0.1' } }]);
    if (cat === 'spot') return ins([{ symbol: 'BTCUSDT', baseCoin: 'BTC', quoteCoin: 'USDT', status: 'Trading', priceFilter: { tickSize: '0.01' } }, { symbol: 'TSLAXUSDT', baseCoin: 'TSLAX', quoteCoin: 'USDT', status: 'Trading', priceFilter: { tickSize: '0.01' } }]);
    if (cat === 'linear') return ins([{ symbol: 'BTCUSDT', baseCoin: 'BTC', quoteCoin: 'USDT', status: 'Trading', contractType: 'LinearPerpetual', priceFilter: { tickSize: '0.1' } }, { symbol: 'TSLAUSDT', baseCoin: 'TSLA', quoteCoin: 'USDT', status: 'Trading', contractType: 'LinearPerpetual', priceFilter: { tickSize: '0.01' } }, { symbol: 'BTC-26DEC26', baseCoin: 'BTC', quoteCoin: 'USDT', status: 'Trading', contractType: 'LinearFutures', priceFilter: { tickSize: '0.5' } }]);
    if (cat === 'inverse') return ins([{ symbol: 'BTCUSD', baseCoin: 'BTC', quoteCoin: 'USD', status: 'Trading', contractType: 'InversePerpetual', priceFilter: { tickSize: '0.5' } }]);
  }
  return { ok: false, status: 404, json: async () => ({}) };
};

const tf = await fetchBybitTradFiSymbols();
const names = tf.map((s) => s.symbol).sort();
assert.deepEqual(names, ['EURUSDUSDT.P', 'OPENAIUSDT.P', 'PAXGUSDT.P', 'QQQUSDT.P', 'TSLAUSDT.P', 'TSLAXUSDT', 'XAUTPERP.P', 'XAUTUSDT', 'XAUTUSDT.P', 'XAUUSDT.P'].sort());
const g = (s: string) => tf.find((x) => x.symbol === s)!;
assert.equal(g('EURUSDUSDT.P').category, 'forex'); assert.equal(g('EURUSDUSDT.P').submarketDisplay, 'Forex'); assert.equal(g('EURUSDUSDT.P').precision, 5);
assert.equal(g('XAUUSDT.P').category, 'commodities');
assert.equal(g('TSLAXUSDT').submarketDisplay, 'xStocks'); assert.equal(parseBybitSymbol('TSLAXUSDT').category, 'spot');
assert.equal(g('OPENAIUSDT.P').submarketDisplay, 'Pre-IPO');
assert.ok(tf.every((s) => s.provider === 'bybittf' && s.marketDisplay === 'Bybit TradFi'));
assert.ok(g('TSLAUSDT.P').aliases!.includes('Tesla'));

const crypto = await fetchBybitSymbols();
const cn = crypto.map((s) => s.symbol).sort();
assert.deepEqual(cn, ['BTC-26DEC26', 'BTCUSD.I', 'BTCUSDT', 'BTCUSDT.P']); // TSLA perps/xstocks stay in TradFi
assert.ok(crypto.every((s) => s.provider === 'bybit' && s.category === 'crypto'));

// candles: native + custom (45m built from 15m), ascending, linear/spot category follows the symbol
const k = await fetchBybitKlines('BTCUSDT.P', '1h', 10);
assert.equal(k.length, 2); assert.ok(k[0].time < k[1].time);
assert.ok(calls.some((c) => c.includes('/v5/market/kline') && c.includes('category=linear') && c.includes('symbol=BTCUSDT') && c.includes('interval=60')));
const k2 = await fetchBybitKlines('BTCUSDT', '1h', 10); assert.ok(calls.some((c) => c.includes('category=spot') && c.includes('interval=60')));
const k3 = await fetchBybitKlines('XAUUSDT.P', '45m', 3); assert.ok(k3.length > 0 && k3.length <= 3);
console.log('bybit: all pass');
