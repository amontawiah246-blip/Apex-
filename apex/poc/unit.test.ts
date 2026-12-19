// UNIT tests: pure logic only. No browser, no lightweight-charts. Run: npm run test:unit
// These do NOT prove anything about rendering; see poc/run_browser_tests.py for the browser tests.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeBars, toChartBars, toLinePoints, msToChartTime } from '../src/components/chart/lwc/timeAdapter';
import { SeriesFeeder, typicalInterval, restoredRange, shouldRequestOlder } from '../src/components/chart/lwc/seriesFeeder';
import { timeToLogicalIndex } from '../src/components/chart/lwc/timeMapping';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra = '') => {
  if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name, extra); }
};

// Mock with the same observable semantics as a LWC series: update() replaces the last point when
// time equals, appends when greater, THROWS when older ("Cannot update oldest data").
class MockSeries {
  data: any[] = []; setCalls = 0; updateCalls = 0;
  setData(d: any[]) { this.setCalls++; this.data = d.slice(); }
  update(p: any) {
    this.updateCalls++;
    const last = this.data[this.data.length - 1];
    if (last && p.time < last.time) throw new Error('Cannot update oldest data');
    if (last && p.time === last.time) this.data[this.data.length - 1] = p; else this.data.push(p);
  }
}
const M = 60_000, T0 = 1_700_000_000_000;
const mk = (i: number, close = 100 + i): any => ({ time: T0 + i * M, open: close, high: close + 1, low: close - 1, close, volume: 1, closed: true });
const range = (a: number, b: number) => Array.from({ length: b - a }, (_, k) => mk(a + k));
const inc = (d: { time: number }[]) => d.every((p, i) => i === 0 || p.time > d[i - 1].time);
const C = (bars: any[]) => toChartBars(bars);

// ===== time boundary =====
ok('ms->s floor', msToChartTime(1_700_000_000_999) === 1_700_000_000);
const nb = normalizeBars([mk(2), mk(0), mk(1), { ...mk(1), close: 555 }, { ...mk(3), close: NaN }]);
ok('normalize sorts, dedupes (last wins), drops NaN', nb.length === 3 && nb[1].close === 555 && inc(nb));
ok('toChartBars converts exactly once', C([mk(0)])[0].time === T0 / 1000);
ok('null indicator value -> whitespace', toLinePoints([mk(0), mk(1)], [null, 5])[0].value === undefined && toLinePoints([mk(0), mk(1)], [null, 5])[1].value === 5);

// ===== tail: historical, live tick, new candle =====
{
  const s = new MockSeries(), f = new SeriesFeeder<any>();
  let r = f.apply(s, C(range(0, 100)));
  ok('initial load = setData, change "new"', r.change === 'new' && s.data.length === 100 && !r.overlap);
  r = f.apply(s, C(normalizeBars([...range(0, 99), { ...mk(99), close: 777 }])));
  ok('live tick replaces last candle via update()', r.change === 'tail' && s.setCalls === 1 && s.data[99].close === 777 && s.data.length === 100);
  r = f.apply(s, C(range(0, 101)));
  ok('new candle appended via update()', r.change === 'tail' && s.setCalls === 1 && s.data.length === 101 && inc(s.data));
  for (let i = 0; i < 50; i++) f.apply(s, C(range(0, 101)));
  ok('50 identical ticks: no duplicates, no setData', s.data.length === 101 && s.setCalls === 1 && inc(s.data));
  f.apply(s, C([...range(0, 101), mk(103)]));
  ok('candle after a time gap appended', s.data.length === 102 && inc(s.data));
}

// ===== PAGINATION (older bars prepended) =====
{
  const s = new MockSeries(), f = new SeriesFeeder<any>();
  f.apply(s, C(range(100, 200)));
  const r = f.apply(s, C(range(0, 200)));
  ok('pagination: change "prepend", shift +100, data intact', r.change === 'prepend' && r.shift === 100 && r.overlap && s.data.length === 200 && inc(s.data));
  const saved = { from: 5, to: 105 };
  const t = restoredRange(saved, r);
  ok('pagination: scrolled-back view keeps the same candles (range +100)', !!t && t.from === 105 && t.to === 205);
  const rf = f.apply(s, C(range(0, 200)));
  ok('pagination then identical data = tail/no setData', rf.change === 'tail');
}

