// Pine engine (PineTS) + overlay drawing tests. Pure Node: no browser, no chart library.
import { runPine } from '../src/engine/pineRun';
import { getPineInputs } from '../src/engine/pineTsAdapter';
import { drawOverlay, emptyScene } from '../src/components/chart/lwc/overlayRenderer';
let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = '') => { if (c) { pass++; console.log('PASS', n); } else { fail++; console.log('FAIL', n, x); } };

const bars: any[] = []; let p = 100;
for (let i = 0; i < 500; i++) { const o = p, c = o + Math.sin(i / 9) * 2 + Math.cos(i / 3); bars.push({ time: 1700000000000 + i * 3600000, open: o, high: Math.max(o, c) + 1, low: Math.min(o, c) - 1, close: c, volume: 100 + i, closed: true }); p = c; }
const run = (code: string, inputs?: Record<string, unknown>) => runPine('t', 't', code, bars, { timeframe: '60', symbol: 'TEST', inputs });

// --- engine ---
const rsi = await run(`//@version=5\nindicator("RSI", overlay=false)\nplot(ta.rsi(close, input.int(14,"Length")), "RSI")\nhline(70)`);
ok('rsi: sub-pane plot + hline', !rsi.error && rsi.plots.length === 1 && rsi.plots[0].pane === 'sub' && rsi.hlines.length === 1, rsi.error);

const bb = await run(`//@version=6\nindicator("BB", overlay=true)\n[m,u,l]=ta.bb(close,20,2)\na=plot(u,"up")\nb=plot(l,"lo")\nfill(a,b,color=color.new(color.blue,90))`);
ok('fill is a band, not a plot', bb.plots.length === 2 && bb.drawings?.fills?.length === 1 && bb.drawings.fills[0].plot1 === 'up', JSON.stringify(bb.drawings?.fills));

const inSrc = `//@version=6\nindicator("Len", overlay=true)\nlen = input.int(14, "Length", minval=2, group="Main")\nmode = input.string("EMA","Mode",options=["EMA","SMA"])\ncol = input.color(color.blue,"Line")\nplot(ta.sma(close,len),"S",color=col)`;
const metas = await getPineInputs(inSrc);
ok('inputs: 3 settings read with keys, groups, options', metas.length === 3 && metas[0].key === 'len' && metas[0].group === 'Main' && metas[0].minval === 2 && metas[1].options?.join() === 'EMA,SMA' && metas[2].type === 'color', JSON.stringify(metas));
const a = await run(inSrc), b = await run(inSrc, { len: 50, col: '#FF0000FF' });
const last = (r: any) => r.plots[0].values[r.plots[0].values.length - 1];
ok('inputs: override changes the result', !a.error && !b.error && Math.abs(last(a) - last(b)) > 1e-6, `${last(a)} vs ${last(b)}`);
ok('inputs: colour override is used', b.plots[0].color.toLowerCase().startsWith('#ff0000'), b.plots[0].color);
ok('inputs: JS-style script has none', (await getPineInputs('plot(close)')).length === 0);

const rich = await run(`//@version=6
indicator("rich", overlay=true)
plotcandle(open,high,low,close,"c",color=color.green)
var t = table.new(position.top_right,2,2)
if barstate.islast
    table.cell(t,0,0,"Hello",bgcolor=color.gray)
    l1=line.new(bar_index-10,high,bar_index,high)
    l2=line.new(bar_index-10,low,bar_index,low)
    linefill.new(l1,l2,color.new(color.red,80))
    polyline.new(array.from(chart.point.from_index(bar_index-10,low),chart.point.from_index(bar_index-5,high),chart.point.from_index(bar_index,low)),line_color=color.orange)`);
const d = rich.drawings;
ok('plotcandle: one candle per bar', !rich.error && d?.candles?.length === bars.length, `${rich.error} ${d?.candles?.length}`);
ok('table / linefill / polyline captured', d?.tables?.length === 1 && d.tables[0].cells[0][0]?.text === 'Hello' && d.linefills?.length === 1 && d.polylines?.length === 1 && d.polylines[0].points.length === 3);

const smc = await run(`//@version=6\nindicator("s", overlay=true)\nph=ta.pivothigh(high,5,5)\nif not na(ph)\n    box.new(bar_index-5,ph,bar_index+10,ph*0.995)\n    label.new(bar_index-5,ph,"H")\n    line.new(bar_index-5,ph,bar_index+10,ph,extend=extend.right)`);
ok('box/line/label captured', (smc.drawings?.boxes.length ?? 0) > 0 && (smc.drawings?.labels.length ?? 0) > 0 && (smc.drawings?.lines.length ?? 0) > 0);

const strat = await run(`//@version=6\nstrategy("x",overlay=true)\nif ta.crossover(ta.ema(close,9),ta.ema(close,21))\n    strategy.entry("L",strategy.long)\nif ta.crossunder(ta.ema(close,9),ta.ema(close,21))\n    strategy.close("L")`);
ok('strategy: trades + metrics', strat.isStrategy && (strat.strategy?.totalTrades ?? 0) > 3 && strat.strategy!.equityCurve.length === strat.strategy!.totalTrades);
const bad = await run(`//@version=6\nindicator("b")\nplot(nonexistent_fn(close))`);
ok('bad script: readable error, no throw', !!bad.error && /nonexistent_fn/.test(bad.error), bad.error);
const mtf = await run(`//@version=5\nindicator("m",overlay=true)\nplot(request.security(syminfo.tickerid,"240",ta.sma(close,10)),"H")`);
ok('request.security runs', !mtf.error && mtf.plots.length === 1, mtf.error);

// --- renderer: record canvas calls ---
const calls: string[] = [];
const ctx: any = new Proxy({}, { get: (_t, k: string) => (k === 'measureText' ? () => ({ width: 30 }) : (...a: any[]) => { calls.push(k); }), set: () => true });
const mapper: any = { bars, paneWidth: 800, paneHeight: 400, timeToX: (t: number) => (t - bars[0].time) / 3600000 * 6, priceToY: (v: number) => 400 - v * 2 };
const env: any = { mapper, indexToX: (i: number) => i * 6, timeToIndex: (t: number) => (t - bars[0].time) / 3600000, from: 0, to: 120, barSpacing: 6 };
const scene = emptyScene();
scene.pine = [{ plots: [], markers: [], bgColors: [], drawings: { lines: [], boxes: [], labels: [], ...rich.drawings } }];
drawOverlay(ctx, scene, env);
const n = (k: string) => calls.filter((c) => c === k).length;
ok('render: candles drawn (wicks + bodies)', n('fillRect') > 10 && n('stroke') > 10);
ok('render: table text drawn', n('fillText') >= 1);
ok('render: linefill + polyline paths filled/stroked', n('closePath') >= 1 && n('fill') >= 1);
calls.length = 0;
scene.pine = [{ plots: [{ name: 'up', values: bb.plots[0].values, color: '#00f' }, { name: 'lo', values: bb.plots[1].values, color: '#00f' }], markers: [], bgColors: [], drawings: bb.drawings }];
drawOverlay(ctx, scene, env);
ok('render: fill band painted between two plots', n('fill') >= 1);

console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
