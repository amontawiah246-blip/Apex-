// MT5-style tester engine + TradingView compatibility (v4 upgrade, plot offset, bar colours). Pure Node.
import { readFileSync } from 'fs';
import { runPine } from '../src/engine/pineRun';
import { upgradePineToV5, isLegacyPine } from '../src/engine/pineV4';
import { buildMt5Report, rangeValues, combinations, equityPerBar } from '../src/engine/mt5Report';
import { downloadHistory, runStrategyTest, runOptimization, describeTesterRun, isStrategyCode, bakeInputs } from '../src/engine/testerRun';
let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = '') => { if (c) { pass++; console.log('PASS', n); } else { fail++; console.log('FAIL', n, x); } };

let seed = 7; const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296 - 0.5);
const bars: any[] = []; let p = 100;
for (let i = 0; i < 1200; i++) { const o = p, c = o + Math.sin(i / 9) * 1.2 + Math.cos(i / 3) + rnd() * 5; bars.push({ time: 1700000000000 + i * 3600000, open: o, high: Math.max(o, c) + 1, low: Math.min(o, c) - 1, close: c, volume: 100 + i, closed: true }); p = c; }
const real = console.log;
const dir = process.argv[2] || '';

// ---------- Pine v4 upgrade
const v4 = `//@version=4
study(title="RSI v4", shorttitle="RSI", resolution="")
len = input(14, minval=1, title="Length")
src = input(close, "Source", type = input.source)
up = rma(max(change(src), 0), len)
down = rma(-min(change(src), 0), len)
rsi = down == 0 ? 100 : up == 0 ? 0 : 100 - (100 / (1 + up / down))
plot(rsi, "RSI", color=#8E1599)
band1 = hline(70, "Upper", color=#C0C0C0)
band0 = hline(30, "Lower", color=#C0C0C0)
fill(band1, band0, color=purple, transp=90, title="Background")
// ema(close, 5) in a comment must stay
x = iff(rsi > 50, 1, 0)
`;
const up = upgradePineToV5(v4);
ok('v4 detected', isLegacyPine(v4) && !isLegacyPine('//@version=5\nindicator("x")'));
ok('v4 -> v5 header, study, ta., math.', /@version=5/.test(up) && /indicator\(title/.test(up) && /ta\.rma\(math\.max\(ta\.change\(src\)/.test(up) && /timeframe=""/.test(up), up);
ok('v4 transp -> color.new, colour constant', /color=color\.new\(color\.purple, 90\)/.test(up), up.split('\n').find((l) => l.includes('fill')));
ok('v4 iff -> ternary, comments untouched', /x = \(\(rsi > 50\) \? \(1\) : \(0\)\)/.test(up) && up.includes('// ema(close, 5) in a comment must stay'), up);
ok('v4 line count preserved', up.split('\n').length === v4.split('\n').length);
const r4 = await runPine('v4', 'v4', v4, bars, { timeframe: '60', symbol: 'T' });
ok('v4 RSI runs and draws', !r4.error && r4.plots.length === 1 && r4.plots[0].values.filter((v) => v != null).length > 1000, r4.error);
const r4s = await runPine('v4s', 'v4s', `//@version=4
strategy("EMA Cross v4", overlay=true, initial_capital=10000, default_qty_type=strategy.percent_of_equity, default_qty_value=50)
f = ema(close, 9)
s = ema(close, 21)
plot(f, color=color.blue)
longCond = crossover(f, s)
shortCond = crossunder(f, s)
strategy.entry("L", true, when=longCond)
strategy.entry("S", false, when=shortCond)
`, bars, { timeframe: '60', symbol: 'T' });
ok('v4 strategy runs, long and short', !r4s.error && !!r4s.strategy && r4s.strategy.totalTrades > 10 && r4s.strategy.trades.some((t) => t.side === 'short') && r4s.strategy.trades.some((t) => t.side === 'long'), r4s.error);

// ---------- real-style corpus files (optional path)
if (dir) {
  const { readdirSync } = await import('fs');
  let bad = 0; const names: string[] = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.pine'))) {
    console.log = () => {};
    const r = await runPine('c', f, readFileSync(dir + '/' + f, 'utf8'), bars, { timeframe: '60', symbol: 'T' });
    console.log = real;
    if (r.error) { bad++; names.push(f + ': ' + r.error.slice(0, 80)); }
  }
  ok(`TradingView-style corpus: all scripts compile (${bad} failed)`, bad === 0, names.join('\n'));
}

// ---------- plot offset + per-bar colours + barcolor
const off = await runPine('o', 'o', `//@version=5\nindicator("o", overlay=true)\nplot(close, "shift", offset=3)\nplot(close - open, "h", style=plot.style_columns, color=close>open ? color.green : color.red)\nbarcolor(close > open ? color.lime : na)`, bars, { timeframe: '60', symbol: 'T' });
const shift = off.plots.find((x) => x.name === 'shift')!, hist = off.plots.find((x) => x.name === 'h')!;
ok('plot offset moves the line 3 bars right', !off.error && shift.values[3] === bars[0].close && shift.values[0] === null && shift.values[10] === bars[7].close, off.error);
ok('per-bar colours kept for histogram', !!hist.colors && new Set(hist.colors.filter(Boolean)).size === 2, JSON.stringify(hist.colors?.slice(0, 4)));
ok('barcolor() reaches the candles', !!off.barColors && off.barColors.filter(Boolean).length > 100, String(off.barColors?.length));

// ---------- MT5 report maths
const S = { initialCapital: 10000, orderSizeType: 'percent_equity', orderSizeValue: 50, leverage: 1, commissionType: 'percent', commissionValue: 0.05, slippageTicks: 0, limitFillMode: 'touch', decideOnBarClose: true } as const;
const code = `//@version=6\nstrategy("EMA x", overlay=true)\nfastL = input.int(9, "Fast")\nslowL = input.int(21, "Slow")\nf = ta.ema(close, fastL)\ns = ta.ema(close, slowL)\nif ta.crossover(f, s)\n    strategy.entry("Long", strategy.long)\nif ta.crossunder(f, s)\n    strategy.entry("Short", strategy.short)\n`;
const out = await runStrategyTest({ scriptId: 's', scriptName: 'EMA x', code, bars, symbol: 'T', timeframe: '1h', settings: S as any });
const rep = out.report!;
ok('tester run produces a report', !out.result.error && !!rep && rep.totalTrades > 10, out.result.error);
const lastC = rep.curve[rep.curve.length - 1];
const openFloat = rep.deals.filter((d) => d.open).reduce((a, d) => a + d.profit, 0);
ok('balance = deposit + net profit', Math.abs(lastC.balance - (rep.deposit + rep.netProfit)) < 1e-6, `${lastC.balance} vs ${rep.deposit + rep.netProfit}`);
ok('final equity = balance + floating open profit', Math.abs(lastC.equity - (lastC.balance + openFloat)) < 1e-6, `${lastC.equity} ${lastC.balance} ${openFloat}`);
ok('one curve point per candle', rep.curve.length === bars.length);
ok('profit factor = gross profit / gross loss', Math.abs(rep.profitFactor - rep.grossProfit / -rep.grossLoss) < 1e-9);
ok('long + short = total, wins + losses = total', rep.longTrades + rep.shortTrades === rep.totalTrades && rep.profitTrades + rep.lossTrades === rep.totalTrades);
ok('equity drawdown is at least balance drawdown', rep.equityDD.maximal >= rep.balanceDD.maximal - 1e-9, `${rep.equityDD.maximal} ${rep.balanceDD.maximal}`);
ok('relative DD % >= maximal DD % check', rep.equityDD.relativePct >= rep.equityDD.maximalPct - 1e-9);
ok('max consecutive losses consistent', rep.maxConsecLosses >= 1 && rep.maxConsecLossesMoney < 0 && rep.maxConsecProfitCount >= 1);
ok('deal list balance ends at final balance', Math.abs(rep.deals.filter((d) => !d.open).slice(-1)[0].balance - (rep.deposit + rep.netProfit)) < 1e-6);
ok('commission was charged', rep.commissions > 0);
ok('describeTesterRun mentions numbers', /Net profit/.test(describeTesterRun('EMA x', rep, { symbol: 'T', timeframe: '1h' })));
ok('isStrategyCode', isStrategyCode(code) && !isStrategyCode('//@version=5\nindicator("a")\nstrategy.entry("a", strategy.long)'));
// hand-made equity example
const hb = [{ time: 1, close: 100 }, { time: 2, close: 110 }, { time: 3, close: 90 }, { time: 4, close: 100 }] as any;
const hc = equityPerBar(hb, [{ side: 'long', qty: 1, entryTime: 1, entryPrice: 100, exitTime: 4, exitPrice: 100, pnl: 0 } as any], [], 1000);
ok('floating equity follows the close (hand example)', hc.map((c) => c.equity).join() === '1000,1010,990,1000' && hc.every((c) => c.balance === 1000) || hc.map((c) => c.equity).join() === '1000,1010,990,1000', hc.map((c) => c.equity).join());

// ---------- optimisation
ok('rangeValues', rangeValues(5, 15, 5).join() === '5,10,15' && rangeValues(1, 0, 1).length === 1 && rangeValues(1, 1000, 1).length === 40);
ok('combinations cartesian + cap', combinations([{ key: 'a', values: [1, 2] }, { key: 'b', values: [3, 4, 5] }]).length === 6 && combinations([{ key: 'a', values: rangeValues(1, 40, 1) }, { key: 'b', values: rangeValues(1, 40, 1) }]).length === 200);
const seen: number[] = [];
const passes = await runOptimization({ scriptId: 's', scriptName: 'x', code, bars, symbol: 'T', timeframe: '1h', settings: S as any }, combinations([{ key: 'fastL', values: [5, 9, 13] }, { key: 'slowL', values: [21, 34] }]), 'netProfit', { onPass: (_p, d) => seen.push(d) });
ok('6 passes ran, sorted best first', passes.length === 6 && passes.every((x, i) => i === 0 || passes[i - 1].score >= x.score) && seen.length === 6, JSON.stringify(passes.map((x) => x.score)));
ok('inputs actually change the result', new Set(passes.map((x) => x.netProfit.toFixed(4))).size > 1);
let cancelled = 0;
const part = await runOptimization({ scriptId: 's', scriptName: 'x', code, bars, symbol: 'T', timeframe: '1h', settings: S as any }, combinations([{ key: 'fastL', values: [5, 9, 13, 15] }]), 'profitFactor', { isCancelled: () => cancelled++ >= 2 });
ok('optimisation can be stopped', part.length === 2, String(part.length));

// ---------- history paging
const all: any[] = []; for (let i = 0; i < 3500; i++) all.push({ time: 1_000_000 + i * 60000, open: 1, high: 1, low: 1, close: 1, volume: 1 });
const fetchPage = async (end: number | undefined, limit: number) => all.filter((b) => end === undefined || b.time <= end).slice(-limit);
let prog = 0;
const got = await downloadHistory(fetchPage, all[500].time, all[3499].time, { onProgress: () => prog++ });
ok('history paged back to the start date', got.length === 3000 && got[0].time === all[500].time && got[got.length - 1].time === all[3499].time && prog >= 3, `${got.length} ${prog}`);
const capped = await downloadHistory(fetchPage, 0, all[3499].time, { maxBars: 1500 });
ok('history respects the cap (newest kept)', capped.length === 1500 && capped[capped.length - 1].time === all[3499].time, String(capped.length));
const short = await downloadHistory(fetchPage, 0, all[3499].time);
ok('stops when market history ends', short.length === 3500);

const bk = bakeInputs(code, { fastL: 5, slowL: 34, nope: 1 });
ok('bakeInputs writes tested values as defaults', /fastL = input\.int\(5, "Fast"\)/.test(bk.code) && /slowL = input\.int\(34, "Slow"\)/.test(bk.code) && bk.missing.join() === 'nope', bk.code);
const bkr = await runStrategyTest({ scriptId: 's', scriptName: 'x', code: bk.code, bars, symbol: 'T', timeframe: '1h', settings: S as any });
const viaInputs = passes.find((x) => x.params.fastL === 5 && x.params.slowL === 34);
const direct = await runStrategyTest({ scriptId: 's', scriptName: 'x', code, bars, symbol: 'T', timeframe: '1h', settings: S as any, inputs: { fastL: 5, slowL: 34 } });
ok('baked script gives the same result as the tested inputs', Math.abs(bkr.report!.netProfit - direct.report!.netProfit) < 1e-6, `${bkr.report!.netProfit} ${direct.report!.netProfit} ${viaInputs?.netProfit}`);
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
