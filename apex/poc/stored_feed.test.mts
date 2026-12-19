// Strategy Tester data: store-only candles, any timeframe, any market, real request.security().
import 'fake-indexeddb/auto';
import { saveSeries, listStoredMarkets, readStoredBars } from '../src/services/historyStore';
import { prepareTest, matchMarket, NoDataError } from '../src/engine/storedFeed';
import { runStrategyTest } from '../src/engine/testerRun';
import { parseTf, tfById, bucketStart, MT5_TFS } from '../src/utils/timeframes';
import { ROW } from '../src/utils/historyCsv';

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = '') => { if (c) { pass++; console.log('PASS', n); } else { fail++; console.log('FAIL', n, x); } };

const MIN = 60_000, DAY = 86_400_000;
const T0 = Date.UTC(2024, 0, 1); // a Monday
// 1-minute candles for ~120 days, Mon-Fri only (like forex), a smooth wave so every timeframe has structure.
function make(seed: number, base: number, days: number) {
  const rows: number[] = []; let p = base;
  for (let d = 0; d < days; d++) {
    const dow = new Date(T0 + d * DAY).getUTCDay();
    if (dow === 0 || dow === 6) continue;
    for (let m = 0; m < 1440; m++) {
      const t = T0 + d * DAY + m * MIN;
      const i = d * 1440 + m;
      const o = p, c = base + Math.sin((i + seed) / 900) * base * 0.02 + Math.sin((i + seed) / 77) * base * 0.002;
      rows.push(t, o, Math.max(o, c) + base * 0.0003, Math.min(o, c) - base * 0.0003, c, 10); p = c;
    }
  }
  return new Float64Array(rows);
}
const gold = make(0, 2000, 120), eur = make(500, 1.1, 120);
await saveSeries({ provider: 'deriv', symbol: 'frxXAUUSD', tfMs: MIN, data: gold, kind: 'import', label: 'test' });
await saveSeries({ provider: 'deriv', symbol: 'frxEURUSD', tfMs: 60 * MIN, data: (await (async () => {
  // EURUSD stored as 1h only
  const { aggregate } = await import('../src/utils/historyCsv'); return aggregate(eur, MIN, 60 * MIN);
})()), kind: 'import', label: 'test' });

const markets = await listStoredMarkets();
ok('two stored markets listed', markets.length === 2 && markets.map((m) => m.symbol).sort().join() === 'frxEURUSD,frxXAUUSD', JSON.stringify(markets.map((m) => m.symbol)));
ok('base candle recorded', markets.find((m) => m.symbol === 'frxXAUUSD')!.baseTfMs === MIN && markets.find((m) => m.symbol === 'frxEURUSD')!.baseTfMs === 60 * MIN);

// ---- timeframes
ok('parseTf handles Pine and app spellings', parseTf('240')?.id === '4h' && parseTf('60')?.id === '1h' && parseTf('D')?.id === '1D' && parseTf('1D')?.id === '1D' && parseTf('W')?.id === '1W' && parseTf('M')?.id === '1M' && parseTf('15m')?.id === '15m' && parseTf('1h')?.id === '1h' && parseTf('3')?.id === '3m');
ok('MT5 list has all 21', MT5_TFS.length === 21);
ok('week starts on Monday', new Date(bucketStart(T0 + 3 * DAY + 5 * 3600_000, tfById('1W')!)).getUTCDay() === 1);

