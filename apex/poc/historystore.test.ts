import 'fake-indexeddb/auto';
import { saveSeries, queryHistory, listSeries, deleteMarket, mergeCoverage } from '../src/services/historyStore';
import { ROW } from '../src/utils/historyCsv';
let pass = 0, fail = 0;
const ok = (n: string, c: boolean, extra = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${n} ${c ? '' : extra}`); };
const MIN = 60000, H = 60 * MIN;
// 100 days of 1-minute "gold" with weekends closed (Sat all day, Sun until 22:00 UTC)
const start = Date.UTC(2021, 0, 4, 0, 0, 0); // a Monday
const rows: number[] = [];
let price = 1800;
for (let t = start; t < start + 100 * 86400000; t += MIN) {
  const d = new Date(t), dow = d.getUTCDay();
  if (dow === 6 || (dow === 0 && d.getUTCHours() < 22) || (dow === 5 && d.getUTCHours() >= 22)) continue;
  const o = price, c = price + Math.sin(t / 3e6) * 0.3; price = c;
  rows.push(t, o, Math.max(o, c) + 0.2, Math.min(o, c) - 0.2, c, 1);
}
const data = Float64Array.from(rows);
(async () => {
  const t0 = Date.now();
  await saveSeries({ provider: 'deriv', symbol: 'frxXAUUSD', tfMs: MIN, data, kind: 'import', label: 'test file' });
  console.log(`saved ${data.length / ROW} 1m candles in ${Date.now() - t0}ms`);
  const list = await listSeries();
  ok('series listed with bar count', list.length === 1 && list[0].bars === data.length / ROW, JSON.stringify(list[0]));
  const last = data[data.length - ROW];
  // a 1h page ending near the end of the data
  let q = await queryHistory('deriv', 'frxXAUUSD', H, last, 500);
  ok('1h page complete with 500 candles', q.complete && q.bars.length === 500, `${q.bars.length}`);
  ok('1h candles are aligned and ordered', q.bars.every((b, i) => b.time % H === 0 && (i === 0 || b.time > q.bars[i - 1].time)));
  // verify one aggregated candle against a direct computation
  const b = q.bars[250];
  const inside: number[][] = []; for (let i = 0; i < data.length; i += ROW) if (data[i] >= b.time && data[i] < b.time + H) inside.push(Array.from(data.slice(i, i + ROW)));
  ok('1h OHLC equals the 1m data', b.open === inside[0][1] && b.close === inside[inside.length - 1][4] && b.high === Math.max(...inside.map((r) => r[2])) && b.low === Math.min(...inside.map((r) => r[3])));
  // paging backwards continues without overlap
  const q2 = await queryHistory('deriv', 'frxXAUUSD', H, q.bars[0].time - 1, 500);
  ok('older page ends before the newer page starts', q2.bars.length === 500 && q2.bars[499].time < q.bars[0].time);
  // 4h, 1d from 1m
  const q4 = await queryHistory('deriv', 'frxXAUUSD', 4 * H, last, 200);
  ok('4h page complete', q4.complete && q4.bars.length === 200 && q4.bars.every((x) => x.time % (4 * H) === 0));
  const qd = await queryHistory('deriv', 'frxXAUUSD', 24 * H, last, 40);
  ok('1d page complete', qd.complete && qd.bars.length === 40);
  // exact timeframe
  const q1 = await queryHistory('deriv', 'frxXAUUSD', MIN, last, 1000);
  ok('1m exact page', q1.complete && q1.bars.length === 1000 && q1.bars[999].time === last);
  // not answerable: smaller than stored, weekly, other market, outside coverage
  ok('timeframe smaller than stored: not answered', (await queryHistory('deriv', 'frxXAUUSD', 30000, last, 10)).bars.length === 0);
  ok('weekly left to the provider', (await queryHistory('deriv', 'frxXAUUSD', 7 * 24 * H, last, 10)).bars.length === 0);
  ok('other market: nothing', (await queryHistory('binance', 'BTCUSDT', H, last, 10)).bars.length === 0);
  ok('end after coverage: not claimed (provider must fill the recent part)', !(await queryHistory('deriv', 'frxXAUUSD', H, last + 10 * 86400000, 10)).complete);
  ok('end undefined (now) is outside old coverage', (await queryHistory('deriv', 'frxXAUUSD', H, undefined, 10)).bars.length === 0);
  // a page that runs into the start of coverage is not complete but returns what exists
  const first = data[0];
  const qs = await queryHistory('deriv', 'frxXAUUSD', H, first + 30 * H, 500);
  ok('page hitting coverage start returns partial, incomplete', !qs.complete && qs.bars.length > 0 && qs.bars.length < 500, `${qs.bars.length} ${qs.complete}`);
  ok('partial page starts at/after coverage start', qs.bars[0].time >= first);
  // cache series merge and coverage union
  ok('mergeCoverage joins touching ranges', JSON.stringify(mergeCoverage([[0, 9], [20, 30]], [10, 19])) === '[[0,30]]');
  ok('mergeCoverage keeps separate ranges', JSON.stringify(mergeCoverage([[0, 9]], [20, 30])) === '[[0,9],[20,30]]');
  // saving overlapping data again does not duplicate candles
  await saveSeries({ provider: 'deriv', symbol: 'frxXAUUSD', tfMs: MIN, data: data.slice(0, 5000 * ROW), kind: 'cache' });
  const again = (await listSeries())[0];
  ok('re-saving overlapping data keeps one copy, stays an import', again.bars === data.length / ROW && again.kind === 'import', JSON.stringify(again));
  // a cached 1h series of another market with a hole in coverage
  const hours = new Float64Array(20 * ROW); for (let i = 0; i < 20; i++) { hours[i * ROW] = start + i * H; hours[i * ROW + 1] = hours[i * ROW + 2] = hours[i * ROW + 3] = hours[i * ROW + 4] = 1; }
  await saveSeries({ provider: 'binance', symbol: 'PAXGUSDT', tfMs: H, data: hours.slice(0, 10 * ROW), kind: 'cache' });
  await saveSeries({ provider: 'binance', symbol: 'PAXGUSDT', tfMs: H, data: hours.slice(15 * ROW), kind: 'cache' });
  const meta = (await listSeries()).find((s) => s.symbol === 'PAXGUSDT')!;
  ok('hole stays a hole in coverage', meta.coverage.length === 2, JSON.stringify(meta.coverage));
  ok('end inside the hole is not answered', (await queryHistory('binance', 'PAXGUSDT', H, start + 12 * H, 3)).bars.length === 0);
  ok('end inside covered range is answered from the cache', (await queryHistory('binance', 'PAXGUSDT', H, start + 9 * H, 5)).complete);
  await deleteMarket('deriv', 'frxXAUUSD');
  ok('delete removes a market only', (await listSeries()).length === 1 && (await queryHistory('deriv', 'frxXAUUSD', H, last, 5)).bars.length === 0);
  console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exit(1);
})();
