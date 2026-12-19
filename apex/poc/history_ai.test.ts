import { summariseHistory, buildChartContext } from '../src/engine/pineAi';
let pass = 0, fail = 0; const ok = (n: string, c: boolean, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${n} ${c ? '' : x}`); };
const bars: any[] = []; let p = 1800;
for (let t = Date.UTC(2021, 0, 4); t < Date.UTC(2026, 11, 3); t += 3600000) { const o = p, c = p + Math.sin(t / 1e9) ; bars.push({ time: t, open: o, high: Math.max(o, c) + 1, low: Math.min(o, c) - 1, close: c, volume: 1, closed: true }); p = c; }
const lines = summariseHistory(bars);
ok(`summary for ${bars.length} bars does not crash and is short`, lines.length >= 8 && lines.length <= 20 && lines.join('\n').length < 2000, String(lines.length));
ok('has first and last year', lines.some((l) => l.startsWith('2021:')) && lines.some((l) => l.startsWith('2026:')));
ok('small data gives no overview', summariseHistory(bars.slice(0, 100)).length === 0);
const ctx = buildChartContext({ slot: { displayName: 'Gold', symbol: 'X', provider: 'deriv', timeframe: '1h', chartType: 'candles', indicators: [], drawings: [], id: 's' } as any, bars, scripts: [], results: [] });
ok('chart context carries the overview', ctx.includes('Loaded history:') && ctx.includes('Per year'));
console.log(lines.slice(0, 4).join('\n')); console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exit(1);