// ---- every timeframe builds from the 1-minute store
const from = T0, to = T0 + 100 * DAY - 1;
let allOk = true; const bad: string[] = [];
for (const spec of MT5_TFS) {
  const r = await readStoredBars('deriv', 'frxXAUUSD', spec, from, to);
  if (r.bars.length === 0) { allOk = false; bad.push(spec.id + ':empty'); continue; }
  // candle integrity: sorted, high>=low, aligned to its bucket
  for (let i = 0; i < r.bars.length; i++) {
    const b = r.bars[i];
    if (b.high < Math.max(b.open, b.close) - 1e-9 || b.low > Math.min(b.open, b.close) + 1e-9 || bucketStart(b.time, spec) !== b.time || (i && b.time <= r.bars[i - 1].time)) { allOk = false; bad.push(spec.id + ':bad@' + i); break; }
  }
}
ok('all 21 MT5 timeframes build from 1m data', allOk, bad.join(' '));
const h1 = await readStoredBars('deriv', 'frxXAUUSD', tfById('1h')!, from, to);
const d1 = await readStoredBars('deriv', 'frxXAUUSD', tfById('1D')!, from, to);
const w1 = await readStoredBars('deriv', 'frxXAUUSD', tfById('1W')!, from, to);
const mn = await readStoredBars('deriv', 'frxXAUUSD', tfById('1M')!, from, to);
ok('1h count (5d weeks * 24h)', h1.bars.length > 1000 && h1.bars.length % 24 === 0, String(h1.bars.length));
ok('daily close = last 1m close of the day', Math.abs(d1.bars[3].close - gold[(3 * 1440 + 1439) * ROW + 4]) < 1e-9);
ok('weekly high = max of its 5 days', Math.abs(w1.bars[1].high - Math.max(...d1.bars.filter((b) => b.time >= w1.bars[1].time && b.time < w1.bars[1].time + 7 * DAY).map((b) => b.high))) < 1e-9);
ok('months are calendar months', new Date(mn.bars[1].time).getUTCDate() === 1 && new Date(mn.bars[1].time).getUTCMonth() === 1);
const h1eur = await readStoredBars('deriv', 'frxEURUSD', tfById('1m')!, from, to);
ok('cannot build smaller candles than stored (EURUSD 1m from 1h)', h1eur.bars.length === 0);
const h4eur = await readStoredBars('deriv', 'frxEURUSD', tfById('4h')!, from, to);
ok('EURUSD 4h built from stored 1h (72 weekdays x 6)', h4eur.bars.length === 72 * 6, String(h4eur.bars.length));

// ---- symbol matching like a Pine script writes it
ok('matchMarket: OANDA:XAUUSD / XAUUSD / frxXAUUSD', ['OANDA:XAUUSD', 'XAUUSD', 'frxXAUUSD'].every((t) => matchMarket(t, markets)?.symbol === 'frxXAUUSD'));
ok('matchMarket: unknown returns null', matchMarket('GBPJPY', markets) === null);

// ---- prepareTest uses stored data only
const prep = await prepareTest({ provider: 'deriv', symbol: 'frxXAUUSD', tf: '1h', period: { kind: 'all' } });
ok('prepareTest reads the stored 1h series', prep.bars.length === h1.bars.length || prep.bars.length > 2000, String(prep.bars.length));
const last3m = await prepareTest({ provider: 'deriv', symbol: 'frxXAUUSD', tf: '1h', period: { kind: 'last', months: 1 } });
ok('last 1 month is shorter and ends at the stored end', last3m.bars.length < prep.bars.length && last3m.to === prep.to);
const custom = await prepareTest({ provider: 'deriv', symbol: 'frxXAUUSD', tf: '15m', period: { kind: 'custom', from: '2024-02-01', to: '2024-02-29' } });
ok('custom dates respected', custom.bars[0].time >= Date.UTC(2024, 1, 1) && custom.bars[custom.bars.length - 1].time <= Date.UTC(2024, 2, 1));
let err: unknown = null; try { await prepareTest({ provider: 'deriv', symbol: 'frxGBPJPY', tf: '1h', period: { kind: 'all' } }); } catch (e) { err = e; }
ok('missing market -> NoDataError that points to downloading, never the chart', err instanceof NoDataError && /Historical Data/.test((err as Error).message), String(err));
err = null; try { await prepareTest({ provider: 'deriv', symbol: 'frxEURUSD', tf: '5m', period: { kind: 'all' } }); } catch (e) { err = e; }
ok('timeframe finer than stored -> clear error', err instanceof NoDataError && /cannot be built/.test((err as Error).message), String(err));
err = null; try { await prepareTest({ provider: 'deriv', symbol: 'frxXAUUSD', tf: '1h', period: { kind: 'custom', from: '2019-01-01', to: '2019-06-01' } }); } catch (e) { err = e; }
ok('dates outside stored data -> clear error', err instanceof NoDataError && /outside the stored/.test((err as Error).message), String(err));

