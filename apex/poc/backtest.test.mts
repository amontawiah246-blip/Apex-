// Strategy backtester: test settings -> script, real PineTS run, text for the AI, saved Explore report.
import { runPine } from '../src/engine/pineRun';
import { applyStrategySettings, readDeclaredSettings, describeBacktest, makeReport, extraStats } from '../src/engine/strategyTools';
let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = '') => { if (c) { pass++; console.log('PASS', n); } else { fail++; console.log('FAIL', n, x); } };

const bars: any[] = []; let p = 100;
for (let i = 0; i < 800; i++) { const o = p, c = o + Math.sin(i / 9) * 2 + Math.cos(i / 3); bars.push({ time: 1700000000000 + i * 3600000, open: o, high: Math.max(o, c) + 1, low: Math.min(o, c) - 1, close: c, volume: 100 + i, closed: true }); p = c; }

const settings = { initialCapital: 5000, orderSizeType: 'percent_equity', orderSizeValue: 25, leverage: 1, commissionType: 'percent', commissionValue: 0.1, slippageTicks: 2, limitFillMode: 'touch', decideOnBarClose: true } as const;

// --- applyStrategySettings ---
const base = `//@version=6\nstrategy("EMA cross", overlay=true)\nfast = ta.ema(close, 9)\nslow = ta.ema(close, 21)\nif ta.crossover(fast, slow)\n    strategy.entry("Long", strategy.long)\nif ta.crossunder(fast, slow)\n    strategy.close("Long")\n`;
const flat = (t: string) => t.replace(/\s+/g, ' ');
const a1 = applyStrategySettings(base, settings);
ok('settings written into a bare strategy()', /strategy\("EMA cross", overlay=true, initial_capital=5000/.test(flat(a1)) && a1.includes('default_qty_type=strategy.percent_of_equity') && a1.includes('commission_value=0.1') && a1.includes('slippage=2'), a1.split('\n')[1]);
ok('rest of the script untouched', a1.endsWith(base.split('\n').slice(2).join('\n')) && a1.startsWith('//@version=6\n'));
ok('continuation lines avoid multiples of 4 spaces', a1.split('\n').filter((l) => /^ +\S/.test(l) && !/^(    )+\S/.test(l) === false && l.includes('=') && !l.includes('strategy.entry')).length === 0 && a1.split('\n').filter((l) => /^ {5}\S/.test(l)).length >= 5, a1);
const withOld = `//@version=6\nstrategy("X", overlay=true, initial_capital=100000, commission_value=0.5, pyramiding=2)\nplot(close)\n`;
const a2 = applyStrategySettings(withOld, settings);
ok('existing args replaced, others kept', a2.includes('initial_capital=5000') && !a2.includes('100000') && a2.includes('pyramiding=2') && (a2.match(/commission_value/g) || []).length === 1, a2.split('\n')[1]);
const tricky = `//@version=6\nstrategy("A (b), c=1", overlay=true)\nplot(close)\n`;
ok('commas/parens inside the title are safe', flat(applyStrategySettings(tricky, settings)).startsWith('//@version=6 strategy("A (b), c=1", overlay=true, initial_capital=5000'), applyStrategySettings(tricky, settings));
ok('indicator scripts unchanged', applyStrategySettings('//@version=6\nindicator("i")\nplot(close)\n', settings) === '//@version=6\nindicator("i")\nplot(close)\n');
ok('strategy.entry is not mistaken for the declaration', applyStrategySettings('//@version=6\nindicator("i")\nstrategy.entry("a", strategy.long)\n', settings).includes('strategy.entry("a", strategy.long)\n') && !applyStrategySettings('//@version=6\nindicator("i")\nstrategy.entry("a", strategy.long)\n', settings).includes('initial_capital'));
const rd = readDeclaredSettings(a1);
ok('declared settings read back', rd.initialCapital === 5000 && rd.orderSizeType === 'percent_equity' && rd.orderSizeValue === 25 && rd.commissionType === 'percent' && rd.slippageTicks === 2, JSON.stringify(rd));

// --- real engine run ---
const res = await runPine('s1', 'EMA cross', a1, bars, { timeframe: '60', symbol: 'TEST' });
ok('strategy compiles and runs', !res.error && res.isStrategy && !!res.strategy, res.error);
const m = res.strategy!;
ok('trades were produced', m.totalTrades > 5, String(m.totalTrades));
ok('starting capital 5000 is honoured', Math.abs(m.netProfitPercent - (m.netProfit / 5000) * 100) < 1e-6 && m.equityCurve.length === m.totalTrades);
const free = await runPine('s2', 'EMA cross', applyStrategySettings(base, { ...settings, commissionValue: 0, slippageTicks: 0 }), bars, { timeframe: '60', symbol: 'TEST' });
ok('fees + slippage lower the result', !!free.strategy && free.strategy.netProfit > m.netProfit, `${free.strategy?.netProfit} vs ${m.netProfit}`);
console.log('   net %', m.netProfitPercent.toFixed(2), 'trades', m.totalTrades, 'win', m.winRate.toFixed(1), 'pf', m.profitFactor.toFixed(2), 'comm', m.commissionsPaid.toFixed(2));

// --- AI text ---
const txt = describeBacktest(res, { bars: bars.length, first: bars[0].time, last: bars[bars.length - 1].time, symbol: 'TEST', timeframe: '60' });
ok('AI text has the key numbers', /BACKTEST of "EMA cross"/.test(txt) && /Net profit/.test(txt) && /Max drawdown/.test(txt) && /Profit factor/.test(txt), txt);
const zero = await runPine('s3', 'never', `//@version=6\nstrategy("never", overlay=true)\nif close > 1e9\n    strategy.entry("L", strategy.long)\n`, bars, { timeframe: '60', symbol: 'TEST' });
ok('zero trades is flagged', /ZERO TRADES/.test(describeBacktest(zero, { bars: bars.length, symbol: 'T', timeframe: '60' })), describeBacktest(zero, { bars: 1, symbol: 'T', timeframe: '60' }));
const ind = await runPine('s4', 'ind', `//@version=6\nindicator("i")\nplot(close)\n`, bars, { timeframe: '60', symbol: 'TEST' });
ok('indicator is told to use strategy()', /not a strategy/.test(describeBacktest(ind, { bars: 1, symbol: 'T', timeframe: '60' })));
ok('small sample warning', m.totalTrades >= 30 || /small sample/.test(txt));

// --- saved report ---
const rep = makeReport({ id: 'r1', scriptId: 's1', name: 'EMA cross', code: a1, description: 'x', symbol: 'TEST', timeframe: '60', bars: bars.length, first: bars[0].time, last: bars[bars.length - 1].time, result: res })!;
const back = JSON.parse(JSON.stringify(rep));
ok('report survives JSON (no Infinity/NaN lost)', Object.values(back.metrics).every((v) => typeof v === 'number' ? Number.isFinite(v as number) : true));
ok('report is thin', rep.equity.length <= 121 && rep.trades.length <= 200 && JSON.stringify(rep).length < 40000, String(JSON.stringify(rep).length));
ok('report keeps settings + range', rep.settings.initialCapital === 5000 && rep.barsTested === 800 && rep.from === bars[0].time);
const x = extraStats(m.trades);
ok('extra stats add up', x.longTrades + x.shortTrades === m.totalTrades && Math.abs(x.longNet + x.shortNet - m.netProfit) < 1e-6);
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