// ===== ROLLING WINDOW (history capped: oldest bars evicted as new ones arrive) =====
{
  const CAP = 100;
  const s = new MockSeries(), f = new SeriesFeeder<any>();
  f.apply(s, C(range(0, CAP)));
  // one new candle arrives, first bar evicted
  let r = f.apply(s, C(range(1, CAP + 1)));
  ok('eviction: change "evict" (NOT "new"), shift -1, overlap kept', r.change === 'evict' && r.shift === -1 && r.overlap && r.full);
  ok('eviction: series now holds exactly the capped window', s.data.length === CAP && s.data[0].time === msToChartTime(mk(1).time) && inc(s.data));
  // user scrolled back (not following latest): same candles must stay under same pixels
  const back = { from: 10, to: 60 };                 // far from latest (99)
  const tb = restoredRange(back, r);
  ok('eviction, scrolled back: range moves -1 (same candles in view), no jump to latest', !!tb && tb.from === 9 && tb.to === 59);
  // user following the latest bar: keep same offset to newest bar
  const follow = { from: 30, to: 99 + 8 };
  const tf = restoredRange(follow, r);
  ok('eviction, following latest: range delta 0 (newest bar stays at same screen position)', !!tf && tf.from === 30 && tf.to === 107);
  // live tick right after (no new candle) is a pure update again
  const before = s.setCalls;
  r = f.apply(s, C([...range(1, CAP), { ...mk(CAP), close: 321 }]));
  ok('live tick after eviction = update(), no setData', r.change === 'tail' && s.setCalls === before && s.data[CAP - 1].close === 321);
  // evict 3 at once (e.g. reconnect gap) while 3 appended
  r = f.apply(s, C(range(4, CAP + 4)));
  ok('multi-bar eviction (3) with 3 appended', r.change === 'evict' && r.shift === -3 && s.data.length === CAP && inc(s.data));
  // 200 consecutive rolls: never "new", series always strictly increasing, length stays CAP
  let always = true, start = 4;
  for (let i = 0; i < 200; i++) {
    start++; const rr = f.apply(s, C(range(start, start + CAP)));
    if (rr.change !== 'evict' || s.data.length !== CAP || !inc(s.data)) always = false;
  }
  ok('200 consecutive rolling updates all handled as eviction', always);
  // tracked candle keeps the same logical position relative to content: bar time T at index i -> i-1
  const sA = new MockSeries(), fA = new SeriesFeeder<any>();
  fA.apply(sA, C(range(0, CAP))); fA.apply(sA, C(range(1, CAP + 1)));
  const idxOfBar50 = sA.data.findIndex((p) => p.time === msToChartTime(mk(50).time));
  ok('bar that was at index 50 is now at index 49 (matches shift -1)', idxOfBar50 === 49);
  // a drawing anchored at bar 50's time: logical index follows
  const timesNow = Array.from({ length: CAP }, (_, i) => T0 + (1 + i) * M);
  ok('drawing anchored to bar 50 maps to index 49 after eviction', timeToLogicalIndex(timesNow, mk(50).time, M) === 49);
}

// ===== eviction vs pagination are distinguished, and combine safely =====
{
  const s = new MockSeries(), f = new SeriesFeeder<any>();
  f.apply(s, C(range(100, 200)));
  let r = f.apply(s, C(range(101, 201)));           // evict
  ok('evict does not look like pagination', r.change === 'evict' && r.shift === -1);
  r = f.apply(s, C(range(50, 201)));                 // paginate afterwards (first bar is 101 -> 50)
  ok('pagination after eviction is a prepend (+51)', r.change === 'prepend' && r.shift === 51 && s.data.length === 151);
}
// pagination trigger is not re-fired by eviction, but fires again once older bars arrive
{
  const retry = 4000;
  ok('first request allowed', shouldRequestOlder(null, 1000, 0, retry));
  ok('same first bar within retry window: blocked', !shouldRequestOlder({ firstTime: 1000, at: 0 }, 1000, 1000, retry));
  ok('eviction (first bar NEWER) does not re-trigger', !shouldRequestOlder({ firstTime: 1000, at: 0 }, 1060, 1000, retry));
  ok('older bars delivered (first bar OLDER) allows next request', shouldRequestOlder({ firstTime: 1000, at: 0 }, 400, 1000, retry));
  ok('failed request retried after timeout', shouldRequestOlder({ firstTime: 1000, at: 0 }, 1000, 5000, retry));
}