// ---- real multi-timeframe strategy: daily trend filter + EURUSD filter, tested on gold 1h
const settings = { initialCapital: 10000, orderSizeType: 'percent_equity', orderSizeValue: 50, leverage: 1, commissionType: 'percent', commissionValue: 0, slippageTicks: 0, limitFillMode: 'touch', decideOnBarClose: true } as const;
const mtf = `//@version=6
strategy("MTF test", overlay=true)
dClose = request.security(syminfo.tickerid, "D", close)
dSma   = request.security(syminfo.tickerid, "D", ta.sma(close, 5))
h4Rsi  = request.security(syminfo.tickerid, "240", ta.rsi(close, 14))
eur    = request.security("EURUSD", "60", close)
plot(dClose, "dClose")
plot(h4Rsi, "h4Rsi")
plot(eur, "eur")
longOk = dClose > dSma and h4Rsi > 50
if longOk and strategy.position_size == 0
    strategy.entry("L", strategy.long)
if not longOk
    strategy.close("L")
`;
const t0 = Date.now();
const out = await runStrategyTest({ scriptId: 'm', scriptName: 'MTF', code: mtf, bars: prep.bars, symbol: 'XAUUSD', timeframe: prep.spec.pine, settings, feed: prep.feed });
ok('MTF strategy runs on stored data', !out.result.error && !!out.report, out.result.error);
console.log('   trades', out.report?.totalTrades, 'ms', Date.now() - t0, 'feeds used:', [...prep.feed.used].join(', '));
ok('script pulled other timeframes and another market from the store', prep.feed.used.has('frxXAUUSD 1D') && prep.feed.used.has('frxXAUUSD 4h') && prep.feed.used.has('frxEURUSD 1h'), [...prep.feed.used].join());
const plots = Object.fromEntries(out.result.plots.map((p) => [p.name, p.values]));
// no lookahead: at an hourly bar, the daily close seen must be the PREVIOUS day's close (the current day is not finished)
const idx = prep.bars.findIndex((b) => b.time === T0 + 10 * DAY + 5 * 3600_000); // Wed 05:00
const dailyBefore = d1.bars.find((b) => b.time === T0 + 9 * DAY)!; // Tue
ok('higher-timeframe value has no lookahead (previous completed day)', idx > 0 && Math.abs((plots.dClose as number[])[idx] - dailyBefore.close) < 1e-6, `got ${(plots.dClose as number[])[idx]} want ${dailyBefore.close}`);
// the other market value is the real stored EURUSD, not the gold series
const eurAt = h1eur.bars.length; void eurAt;
const eurH1 = await readStoredBars('deriv', 'frxEURUSD', tfById('1h')!, from, to);
const e = (plots.eur as number[])[idx], realEur = eurH1.bars.filter((b) => b.time < prep.bars[idx].time).pop()!.close;
ok('other-market candles are the stored EURUSD (value ~1.1, not gold ~2000)', e > 0.5 && e < 2 && Math.abs(e - realEur) < 0.02, `${e} vs ${realEur}`);

// ---- missing market inside the script -> the run fails loudly (no silent chart/approximation fallback)
const bad2 = await runStrategyTest({ scriptId: 'x', scriptName: 'x', code: mtf.replace('EURUSD', 'GBPJPY'), bars: prep.bars, symbol: 'XAUUSD', timeframe: prep.spec.pine, settings, feed: prep.feed });
ok('script asking for a market that is not downloaded fails with a download hint', !!bad2.result.error && /GBPJPY/.test(bad2.result.error) && /Historical Data/.test(bad2.result.error), bad2.result.error);
const bad3 = await runStrategyTest({ scriptId: 'y', scriptName: 'y', code: mtf.replace('"EURUSD", "60"', '"EURUSD", "5"'), bars: prep.bars, symbol: 'XAUUSD', timeframe: prep.spec.pine, settings, feed: prep.feed });
ok('script asking for candles finer than stored fails clearly', !!bad3.result.error && /only.*candles and bigger/.test(bad3.result.error), bad3.result.error);

// ---- the same script works on every timeframe of the stored market
const failedTfs: string[] = [];
for (const id of ['5m', '15m', '1h', '4h', '1D']) {
  const p2 = await prepareTest({ provider: 'deriv', symbol: 'frxXAUUSD', tf: id, period: { kind: 'last', months: 2 } });
  const o2 = await runStrategyTest({ scriptId: 'z' + id, scriptName: 'z', code: mtf, bars: p2.bars, symbol: 'XAUUSD', timeframe: p2.spec.pine, settings, feed: p2.feed });
  if (o2.result.error || !o2.report) failedTfs.push(`${id}: ${o2.result.error}`);
}
ok('MTF strategy runs on 5m, 15m, 1h, 4h and 1D charts', failedTfs.length === 0, failedTfs.join(' | '));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