// ===== gap fill, switches, empty =====
{
  const s = new MockSeries(), f = new SeriesFeeder<any>();
  f.apply(s, C([...range(0, 10), ...range(20, 30)]));
  const r = f.apply(s, C(range(0, 30)));
  ok('gap fill in middle -> "rewrite", shift 0', r.change === 'rewrite' && r.shift === 0 && s.data.length === 30);
}
{
  const s = new MockSeries(), f = new SeriesFeeder<any>();
  f.apply(s, C(range(0, 100)));
  let r = f.apply(s, C(Array.from({ length: 50 }, (_, k) => mk(k * 5))));
  ok('timeframe switch (different spacing) -> "new", no overlap', r.change === 'new' && !r.overlap && s.data.length === 50);
  ok('"new" yields no restored range (view repositioned fresh)', restoredRange({ from: 1, to: 9 }, r) === null);
  r = f.apply(s, C(range(0, 100)), true);
  ok('forced reset (symbol changed) never treated as update', r.change === 'new');
  r = f.apply(s, []);
  ok('empty data clears series', s.data.length === 0 && r.change === 'new');
  r = f.apply(s, []);
  ok('empty again is noop', r.change === 'noop');
  f.apply(s, C(range(0, 10)));
  ok('load after empty works', s.data.length === 10);
  const s2 = new MockSeries(), f2 = new SeriesFeeder<any>();
  f2.apply(s2, C(range(50, 100)));
  r = f2.apply(s2, C(range(0, 20)));
  ok('unrelated data (no shared last bar) -> "new"', r.change === 'new' && !r.overlap);
}

// ===== indicator lockstep =====
{
  const ind = new MockSeries(), fi = new SeriesFeeder<any>();
  const bars = range(0, 30), vals = bars.map((_, i) => (i < 13 ? null : 50 + i));
  fi.apply(ind, toLinePoints(bars, vals));
  ok('indicator: one point per candle (whitespace warm-up)', ind.data.length === 30 && ind.data[0].value === undefined);
  fi.apply(ind, toLinePoints([...bars, mk(30)], [...vals, 80]));
  ok('indicator appends in lockstep', ind.data.length === 31);
  // indicator under eviction
  const CAP = 31; const b2 = range(1, 32), v2 = b2.map((_, i) => 60 + i);
  const r = fi.apply(ind, toLinePoints(b2, v2));
  ok('indicator eviction handled like candles', r.change === 'evict' && ind.data.length === CAP && inc(ind.data));
}

// ===== drawing time -> logical index =====
{
  const times = Array.from({ length: 100 }, (_, i) => T0 + i * M);
  ok('anchor on a bar = its index', timeToLogicalIndex(times, times[42], M) === 42);
  ok('anchor between bars interpolates', Math.abs(timeToLogicalIndex(times, times[10] + M / 2, M) - 10.5) < 1e-9);
  ok('future anchor extrapolates', Math.abs(timeToLogicalIndex(times, times[99] + 5 * M, M) - 104) < 1e-9);
  ok('anchor before first bar is negative', Math.abs(timeToLogicalIndex(times, times[0] - 3 * M, M) + 3) < 1e-9);
  const withGap = [...times.slice(0, 50), ...times.slice(50).map((t) => t + 2880 * M)];
  ok('typicalInterval ignores a weekend gap', typicalInterval(withGap) === M);
  const longer = Array.from({ length: 150 }, (_, i) => T0 - 50 * M + i * M);
  ok('same anchor time -> index+50 after 50-bar prepend', timeToLogicalIndex(longer, times[42], M) === 92);
  const t5 = Array.from({ length: 20 }, (_, i) => T0 + i * 5 * M);
  ok('anchor survives 1m->5m switch', Math.abs(timeToLogicalIndex(t5, T0 + 12 * M, 5 * M) - 2.4) < 1e-9);
}

// ===== static source checks (no browser) =====
{
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src');
  const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e: any) => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
  const files = walk(root).filter((f) => /\.(ts|tsx)$/.test(f));
  // engine/chartTransforms is not part of the removed renderer: it holds the Heikin Ashi maths in use.
  const removed = /(SuperChartCanvas|useChartInteractions|axisTicks|chartRenderer)['"]/;
  const dangling = files.filter((f) => removed.test(fs.readFileSync(f, 'utf8')));
  ok('no import of a removed renderer module remains', dangling.length === 0, dangling.join(','));
  const lwc = fs.readFileSync(path.join(root, 'components/chart/LightweightChartCanvas.tsx'), 'utf8');
  ok('LICENSE: attributionLogo is enabled', /attributionLogo:\s*true/.test(lwc));
  ok('LICENSE: attributionLogo is never disabled anywhere', !files.some((f) => /attributionLogo:\s*false/.test(fs.readFileSync(f, 'utf8'))));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
